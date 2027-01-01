<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the report and the live Doctor render this without Nuxt
import { computed, ref, watch, watchEffect } from "vue";
import McpProblem from "./McpProblem.vue";
import {
  type McpCheck,
  type McpProblem as McpProblemGroup,
  clientDiagnostics,
  mcpProblems,
  plural,
  problemClients,
  problemLabel,
  problemTools,
} from "../lib/mcp";

/**
  The problems of a report as a list beside the one being read. One control narrows both to a client or a tool.
  `focus` is a tool to narrow to, and each `target` object opens its problem at its anchor with nothing filtered out.
*/
const props = defineProps<{
  report: McpCheck;
  problems: McpProblemGroup[];
  focus?: string;
  target?: { anchor: string; problem: McpProblemGroup };
  server?: string;
  noCopy?: boolean;
}>();
defineEmits<{ link: [anchor: string] }>();

const CLIENT = "client:";
const TOOL = "tool:";
const filter = ref("");
const open = ref("");
// A code's notes are a problem apart. Its severity can't be part of the key: a filter can lower it.
const key = (problem: McpProblemGroup) =>
  problem.severity === "info" ? `${problem.code}:info` : problem.code;
watch(
  () => props.focus,
  (tool) => (filter.value = tool ? TOOL + tool : ""),
  { immediate: true },
);
watch(
  () => props.target,
  (target) => {
    if (!target) return;
    filter.value = "";
    open.value = key(target.problem);
  },
  { immediate: true },
);
// A refreshed report can drop the client or tool it was narrowed to.
watchEffect(() => {
  const value = filter.value;
  if (!value) return;
  const present = value.startsWith(TOOL)
    ? props.report.matrix.tools.some(({ tool }) => TOOL + tool === value)
    : props.report.clients.some(({ id }) => CLIENT + id === value);
  if (!present) filter.value = "";
});

const labels = computed(() => Object.fromEntries(props.report.clients.map((c) => [c.id, c.label])));
const shown = computed(() => {
  if (!filter.value) return props.problems;
  // Scope first: a shared warning can become a note for the selected client.
  const items = props.problems.flatMap((problem) => problem.items);
  const diagnostics = filter.value.startsWith(TOOL)
    ? items.filter((d) => d.tool === filter.value.slice(TOOL.length))
    : clientDiagnostics(items, filter.value.slice(CLIENT.length));
  return mcpProblems({ ...props.report, diagnostics });
});
const multiple = computed(() => props.problems.length > 1 || shown.value.length > 1);
const current = computed(() => shown.value.find((p) => key(p) === open.value) ?? shown.value[0]);
const groups = computed(() =>
  (
    [
      ["error", "Blocking"],
      ["warn", "Warnings"],
      ["info", "Notes"],
    ] as const
  )
    .map(([severity, label]) => ({
      label,
      issues: shown.value.filter((p) => p.severity === severity),
    }))
    .filter((group) => group.issues.length),
);
function scope(problem: McpProblemGroup) {
  const clients = problemClients(problem);
  const [first] = clients;
  const who =
    first && clients.length === 1
      ? first === "claude-directory"
        ? "Claude connector directory"
        : labels.value[first]
      : plural(clients.length, "client");
  const count = problemTools(problem);
  return [count ? plural(count, "tool") : "Server", clients.length && who]
    .filter(Boolean)
    .join(" · ");
}
</script>

<template>
  <div class="mc-fixes mc-res">
    <slot :problems="shown" />
    <div class="mc-split" :class="{ 'mc-single': !multiple }">
      <aside v-if="problems.length > 0 || filter" aria-label="Problems">
        <span class="mc-select">
          <select
            class="mc-picker"
            :value="filter"
            aria-label="Filter by client or tool"
            @change="filter = ($event.target as HTMLSelectElement).value"
          >
            <option value="">All clients and tools</option>
            <optgroup label="Clients">
              <option v-for="{ id, label } in report.clients" :key="id" :value="CLIENT + id">
                {{ label }}
              </option>
            </optgroup>
            <optgroup v-if="report.matrix.tools.length" label="Tools">
              <option v-for="{ tool } in report.matrix.tools" :key="tool" :value="TOOL + tool">
                {{ tool }}
              </option>
            </optgroup>
          </select>
        </span>
        <button v-if="filter" type="button" class="mc-link" @click="filter = ''">
          Clear filter
        </button>
        <span v-if="shown.length > 1" class="mc-select mc-narrow">
          <select
            class="mc-picker"
            :value="current && key(current)"
            aria-label="Choose a problem"
            @change="open = ($event.target as HTMLSelectElement).value"
          >
            <optgroup v-for="group in groups" :key="group.label" :label="group.label">
              <option v-for="p in group.issues" :key="p.code" :value="key(p)">
                {{ problemLabel(p) }}
              </option>
            </optgroup>
          </select>
        </span>
        <div v-for="group in multiple ? groups : []" :key="group.label">
          <h2 v-if="groups.length > 1">{{ group.label }} <span>{{ group.issues.length }}</span></h2>
          <button
            v-for="p in group.issues"
            :key="p.code"
            type="button"
            :aria-pressed="p === current"
            @click="open = key(p)"
          >
            <span>{{ problemLabel(p) }}<small>{{ scope(p) }}</small></span>
          </button>
        </div>
      </aside>
      <ol v-if="current" class="mc-probs">
        <McpProblem
          :id="current.code"
          :key="key(current)"
          :hide-availability="!!filter"
          detail
          :problem="current"
          :server="report.server?.name || server"
          :labels
          :tools="report.toolCount"
          :target="target?.problem === current ? target : undefined"
          :no-copy
          @link="$emit('link', $event)"
        />
      </ol>
      <p v-else class="mc-nothing" role="status">
        {{ filter ? "No matching problems." : "No problems found." }}
      </p>
    </div>
  </div>
</template>
