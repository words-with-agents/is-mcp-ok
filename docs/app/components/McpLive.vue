<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- DevTools loads this view without Nuxt
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import {
  accountName,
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
import McpExplorer from "./McpExplorer.vue";
import McpResult from "./McpResult.vue";
import McpViewIcon from "./McpViewIcon.vue";

const props = defineProps<{
  connection: McpConnection;
  client: McpClientAdapter;
  doctor: boolean;
  kind: "prompts" | "resources" | "skills" | "tools";
}>();
defineSlots<McpLiveSlots>();
const selected = defineModel<string>("selected");
type Result = { checks?: McpChecks; error?: unknown; outcome?: McpOutcome; pending?: boolean };
const items = shallowRef<McpItem[]>([]);
const checks = shallowRef<McpChecks>();
const templates = shallowRef<McpItem[]>([]);
const loading = ref(true);
const error = shallowRef<unknown>();
const form = useTemplateRef("form");
const formKey = ref(0);
const values = shallowRef<McpItem>({});
const templateUri = ref("");
const runAs = ref([props.connection.id]);
const results = ref<Record<string, Result>>({});
let request: AbortController | undefined;
let batch: AbortController | undefined;

const listKind = computed(() => (props.kind === "skills" ? "resources" : props.kind));
const action = computed(
  () => ({ prompts: "Get prompt", resources: "Read", tools: "Run" })[listKind.value],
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
  [...items.value, ...templates.value].find((item) => mcpItemKey(item) === selected.value),
);
const restriction = computed(() => {
  if (props.kind === "tools" && current.value)
    return props.client.callRestriction?.(props.connection.id, String(current.value.name));
});
const isTemplate = computed(() => typeof current.value?.uriTemplate === "string");
const schema = computed(() => {
  const item = current.value;
  if (!item) return;
  if (props.kind === "prompts") return promptSchema(item);
  if (props.kind === "tools" && isMcpItem(item.inputSchema)) return item.inputSchema;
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
function count(report: McpChecks) {
  return "error" in report
    ? 0
    : "budget" in report
      ? report.diagnostics.length
      : report.clientFindings.length;
}
const findings = computed(() =>
  answers.value.reduce(
    (sum, { report }) => sum + count(report),
    checks.value ? count(checks.value) : 0,
  ),
);
defineExpose({ findings });

async function load() {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const { signal } = controller;
  const id = props.connection.id;
  loading.value = true;
  error.value = undefined;
  try {
    const list = await props.client.list({ id, kind: listKind.value }, signal);
    if (signal.aborted) return;
    const templateList =
      props.kind === "resources"
        ? await props.client.list({ id, kind: "resource-templates" }, signal)
        : [];
    if (signal.aborted) return;
    if (props.kind === "tools")
      checks.value = mcpChecks({ server: props.connection.server, tools: list });
    items.value =
      props.kind === "skills"
        ? list.filter((item) => typeof item.uri === "string" && item.uri.startsWith("skill://"))
        : list;
    templates.value = templateList;
    if (selected.value && !current.value) selected.value = undefined;
  } catch (cause) {
    if (!signal.aborted) error.value = cause;
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}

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
function invoke(id: string, name: string, signal: AbortSignal) {
  if (props.kind === "tools")
    return props.client.call!({ id, tool: name, arguments: values.value }, signal);
  if (props.kind === "prompts") {
    const strings = Object.fromEntries(
      Object.entries(values.value).flatMap(([key, value]) =>
        value === undefined || value === "" ? [] : [[key, String(value)]],
      ),
    );
    return props.client.prompt!({ id, name, arguments: strings }, signal);
  }
  return props.client.read!(
    { id, uri: isTemplate.value ? templateUri.value : String(current.value!.uri) },
    signal,
  );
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
  await Promise.all(
    targets.value.map(async ({ id }) => {
      try {
        const outcome = await invoke(id, name, signal);
        if (signal.aborted || !Object.hasOwn(results.value, id)) return;
        const checks =
          props.kind === "tools" && outcome.result
            ? mcpChecks({
                name,
                result: outcome.result,
                tools: id === props.connection.id ? items.value : undefined,
              })
            : undefined;
        results.value[id] = { checks, outcome };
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
  formKey.value++;
  values.value = {};
  results.value = {};
  templateUri.value = typeof item?.uriTemplate === "string" ? item.uriTemplate : "";
});
onMounted(load);
onBeforeUnmount(() => {
  request?.abort();
  batch?.abort();
});
</script>

<template>
  <section v-if="doctor" class="mc-page" aria-label="Doctor" :aria-busy="loading">
    <slot v-if="error" name="error" :error title="Couldn't load the tools" :retry="load">
      <p role="alert">
        Couldn't load the tools.
        <button type="button" class="mc-retry" @click="load">Try again</button>
      </p>
    </slot>
    <template v-else-if="checks">
      <article v-for="answer in answers" :key="answer.connection.id">
        <h3>{{ accountName(answer.connection) }} · {{ selected }}</h3>
        <McpChecksPanel :report="answer.report" />
      </article>
      <McpChecksPanel :report="checks" />
    </template>
    <p v-else>Loading tools…</p>
  </section>
  <McpExplorer
    v-show="!doctor"
    v-model:selected="selected"
    :items
    :templates
    :kind
    :label="`${connection.label} ${kind}`"
    :loading
  >
    <template #reload>
      <button
        type="button"
        class="mc-reload"
        :aria-label="`Reload ${kind}`"
        :disabled="loading"
        @click="load"
      >
        <McpViewIcon name="reload" />
      </button>
    </template>
    <template v-if="!doctor && error" #status>
      <slot name="error" :error :title="`Couldn't load the ${kind}`" :retry="load">
        <p role="alert">
          Couldn't load the {{ kind }}.
          <button type="button" class="mc-retry" @click="load">Try again</button>
        </p>
      </slot>
    </template>
    <template #badges="{ item }">
      <span
        v-for="hint in toolHints(item)"
        :key="hint.label"
        class="mc-hint"
        :data-tone="hint.tone"
        >{{ hint.label }}</span
      >
    </template>
    <template #default>
      <p v-if="restriction">{{ restriction }}</p>
      <p v-else-if="!execute">This connection only allows inspection.</p>
      <div
        v-else
        class="mc-operation"
        @keydown.meta.enter.prevent="run"
        @keydown.ctrl.enter.prevent="run"
      >
        <section
          v-if="listKind !== 'resources'"
          :key="formKey"
          class="mc-arguments"
          aria-label="Arguments"
        >
          <h4>Arguments</h4>
          <slot v-if="schema" name="arguments" :schema :values :update :submit="run">
            <McpArguments
              v-if="schema.properties && Object.keys(schema.properties).length"
              ref="form"
              :values
              :schema
              @change="change"
            />
            <p v-else>No argument fields are listed.</p>
          </slot>
          <p v-else>This {{ kind === "tools" ? "tool" : "prompt" }} takes no arguments.</p>
        </section>
        <label v-else-if="isTemplate" class="mc-input"
          >URI<input v-model="templateUri" spellcheck="false" autocomplete="off"
        /></label>
        <div class="mc-run-row">
          <button
            type="button"
            class="mc-run"
            :disabled="(isTemplate && !templateUri.trim()) || running || !targets.length"
            :aria-busy="running || undefined"
            @click="run"
          >
            <McpViewIcon name="run" />{{ action }}
          </button>
          <kbd title="Ctrl or Command + Enter">⌘ ↵</kbd>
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
            <slot v-else-if="result.outcome" name="result" :outcome="result.outcome">
              <McpResult :outcome="result.outcome" />
            </slot>
          </article>
        </div>
      </div>
    </template>
  </McpExplorer>
</template>
