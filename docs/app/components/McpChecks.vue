<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- hosts load the compatibility report without Nuxt
import { computed } from "vue";

import { fmt } from "../lib/format";
import McpAnswers from "./McpAnswers.vue";
import McpConsole from "./McpConsole.vue";
import { MCP_CLIENT_LABELS, mcpBudgetCost } from "is-mcp-ok";

import type { McpChecks } from "../lib/checks";

const props = defineProps<{ report: McpChecks }>();
const summary = computed(() => {
  const report = props.report;
  if ("error" in report) return;
  if ("budget" in report)
    return {
      count: report.diagnostics.length,
      label: "Tool list",
      tokens: mcpBudgetCost(report.budget),
    };
  return {
    count: report.clientFindings.length,
    label: "Result",
    tokens: report.tokens,
    missingTool: report.missingTool,
  };
});
</script>

<template>
  <div v-if="'error' in report" role="alert">Could not check compatibility. {{ report.error }}</div>
  <section v-else-if="summary" class="mc-checks" :aria-label="`${summary.label} compatibility`">
    <header>
      <h3>{{ summary.label }} compatibility</h3>
      <span
        :title="
          summary.label === 'Result'
            ? 'Text or structured content only. Excludes media.'
            : 'Tool definitions and server instructions.'
        "
        >≈{{ fmt(summary.tokens) }} Claude tokens</span
      >
      <span v-if="summary.count"
        >{{ summary.count }} {{ summary.count === 1 ? "finding" : "findings" }}</span
      >
      <span v-else-if="!summary.missingTool">No findings</span>
      <span v-if="summary.missingTool"
        >Claude Code size check incomplete: no tool definition for this account.</span
      >
    </header>
    <div class="mc-res">
      <McpConsole v-if="'budget' in report" :report />
      <McpAnswers v-else :answers="[report]" :labels="MCP_CLIENT_LABELS" open />
    </div>
  </section>
</template>
