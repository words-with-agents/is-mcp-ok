<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone Vue entry
import { computed } from "vue";
import { useClipboard } from "@vueuse/core";
import { fmt } from "../lib/format";
import { mcpProblems, mcpSessionFixPrompt } from "../lib/mcp";
import McpAnswers from "./McpAnswers.vue";
import McpFixes from "./McpFixes.vue";
import { MCP_CLIENT_LABELS } from "is-mcp-ok";

import type { McpChecks } from "../lib/checks";

const props = defineProps<{ report: McpChecks; target?: string }>();
const problems = computed(() => ("budget" in props.report ? mcpProblems(props.report) : []));
const { copy, copied } = useClipboard({ legacy: true });
</script>
<template>
  <div v-if="'error' in report" role="alert">Could not check compatibility. {{ report.error }}</div>
  <McpFixes
    v-else-if="'budget' in report"
    v-slot="{ problems: shown }"
    :report
    :problems
    :focus="target"
    no-copy
  >
    <button
      v-if="shown.length"
      type="button"
      class="mc-rail-button mc-copy-prompt"
      @click="copy(mcpSessionFixPrompt(shown))"
    >
      {{ copied ? "Copied" : "Copy fix prompt" }}
    </button>
  </McpFixes>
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
