<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the same entry runs in Vue hosts and on the Nuxt site
import { computed, defineAsyncComponent, nextTick, shallowRef, useTemplateRef, watch } from "vue";
import {
  itemKind,
  supports,
  type McpClientAdapter,
  type McpConnection,
  type McpView,
  type McpLiveSlots,
  type McpConnect,
} from "../lib/client";
import { plural, type McpCheck } from "../lib/mcp";
import type { CatalogEntry, CatalogLists } from "../lib/catalog";
import McpConsole from "./McpConsole.vue";
import McpPicker from "./McpPicker.vue";
import McpReportTools from "./McpReportTools.vue";
import McpViewIcon from "./McpViewIcon.vue";

const McpLive = defineAsyncComponent(() => import("./McpLive.vue"));
const props = defineProps<{
  client?: McpClientAdapter;
  report?: McpCheck;
  server?: string;
  anchor?: string;
  shareable?: boolean;
  showCalls?: boolean;
  sampling?: boolean;
  loading?: boolean;
}>();
const emit = defineEmits<{
  catalog: [items: CatalogEntry[]];
  link: [anchor: string];
  navigate: [anchor: string];
  connect: [request?: McpConnect];
}>();
defineSlots<
  McpLiveSlots & {
    server?(scope: { connection: McpConnection }): unknown;
    railActions?(): unknown;
    serverActions?(scope: { connection: McpConnection }): unknown;
    actions?(): unknown;
    samples?(): unknown;
  }
>();
const connection = defineModel<string>("connection");
const view = defineModel<string>("view");
const selected = defineModel<string>("selected");
const doctor = useTemplateRef("doctor");

const current = computed(() => {
  const connections = props.client?.connections;
  return connections?.find(({ id }) => id === connection.value) ?? connections?.[0];
});
// The last complete lists of each account, shown while they refresh. In memory only.
const known = shallowRef(new Map<string, CatalogLists>());
// A change can be a new sign-in on the same id, so nothing remembered outlives one. An account
// that leaves in the same update still saves into the old map, so it is replaced, not cleared.
watch(
  () => props.client?.connections,
  () => {
    known.value = new Map();
  },
  { deep: true, flush: "sync" },
);
const views = ["tools", "prompts", "resources", "skills", "server", "doctor", "costs"] as const;
const available = computed(() =>
  views.filter((tab) => {
    if (props.report) return tab === "tools" || tab === "doctor";
    const kind = itemKind(tab);
    if (kind === "server") return true;
    return current.value && supports(current.value, kind === "skills" ? "resources" : kind);
  }),
);
const active = computed(
  () =>
    available.value.find((tab) => tab === view.value) ??
    (props.report ? "doctor" : available.value[0]!),
);
const kind = computed(() => itemKind(active.value));
const count = computed(() => props.report?.diagnostics.length);
function label(tab: McpView) {
  if (tab === "costs") return "Token cost";
  return tab[0]!.toUpperCase() + tab.slice(1);
}
function switchView(tab: McpView) {
  if (itemKind(tab) !== kind.value) selected.value = undefined;
  view.value = tab;
}
function switchAccount(id: string) {
  if (current.value?.id === id) return;
  selected.value = undefined;
  connection.value = id;
}
async function navigate(anchor: string) {
  view.value = "doctor";
  await nextTick();
  doctor.value?.go(anchor);
}
watch(
  () => !props.report && !!current.value,
  (live) => {
    if (!live) emit("catalog", []);
  },
);
watch([() => props.anchor, () => props.showCalls, () => props.sampling], () => {
  if (props.report) view.value = "doctor";
});
</script>

