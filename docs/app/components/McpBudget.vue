<script setup lang="ts">
import { computed } from "vue";
import McpList from "./McpList.vue";
import { fmt } from "../lib/format";
import { type McpCheckBudget, plural } from "../lib/mcp";

const props = defineProps<{ budget: McpCheckBudget }>();
const rows = computed(() => [...props.budget.tools].sort((a, b) => b.total - a.total));
</script>

<template>
  <section class="mc-list" aria-label="Tokens before any call">
    <p class="mc-small">
      Estimated Claude tokens for {{ plural(budget.tools.length, "tool") }} before any call.
      <template v-if="budget.outputSchemas"> Output schemas excluded.</template>
      <template v-if="budget.instructions">
        Instructions add ~{{ fmt(budget.instructions) }} tokens.</template
      >
    </p>
    <McpList v-slot="{ shown, extraRef }" :items="rows">
      <details v-for="(t, index) in shown" :key="t.tool" name="tool">
        <summary :ref="extraRef(index)">
          <span class="mc-tn">{{ t.tool }}</span>
          <span class="mc-amount">{{ fmt(t.total) }}</span>
        </summary>
        <p class="mc-breakdown">
          Description {{ fmt(t.description) }} · Input schema {{ fmt(t.inputSchema) }}
          <template v-if="t.outputSchema">
            · Output schema {{ fmt(t.outputSchema) }} (excluded)</template
          >
        </p>
      </details>
    </McpList>
  </section>
</template>
