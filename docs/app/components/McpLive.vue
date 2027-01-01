<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- DevTools loads this view without Nuxt
import {
  computed,
  onBeforeUnmount,
  onDeactivated,
  nextTick,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import {
  accountName,
  itemKind,
  type McpView,
  type McpConnect,
  supports,
  type McpClientAdapter,
  type McpConnection,
  type McpListKind,
  type McpLiveSlots,
  type McpOutcome,
} from "../lib/client";
import { mcpChecks, type McpChecks } from "../lib/checks";
import { isMcpItem, mcpItemKey, promptSchema, toolHints, type McpItem } from "../lib/items";
import McpArguments from "./McpArguments.vue";
import McpChecksPanel from "./McpChecks.vue";
import McpAccounts from "./McpAccounts.vue";
import McpCatalog from "./McpCatalog.vue";
import McpCosts from "./McpCosts.vue";
import McpJson from "./McpJson.vue";
import { useCatalog, type CatalogEntry, type CatalogKind, type CatalogLists } from "../lib/catalog";
import { plural } from "../lib/mcp";
import McpResult from "./McpResult.vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import McpViewIcon from "./McpViewIcon.vue";

const props = defineProps<{
  connection: McpConnection;
  client: McpClientAdapter;
  known: Map<string, CatalogLists>;
  active: McpView;
  available: readonly McpView[];
}>();
defineSlots<McpLiveSlots & { server?(): unknown; railActions?(): unknown }>();
const emit = defineEmits<{
  view: [view: McpView];
  select: [id: string];
  connect: [request?: McpConnect];
  catalog: [entries: CatalogEntry[]];
}>();
const { catalog, partial, stale, groups, errors, requests, load, sources, isResourceTemplate } =
  useCatalog(props);
const kind = computed<CatalogKind>(() => {
  const view = itemKind(props.active);
  return view === "server" ? "tools" : view;
});
const items = computed(() => catalog.value[kind.value]);
// The catalog is a new object whenever any list lands; the report depends on this one alone.
const tools = computed(() => catalog.value.tools);
// As text, since a host can hand over an equal server on each render or change one in place.
const server = computed(() => JSON.stringify(props.connection.server));
const checks = computed(() =>
  sources.value.includes("tools") && !requests.has("tools") && !errors.tools
    ? mcpChecks({ server: server.value && JSON.parse(server.value), tools: tools.value })
    : undefined,
);
const report = computed(() =>
  checks.value && "budget" in checks.value ? checks.value : undefined,
);
const content = useTemplateRef<HTMLElement>("content");
const collapsed = ref(false);
const menu = ref(false);
const trigger = useTemplateRef<HTMLButtonElement>("trigger");
const rail = useTemplateRef<HTMLElement>("rail");
const target = ref("");
const requestedSkill = ref<string>();
const output = ref(new Map<string, number>());
const pages = computed(() =>
  (["doctor", "tools", "prompts", "resources", "skills", "costs", "server"] as const).filter(
    (tab) => props.available.includes(tab),
  ),
);
watch(
  groups,
  (available) =>
    emit(
      "catalog",
      available.flatMap(({ kind, items }) =>
        items.map((item) => ({
          kind,
          key: mcpItemKey(item),
          label: String(item.name ?? mcpItemKey(item)),
          select: () => navigate(kind, mcpItemKey(item)),
        })),
      ),
    ),
  { immediate: true },
);
async function openMenu() {
  menu.value = true;
  collapsed.value = false;
  await nextTick();
  rail.value?.querySelector("button")?.focus();
}
function navigate(view: McpView, key?: string) {
  target.value = view === "doctor" ? (key ?? "") : "";
  requestedSkill.value = view === "skills" ? key : undefined;
  emit("view", view);
  if (key && view !== "doctor") selected.value = key;
  menu.value = false;
  nextTick(() => {
    content.value?.focus({ preventScroll: true });
    if (content.value) content.value.scrollTop = 0;
  });
}
const selected = defineModel<string>("selected");
type Result = {
  checks?: McpChecks;
  error?: unknown;
  outcome?: McpOutcome;
  request?: McpItem;
  pending?: boolean;
};
const form = useTemplateRef("form");
const formKey = ref(0);
const values = shallowRef<McpItem>({});
const templateUri = ref("");
const runAs = ref([props.connection.id]);
// Shallow so multi-megabyte tool responses are never wrapped in deep Vue proxies.
const results = shallowRef<Record<string, Result>>({});
const metadataOpen = ref(false);
watch(formKey, () => {
  metadataOpen.value = false;
});

let batch: AbortController | undefined;

const listKind = computed(() => (kind.value === "skills" ? "resources" : kind.value));
const browsing = computed(
  () =>
    props.active === kind.value &&
    (items.value.length > 0 ||
      requests.has(listKind.value) ||
      (kind.value === "resources" && requests.has("resource-templates"))),
);
const away = computed(() => props.active === "doctor" || props.active === "costs");
const section = useTemplateRef<HTMLElement>("section");
const width = ref<string>();
// The browser reuses the hidden layout only while the width is exactly the same.
watch(away, (value) => {
  if (value && section.value) width.value = `${section.value.getBoundingClientRect().width}px`;
});
const action = computed(
  () => ({ prompts: "Get prompt", resources: "Read", tools: "Run tool" })[listKind.value],
);
const execute = computed(
  () =>
    ({ prompts: props.client.prompt, resources: props.client.read, tools: props.client.call })[
      listKind.value
    ],
);
const peers = computed(() =>
  props.client.connections.filter(
    (peer) => peer.url === props.connection.url && supports(peer, listKind.value),
  ),
);
const targets = computed(() => peers.value.filter((peer) => runAs.value.includes(peer.id)));
// After a switch the refresh can list another item first. The one on screen stays open.
const initial = computed<McpItem | undefined>(
  (shown) => items.value.find((item) => item === shown) ?? items.value[0],
);
const current = computed(() =>
  props.active === "server"
    ? undefined
    : (items.value.find((item) => mcpItemKey(item) === selected.value) ??
      // A later page may hold the selected tool; opening the first one meanwhile would jump.
      (kind.value === "tools" && partial.value && selected.value ? undefined : initial.value)),
);
watch([items, () => requests.size, selected], () => {
  if (
    selected.value &&
    !requests.size &&
    !errors[listKind.value] &&
    !items.value.some((item) => mcpItemKey(item) === selected.value)
  )
    selected.value = undefined;
});
const refreshing = computed(() => {
  const kinds: McpListKind[] =
    kind.value === "resources" ? ["resources", "resource-templates"] : [listKind.value];
  return kinds.some((kind) => stale(kind) && requests.has(kind));
});
const restriction = computed(() => {
  // The refresh can drop the item or a tool's read-only mark.
  if (execute.value && stale(isTemplate.value ? "resource-templates" : listKind.value))
    return "You can use this once its list has refreshed.";
  if (kind.value === "tools" && current.value) {
    // A later page can list the same name again without the read-only mark.
    if (partial.value && execute.value) return "No tool can run until the whole list has loaded.";
    for (const peer of targets.value) {
      const reason = props.client.callRestriction?.(peer.id, String(current.value.name));
      if (reason) return reason;
    }
  }
});
const isTemplate = computed(
  () => kind.value === "resources" && !!current.value && isResourceTemplate(current.value),
);
const schema = computed<McpItem | undefined>(() => {
  const item = current.value;
  if (!item) return;
  if (kind.value === "prompts") return promptSchema(item);
  if (kind.value === "tools" && isMcpItem(item.inputSchema)) return item.inputSchema;
});
const running = computed(() => Object.values(results.value).some((result) => result.pending));
const shown = computed(() =>
  targets.value.flatMap((connection) => {
    const result = results.value[connection.id];
    return result ? [{ connection, result }] : [];
  }),
);
const answers = computed(() =>
  shown.value.flatMap(({ connection, result }) =>
    result.checks ? [{ connection, report: result.checks }] : [],
  ),
);
const findings = computed(
  () => report.value?.diagnostics.filter((d) => d.tool === current.value?.name) ?? [],
);
// Only the worst severity is counted, so a tool with one warning doesn't read as three.
const alert = computed(() => {
  for (const [severity, label] of [
    ["error", "error"],
    ["warn", "warning"],
    ["info", "note"],
  ] as const) {
    const count = findings.value.filter((finding) => finding.severity === severity).length;
    if (count) return { severity, text: plural(count, label) };
  }
});
const costs = computed(
  () => report.value && new Map(report.value.budget.tools.map((row) => [row.tool, row.total])),
);
const hasFields = computed(() => {
  const shape = schema.value;
  return (
    shape &&
    ((isMcpItem(shape.properties) && Object.keys(shape.properties).length > 0) ||
      shape.allOf ||
      shape.oneOf ||
      shape.anyOf ||
      shape.$ref ||
      shape.additionalProperties)
  );
});
const metadata = computed(() =>
  Object.entries(current.value ?? {}).filter(
    ([key]) =>
      !["name", "description", "title"].includes(key) &&
      !(kind.value === "prompts" && key === "arguments" && execute.value),
  ),
);
const expanded = ref(false);
const clampable = computed(
  () => !cost.value && !partial.value && String(current.value?.description ?? "").length > 180,
);
watch(peers, (available) => {
  const ids = new Set(available.map((peer) => peer.id));
  runAs.value = runAs.value.filter((id) => ids.has(id));
  if (Object.keys(results.value).some((id) => !ids.has(id)))
    results.value = Object.fromEntries(Object.entries(results.value).filter(([id]) => ids.has(id)));
});
function toggle(id: string) {
  if (!runAs.value.includes(id)) runAs.value.push(id);
  else if (targets.value.length > 1)
    runAs.value = runAs.value.filter((candidate) => candidate !== id);
}
function operation(item: McpItem) {
  const name = String(item.name);
  if (kind.value === "tools") {
    const args = values.value;
    return {
      request: { method: "tools/call", params: { name, arguments: args } },
      invoke: (id: string, signal: AbortSignal) =>
        props.client.call!({ id, tool: name, arguments: args }, signal),
    };
  }
  if (kind.value === "prompts") {
    const args = Object.fromEntries(
      Object.entries(values.value).flatMap(([key, value]) =>
        value === undefined || value === "" ? [] : [[key, String(value)]],
      ),
    );
    const params = { name, arguments: args };
    return {
      request: { method: "prompts/get", params },
      invoke: (id: string, signal: AbortSignal) => props.client.prompt!({ id, ...params }, signal),
    };
  }
  const uri = isTemplate.value ? templateUri.value : String(item.uri);
  return {
    request: { method: "resources/read", params: { uri } },
    invoke: (id: string, signal: AbortSignal) => props.client.read!({ id, uri }, signal),
  };
}

async function run() {
  if (
    !execute.value ||
    restriction.value ||
    !targets.value.length ||
    !current.value ||
    running.value ||
    (isTemplate.value && !templateUri.value.trim())
  )
    return;
  if (canEdit.value && !editing.value) {
    editing.value = true;
    return;
  }
  if (form.value && !form.value.validate()) return;
  batch = new AbortController();
  const { signal } = batch;
  results.value = Object.fromEntries(targets.value.map(({ id }) => [id, { pending: true }]));
  const name = String(current.value.name);
  const { invoke, request } = operation(current.value);
  await Promise.all(
    targets.value.map(async ({ id }) => {
      try {
        const outcome = await invoke(id, signal);
        if (signal.aborted || !Object.hasOwn(results.value, id)) return;
        const checks =
          kind.value === "tools" && outcome.result
            ? mcpChecks({
                name,
                result: outcome.result,
                tools: id === props.connection.id ? items.value : undefined,
              })
            : undefined;
        if (checks && "tokens" in checks && id === props.connection.id)
          output.value.set(name, checks.tokens);
        results.value = { ...results.value, [id]: { checks, outcome, request } };
      } catch (cause) {
        if (!signal.aborted && Object.hasOwn(results.value, id))
          results.value = { ...results.value, [id]: { error: cause } };
      }
    }),
  );
}
function change(name: string, value: unknown) {
  const next = { ...values.value, [name]: value };
  if (value === undefined) delete next[name];
  update(next);
}
function update(next: McpItem) {
  values.value = next;
  if (!draftKey.value) return;
  try {
    if (Object.keys(next).length)
      props.client.drafts?.setItem(draftKey.value, JSON.stringify(next));
    else props.client.drafts?.removeItem(draftKey.value);
    draftStatus.value = Object.keys(next).length ? "Saved on this device" : "Inputs cleared";
  } catch {
    draftStatus.value = "Couldn’t update saved inputs";
  }
}
function clearDraft() {
  batch?.abort();
  update({});
  formKey.value++;
  results.value = {};
}
const editing = ref(false);
const canEdit = computed(
  () => kind.value === "tools" && execute.value && !restriction.value && hasFields.value,
);
const cost = computed(() =>
  kind.value === "tools"
    ? report.value?.budget.tools.find((row) => row.tool === current.value?.name)
    : undefined,
);
const parameters = computed(() => {
  const shape = schema.value;
  if (kind.value !== "tools" || !shape || !isMcpItem(shape.properties)) return [];
  const ratio = report.value?.budget.ratio;
  return Object.entries(shape.properties).map(([name, value]) => {
    const field = isMcpItem(value) ? value : {};
    return {
      name,
      type: field.type ?? "value",
      description: field.description,
      required: Array.isArray(shape.required) && shape.required.includes(name),
      cost: ratio
        ? "~" + Math.ceil((JSON.stringify({ [name]: value }).length - 2) / ratio) + " tokens"
        : undefined,
    };
  });
});
const draftStatus = ref("");
const draftKey = computed(() =>
  props.client.drafts && canEdit.value
    ? "ismcpok:" +
      JSON.stringify([
        props.connection.id,
        props.connection.url,
        props.connection.server?.version,
        current.value?.name,
        schema.value,
      ])
    : undefined,
);
function restoreDraft() {
  draftStatus.value = "Inputs save on this device";
  if (!draftKey.value) return;
  try {
    const raw = props.client.drafts?.getItem(draftKey.value);
    if (!raw) return;
    const saved: unknown = JSON.parse(raw);
    if (!isMcpItem(saved)) return;
    values.value = saved;
    draftStatus.value = "Draft restored";
  } catch {
    draftStatus.value = "Saved inputs unavailable";
  }
}
watch(
  current,
  (item) => {
    batch?.abort();
    expanded.value = false;
    formKey.value++;
    editing.value = false;
    values.value = {};
    restoreDraft();
    results.value = {};
    templateUri.value = typeof item?.uriTemplate === "string" ? item.uriTemplate : "";
  },
  { immediate: true },
);

// A tool can be opened before its complete list allows calls, and has no draft key until then.
watch(draftKey, (key, previous) => {
  if (key && !previous) restoreDraft();
});

// A router may commit the selected URI and view in separate updates.
watch(
  [requestedSkill, () => props.active, selected, current, restriction],
  ([uri, view, key, item, blocked]) => {
    if (blocked || !uri || view !== "skills" || key !== uri || item?.uri !== uri) return;
    requestedSkill.value = undefined;
    runAs.value = [props.connection.id];
    void run();
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  batch?.abort();
});
// A host can keep this view alive while it shows another one. What runs there would go unseen.
onDeactivated(() => {
  if (!running.value) return;
  batch?.abort();
  results.value = {};
});
</script>

<template>
  <div
    class="mc-workspace"
    :class="{ 'mc-collapsed': collapsed, 'mc-open': menu }"
    @keydown.esc="
      menu = false;
      trigger?.focus();
    "
  >
    <div class="mc-dock">
      <div ref="rail" class="mc-rail mc-icons">
        <div class="mc-account-row">
          <McpAccounts
            :client
            :current="connection"
            @select="emit('select', $event)"
            @connect="emit('connect', $event)"
          />
          <button
            type="button"
            class="mc-reload"
            aria-label="Collapse navigation"
            title="Collapse navigation"
            @click="
              collapsed = true;
              menu = false;
              nextTick(() => trigger?.focus());
            "
          >
            <McpViewIcon name="panel" />
          </button>
        </div>
        <nav aria-label="Connection views">
          <div v-for="page in pages" :key="page" class="mc-catalog-row">
            <button
              type="button"
              class="mc-rail-button"
              :aria-current="active === page ? 'page' : undefined"
              @click="navigate(page)"
            >
              <McpViewIcon :name="page" />{{
                page === "costs" ? "Token cost" : page[0]!.toUpperCase() + page.slice(1)
              }}
              <span
                v-if="page === 'doctor' && report?.diagnostics.some((d) => d.severity === 'error')"
                class="mc-alert"
                role="img"
                aria-label="Errors need attention"
              />
            </button>
            <template v-if="page === 'server'">
              <button
                type="button"
                v-if="sources.length"
                class="mc-reload"
                :disabled="!!requests.size"
                aria-label="Refresh catalog"
                title="Refresh catalog"
                @click="sources.forEach(load)"
              >
                <McpViewIcon name="reload" />
              </button>
              <slot name="railActions" />
            </template>
          </div>
        </nav>
      </div>
    </div>
    <div v-show="browsing" class="mc-index">
      <div v-if="!items.length && browsing" class="mc-loading" aria-hidden="true" />
      <McpCatalog
        v-for="group in groups"
        v-show="active === group.kind"
        :key="group.kind"
        :kind="group.kind"
        :items="group.items"
        :selected="active === group.kind && current ? mcpItemKey(current) : undefined"
        :costs="group.kind === 'tools' ? costs : undefined"
        @select="navigate(group.kind, $event)"
      />
      <p v-if="active === 'tools' && partial" role="status">Loading more tools…</p>
      <p v-else-if="items.length && refreshing" role="status">Refreshing…</p>
    </div>
    <button
      type="button"
      class="mc-menu mc-reload"
      ref="trigger"
      @click="openMenu"
      aria-label="Open MCP navigation"
      :aria-expanded="menu"
    >
      <McpViewIcon name="panel" />MCP
    </button>
    <div class="mc-server" v-if="active === 'server'"><slot name="server" /></div>
    <div ref="content" class="mc-page" v-else tabindex="-1" :aria-busy="requests.has(listKind)">
      <template v-for="source in sources" :key="source">
        <slot
          v-if="errors[source]"
          name="error"
          :error="errors[source]"
          :title="`Couldn't load the ${source}`"
          :retry="() => load(source)"
        >
          <p role="alert">
            Couldn’t load the {{ source }}.
            <button type="button" class="mc-retry" @click="load(source)">Try again</button>
          </p>
        </slot>
      </template>
      <section v-if="active === 'doctor'" aria-label="Doctor">
        <h2>Doctor</h2>
        <article v-for="answer in answers" :key="answer.connection.id">
          <h3>{{ accountName(answer.connection) }} · {{ current?.name }}</h3>
          <McpChecksPanel :report="answer.report" />
        </article>
        <McpChecksPanel v-if="checks" :report="checks" :target />
      </section>
      <McpCosts
        v-else-if="active === 'costs' && report"
        :budget="report.budget"
        :output
        @select="navigate('tools', $event)"
      />
      <p v-else-if="active === 'costs' && checks && 'error' in checks" role="alert">
        {{ checks.error }}
      </p>
      <div
        v-else-if="
          active === 'skills' && !current && !requests.has('resources') && !errors.resources
        "
        class="mc-empty-skills"
        role="status"
      >
        <McpViewIcon name="skills" />
        <h2>No skills found</h2>
        <p>
          {{ connection.server?.title || connection.label }} doesn’t list any skills in its MCP
          resources.
        </p>
        <button
          v-if="catalog.resources.length"
          type="button"
          class="mc-retry"
          @click="navigate('resources')"
        >
          Browse resources
        </button>
        <button v-else type="button" class="mc-retry" @click="load('resources')">
          Check again
        </button>
      </div>
      <p v-else-if="!current || active === 'costs'" role="status">
        {{ requests.size ? "Loading…" : errors[listKind] ? "" : `This server lists no ${kind}.` }}
      </p>
      <section
        v-if="current"
        :key="formKey"
        ref="section"
        class="mc-operation"
        :class="{ 'mc-away': away }"
        :style="{ '--mc-width': width }"
        @keydown.meta.enter.prevent="run"
        @keydown.ctrl.enter.prevent="run"
      >
        <header class="mc-title">
          <div class="mc-kind">
            <span>{{
              isTemplate ? "Resource template" : kind[0]!.toUpperCase() + kind.slice(1, -1)
            }}</span>
            <span
              v-for="hint in toolHints(current)"
              :key="hint.label"
              class="mc-hint"
              :data-tone="hint.tone"
              >{{ hint.label }}</span
            >
            <button
              v-if="kind === 'tools' && alert"
              type="button"
              class="mc-doctor-link"
              :class="`s-${alert.severity}`"
              title="Open in Doctor"
              @click="navigate('doctor', String(current.name))"
            >
              <McpStatusIcon :status="alert.severity" />{{ alert.text }}
              <McpViewIcon name="down" />
            </button>
          </div>
          <h2>{{ current.name || mcpItemKey(current) }}</h2>
          <code v-if="current.name && mcpItemKey(current) !== current.name">{{
            mcpItemKey(current)
          }}</code>
        </header>
        <div v-if="canEdit" role="group" aria-label="Tool details" class="mc-tool-tabs">
          <button type="button" :aria-pressed="!editing" @click="editing = false">Overview</button>
          <button type="button" :aria-pressed="editing" @click="editing = true">Inputs</button>
        </div>
        <div v-show="!canEdit || !editing" class="mc-description">
          <small v-if="cost">~{{ cost.total }} Claude tokens</small>
          <small v-else-if="kind === 'tools' && partial">Loading the rest of the tools…</small>
          <b v-if="current.title && current.title !== current.name">{{ current.title }}</b>
          <p
            v-if="current.description"
            :tabindex="cost ? 0 : undefined"
            :data-cost="cost ? '~' + cost.description + ' tokens' : undefined"
            :class="{ 'mc-clamp': clampable && !expanded }"
          >
            {{ current.description }}
          </p>
          <button
            v-if="clampable"
            type="button"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            {{ expanded ? "Show less" : "Read more" }}
          </button>
          <dl v-if="parameters.length" class="mc-parameters">
            <div v-for="field in parameters" :key="field.name" :data-cost="field.cost" tabindex="0">
              <dt>
                <code>{{ field.name }}</code
                ><small>{{ field.type }} · {{ field.required ? "Required" : "Optional" }}</small>
              </dt>
              <dd>{{ field.description }}</dd>
            </div>
          </dl>
          <details
            v-if="metadata.length"
            @toggle="metadataOpen = ($event.target as HTMLDetailsElement).open"
          >
            <summary>Metadata</summary>
            <template v-if="metadataOpen">
              <McpJson v-for="[key, value] in metadata" :key="key" :field="key" :value />
            </template>
          </details>
        </div>
        <div v-show="!canEdit || editing" class="mc-execute">
          <p v-if="restriction">{{ restriction }}</p>
          <p v-else-if="!execute">This connection only allows inspection.</p>
          <section v-else-if="schema && hasFields" class="mc-arguments" aria-label="Arguments">
            <div v-if="draftKey" class="mc-draft">
              <small role="status">{{ draftStatus }}</small>
              <button type="button" class="mc-retry" :disabled="running" @click="clearDraft">
                Clear inputs
              </button>
            </div>
            <slot name="arguments" :schema :values :update :submit="run">
              <McpArguments
                ref="form"
                :values
                :schema
                :show-optional="kind === 'prompts' || !!draftKey"
                @change="change"
              />
            </slot>
          </section>
          <label v-else-if="isTemplate" class="mc-input"
            >URI<input v-model="templateUri" spellcheck="false" autocomplete="off"
          /></label>
          <div class="mc-run-row">
            <button
              type="button"
              class="mc-run"
              v-if="execute && !restriction"
              title="Run (Ctrl or Command + Enter)"
              :disabled="(isTemplate && !templateUri.trim()) || running || !targets.length"
              :aria-busy="running || undefined"
              @click="run"
            >
              <McpViewIcon name="run" />{{ action }}
            </button>

            <div v-if="peers.length > 1 || !targets.length" role="group" aria-label="Run as">
              Run as
              <button
                v-for="peer in peers"
                :key="peer.id"
                type="button"
                :aria-pressed="runAs.includes(peer.id)"
                @click="toggle(peer.id)"
              >
                {{ accountName(peer) }}
              </button>
            </div>
          </div>
        </div>
        <div v-if="shown.length" class="mc-results" aria-live="polite">
          <article v-for="{ connection: peer, result } in shown" :key="peer.id">
            <header v-if="shown.length > 1">{{ accountName(peer) }} {{ peer.secondary }}</header>
            <p v-if="result.pending" role="status">Waiting for the server…</p>
            <slot
              v-else-if="result.error"
              name="error"
              :error="result.error"
              title="The request failed"
            >
              <p role="alert">The request failed. {{ String(result.error) }}</p>
            </slot>
            <McpResult
              v-else-if="result.outcome && result.request"
              :outcome="result.outcome"
              :request="result.request"
            >
              <template v-if="$slots.result" #default="scope"
                ><slot name="result" v-bind="scope"
              /></template>
            </McpResult>
          </article>
        </div>
      </section>
    </div>
  </div>
</template>