<template>
  <div class="ismcpok mc-client" :class="{ 'mc-saved': report }">
    <div class="mc-shell">
      <div v-if="report" class="mc-rail">
        <nav aria-label="Connection views">
          <button
            v-for="tab in available"
            :key="tab"
            class="mc-rail-button"
            type="button"
            :aria-current="active === tab ? 'page' : undefined"
            @click="switchView(tab)"
          >
            <McpViewIcon :name="tab" />{{ label(tab) }}
            <span v-if="tab === 'doctor' && count" class="mc-findings"
              >{{ count }} <span class="sr">findings</span></span
            >
          </button>
        </nav>
        <McpPicker class="mc-view-picker" menu :label="`Choose view, ${label(active)}`">
          <template #trigger
            ><McpViewIcon :name="active" />{{ label(active) }}<McpViewIcon name="down"
          /></template>
          <template #default="{ close }">
            <button
              v-for="tab in available"
              :key="tab"
              role="menuitem"
              class="mc-rail-button"
              type="button"
              :aria-current="active === tab ? 'page' : undefined"
              @click="
                close();
                switchView(tab);
              "
            >
              <McpViewIcon :name="tab" />{{ label(tab) }}
            </button>
          </template>
        </McpPicker>
      </div>
      <div v-if="report" class="mc-report-body mc-res">
        <p class="sr" role="status">
          {{ plural(report.toolCount, "tool") }},
          {{ plural(report.diagnostics.filter((d) => d.severity === "error").length, "error") }},
          {{ plural(report.diagnostics.filter((d) => d.severity === "warn").length, "warning") }},
          {{ plural(report.diagnostics.filter((d) => d.severity === "info").length, "note") }}.
        </p>
        <McpConsole
          v-show="active === 'doctor'"
          ref="doctor"
          :report
          :server
          :anchor
          :shareable
          :show-calls
          :sampling
          @link="$emit('link', $event)"
          @navigate="$emit('navigate', $event)"
        >
          <template #actions><slot name="actions" /></template>
          <template #samples><slot name="samples" /></template>
        </McpConsole>
        <McpReportTools
          v-if="active === 'tools'"
          v-model:selected="selected"
          :report
          @navigate="navigate"
        />
      </div>
      <template v-else-if="client && current">
        <Suspense>
          <McpLive
            :key="JSON.stringify([current.id, current.status])"
            :client
            :connection="current"
            :known
            :active
            :available
            v-model:selected="selected"
            @view="switchView"
            @select="switchAccount"
            @connect="$emit('connect', $event)"
            @catalog="$emit('catalog', $event)"
          >
            <template #server>
              <slot name="server" :connection="current">
                <section aria-label="Server" class="mc-page">
                  <h3>
                    {{ current.server?.title ?? current.server?.name ?? current.label }}
                    {{ current.server?.version }}
                  </h3>
                  <code>{{ current.url }}</code>
                  <slot name="serverActions" :connection="current" />
                  <p>{{ current.server?.description }}</p>
                  <p>{{ current.server?.instructions }}</p>
                </section>
              </slot>
            </template>
            <template v-if="$slots.railActions" #railActions><slot name="railActions" /></template>
            <template v-if="$slots.arguments" #arguments="scope"
              ><slot name="arguments" v-bind="scope"
            /></template>
            <template v-if="$slots.result" #result="scope"
              ><slot name="result" v-bind="scope"
            /></template>
            <template v-if="$slots.error" #error="scope"
              ><slot name="error" v-bind="scope"
            /></template>
          </McpLive>
          <template #fallback
            ><div class="mc-rail mc-loading" aria-busy="true" aria-label="Loading MCP"
          /></template>
        </Suspense>
      </template>
      <div
        v-else-if="loading"
        class="mc-rail mc-loading"
        aria-busy="true"
        aria-label="Loading MCP"
      />
      <div v-else class="mc-page">
        <button
          v-if="client?.servers"
          class="mc-rail-button"
          type="button"
          @click="$emit('connect')"
        >
          Connect to a server
        </button>
        <p v-else>No MCP connections.</p>
      </div>
    </div>
  </div>
</template>

<style src="../assets/css/client.css"></style>
