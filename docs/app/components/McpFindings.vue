<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone Vue entry
import { computed, ref, watch } from "vue";
import { useClipboard } from "@vueuse/core";
import { mcpProblems, mcpSessionFixPrompt, problemTitle, type McpCheck } from "../lib/mcp";
import McpProblem from "./McpProblem.vue";
import McpClientMark from "./McpClientMark.vue";

const props = defineProps<{ report: McpCheck; target?: string }>();
const tool = ref(props.target ?? "");
watch(
  () => props.target,
  (value) => (tool.value = value ?? ""),
);
const client = ref("");
const query = ref("");
const severity = ref("");
const labels = computed(() => Object.fromEntries(props.report.clients.map((c) => [c.id, c.label])));
const filters = [
  ["", "All findings"],
  ["error", "Errors"],
  ["warn", "Warnings"],
  ["info", "Notes"],
] as const;
// Pre-index each diagnostic's lowercased haystack once per report so typing never rebuilds thousands of strings.
const indexed = computed(() =>
  props.report.diagnostics.map((d) => ({
    d,
    text: [
      d.tool,
      d.code,
      problemTitle(d.code),
      d.message,
      d.fix,
      ...d.findings.flatMap((f) => [f.pointer, f.message]),
    ]
      .join(" ")
      .toLowerCase(),
  })),
);
const matches = computed(() => {
  const wantedTool = tool.value;
  const wantedClient = client.value;
  const needle = query.value.trim().toLowerCase();
  const out = [];
  for (const entry of indexed.value) {
    const { d, text } = entry;
    if (wantedTool && d.tool !== wantedTool) continue;
    if (wantedClient && !d.clients.includes(wantedClient)) continue;
    if (needle && !text.includes(needle)) continue;
    out.push(d);
  }
  return out;
});
const counts = computed(() => {
  const by = new Map<string, number>([
    ["", matches.value.length],
    ["error", 0],
    ["warn", 0],
    ["info", 0],
  ]);
  for (const d of matches.value) by.set(d.severity, (by.get(d.severity) ?? 0) + 1);
  return by;
});
const groups = computed(() =>
  mcpProblems({
    ...props.report,
    diagnostics: severity.value
      ? matches.value.filter((d) => d.severity === severity.value)
      : matches.value,
  }),
);
const { copy, copied } = useClipboard({ legacy: true });
</script>
<template>
  <section class="mc-findings-list mc-res" aria-label="Tool list compatibility">
    <div class="mc-title">
      <p>Expand a rule to see the affected tools and fields.</p>
      <button
        v-if="groups.length"
        type="button"
        class="mc-rail-button"
        @click="copy(mcpSessionFixPrompt(groups))"
      >
        {{ copied ? "Copied" : "Copy fix prompt" }}
      </button>
    </div>
    <div class="mc-filters">
      <input
        type="search"
        v-model="query"
        aria-label="Search findings"
        placeholder="Search findings…"
      />
      <select v-model="tool" aria-label="Filter by tool">
        <option value="">All tools</option>
        <option v-for="row in report.matrix.tools" :key="row.tool">{{ row.tool }}</option>
      </select>
      <select v-model="client" aria-label="Filter by client">
        <option value="">All clients</option>
        <option v-for="{ id, label } in report.clients" :key="id" :value="id">{{ label }}</option>
      </select>
    </div>
    <div class="mc-run-row" role="group" aria-label="Severity">
      <button
        v-for="[key, title] in filters"
        :key="key"
        type="button"
        :aria-pressed="severity === key"
        @click="severity = key"
      >
        {{ title }} {{ counts.get(key) ?? 0 }}
      </button>
    </div>
    <p v-if="!groups.length" role="status">
      {{ report.diagnostics.length ? "No matching findings." : "No findings." }}
    </p>
    <ul class="mc-rule-row">
      <McpProblem
        v-for="problem in groups"
        :key="problem.code + problem.severity"
        :problem
        :labels
        :tools="report.toolCount"
        no-copy
      >
        <template #clients>
          <span v-for="id in problem.clients.keys()" :key="id" class="mc-client-name"
            ><McpClientMark :id :label="labels[id] ?? id" />{{ labels[id] ?? id }}</span
          >
        </template>
      </McpProblem>
    </ul>
  </section>
</template>
