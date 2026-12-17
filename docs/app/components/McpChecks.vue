<script setup lang="ts">
import { fmt } from "../lib/format";
import McpAnswers from "./McpAnswers.vue";
import McpFindings from "./McpFindings.vue";
import { MCP_CLIENT_LABELS } from "is-mcp-ok";

import type { McpChecks } from "../lib/checks";

const props = defineProps<{ report: McpChecks; target?: string }>();
</script>
<template>
  <div v-if="'error' in report" role="alert">Could not check compatibility. {{ report.error }}</div>
  <McpFindings v-else-if="'budget' in report" :report :target />
  <section v-else class="mc-checks" aria-label="Result compatibility">
    <header>
      <h3>Result compatibility</h3>
      <span title="Text or structured content only. Excludes media."
        >≈{{ fmt(report.tokens) }} tokens</span
      >
      <span v-if="report.missingTool"
        >Claude Code size check incomplete: no tool definition for this account.</span
      >
    </header>
    <div class="mc-res"><McpAnswers :answers="[report]" :labels="MCP_CLIENT_LABELS" open /></div>
  </section>
</template>
