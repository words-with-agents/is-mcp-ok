<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- DevTools loads this view without Nuxt
import { computed, onBeforeUnmount, nextTick, ref, shallowRef, useTemplateRef, watch } from "vue";
import {
  accountName,
  itemKind,
  type McpView,
  type McpConnect,
  supports,
  type McpClientAdapter,
  type McpConnection,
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
import { useCatalog, type CatalogEntry, type CatalogKind } from "../lib/catalog";
import { plural } from "../lib/mcp";
import McpResult from "./McpResult.vue";
import McpViewIcon from "./McpViewIcon.vue";

const props = defineProps<{
  connection: McpConnection;
  client: McpClientAdapter;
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
const { catalog, groups, errors, requests, load, sources } = useCatalog(props);
const kind = computed<CatalogKind>(() => {
  const view = itemKind(props.active);
  return view === "server" ? "tools" : view;
});
const items = computed(() => catalog.value[kind.value]);
const checks = computed(() =>
  supports(props.connection, "tools") && !requests.has("tools") && !errors.tools
    ? mcpChecks({ server: props.connection.server, tools: catalog.value.tools })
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
  (["server", "doctor", "costs"] as const).filter((tab) => props.available.includes(tab)),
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
const results = ref<Record<string, Result>>({});

let batch: AbortController | undefined;

const listKind = computed(() => (kind.value === "skills" ? "resources" : kind.value));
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
const current = computed(() =>
  props.active === "server"
    ? undefined
    : (items.value.find((item) => mcpItemKey(item) === selected.value) ?? items.value[0]),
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
const restriction = computed(() => {
  if (kind.value === "tools" && current.value) {
    for (const peer of targets.value) {
      const reason = props.client.callRestriction?.(peer.id, String(current.value.name));
      if (reason) return reason;
    }
  }
});
const isTemplate = computed(() => typeof current.value?.uriTemplate === "string");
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
    ([key]) => !["name", "description", "title"].includes(key),
  ),
);
const expanded = ref(false);
watch(peers, (available) => {
  const ids = new Set(available.map((peer) => peer.id));
  runAs.value = runAs.value.filter((id) => ids.has(id));
  for (const id of Object.keys(results.value)) if (!ids.has(id)) delete results.value[id];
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
        results.value[id] = { checks, outcome, request };
      } catch (cause) {
        if (!signal.aborted && Object.hasOwn(results.value, id))
          results.value[id] = { error: cause };
      }
    }),
  );
}
function change(name: string, value: unknown) {
  const next = { ...values.value, [name]: value };
  if (value === undefined) delete next[name];
  values.value = next;
}
function update(next: McpItem) {
  values.value = next;
}
watch(current, (item) => {
  batch?.abort();
  expanded.value = false;
  formKey.value++;
  values.value = {};
  results.value = {};
  templateUri.value = typeof item?.uriTemplate === "string" ? item.uriTemplate : "";
});

// A router may commit the selected URI and view in separate updates.
watch(
  [requestedSkill, () => props.active, selected, current],
  ([uri, view, key, item]) => {
    if (!uri || view !== "skills" || key !== uri || item?.uri !== uri) return;
    requestedSkill.value = undefined;
    runAs.value = [props.connection.id];
    void run();
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  batch?.abort();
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
    <div ref="rail" class="mc-rail">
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
              page === "costs" ? "Token cost" : page === "doctor" ? "Doctor" : "Server"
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
        <div
          v-if="requests.size && !groups.some((group) => group.items.length)"
          class="mc-loading"
          aria-label="Loading catalog"
          aria-busy="true"
        />
        <McpCatalog
          v-for="group in groups"
          :key="group.kind"
          :kind="group.kind"
          :items="group.items"
          :selected="active === group.kind && current ? mcpItemKey(current) : undefined"
          @select="navigate(group.kind, $event)"
        />
      </nav>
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
      <p v-else-if="!current || active === 'costs'" role="status">
        {{ requests.size ? "Loading…" : errors[listKind] ? "" : `This server lists no ${kind}.` }}
      </p>
      <section
        v-show="active !== 'doctor' && active !== 'costs'"
        v-if="current"
        :key="formKey"
        class="mc-operation"
        @keydown.meta.enter.prevent="run"
        @keydown.ctrl.enter.prevent="run"
      >
        <header class="mc-title">
          <h2>{{ current.name || mcpItemKey(current) }}</h2>
          <button
            v-if="kind === 'tools' && findings.length"
            type="button"
            class="mc-doctor-link"
            @click="navigate('doctor', String(current.name))"
          >
            <McpViewIcon name="doctor" /> {{ plural(findings.length, "finding") }} in Doctor
          </button>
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
        </header>
        <div class="mc-description">
          <span
            v-for="hint in toolHints(current)"
            :key="hint.label"
            class="mc-hint"
            :data-tone="hint.tone"
            >{{ hint.label }}</span
          >
          <b v-if="current.title && current.title !== current.name">{{ current.title }}</b>
          <p
            v-if="current.description"
            :class="{ 'mc-clamp': !expanded && String(current.description).length > 180 }"
          >
            {{ current.description }}
          </p>
          <button
            v-if="String(current.description ?? '').length > 180"
            type="button"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            {{ expanded ? "Show less" : "Read more" }}
          </button>
          <details v-if="metadata.length">
            <summary>Metadata</summary>
            <McpJson v-for="[key, value] in metadata" :key="key" :field="key" :value />
          </details>
        </div>
        <p v-if="restriction">{{ restriction }}</p>
        <p v-else-if="!execute">This connection only allows inspection.</p>
        <section v-else-if="schema && hasFields" class="mc-arguments" aria-label="Arguments">
          <slot name="arguments" :schema :values :update :submit="run">
            <McpArguments ref="form" :values :schema @change="change" />
          </slot>
        </section>
        <label v-else-if="isTemplate" class="mc-input"
          >URI<input v-model="templateUri" spellcheck="false" autocomplete="off"
        /></label>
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
