<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the package renders saved tools outside Nuxt
import { computed } from "vue";
import McpExplorer from "./McpExplorer.vue";
import McpAnswers from "./McpAnswers.vue";
import { type McpCheck, mcpAnchor } from "../lib/mcp";
import { fmt } from "../lib/format";

const props = defineProps<{ report: McpCheck }>();
defineEmits<{ navigate: [anchor: string] }>();
const tool = defineModel<string>("selected");
const tools = computed(() => props.report.matrix.tools.map(({ tool: name }) => ({ name })));
const cost = computed(() => props.report.budget.tools.find((row) => row.tool === tool.value));
const issues = computed(() => props.report.diagnostics.filter((d) => d.tool === tool.value));
const answers = computed(() => props.report.answers.filter((a) => a.tool === tool.value));
const labels = computed(() => Object.fromEntries(props.report.clients.map((c) => [c.id, c.label])));
</script>

<template>
  <McpExplorer v-model:selected="tool" :items="tools" label="Tools">
    <p v-if="cost">
      ~{{ fmt(cost.total) }} Claude tokens · {{ fmt(cost.description) }} for the description ·
      {{ fmt(cost.inputSchema) }} for the input schema
    </p>
    <p v-if="!issues.length">No tool-specific findings.</p>
    <p v-for="issue in issues" :key="issue.code">
      <button type="button" class="mc-more" @click="$emit('navigate', mcpAnchor(issue))">
        {{ issue.code }} · {{ issue.fix }}
      </button>
    </p>
    <McpAnswers v-if="answers.length" :answers="answers" :labels="labels" />
  </McpExplorer>
</template>
