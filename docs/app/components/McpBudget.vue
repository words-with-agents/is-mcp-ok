<script setup lang="ts">
import { computed } from "vue";
import McpList from "./McpList.vue";
import { fmt } from "../lib/format";
import { type McpCheckBudget, plural } from "../lib/mcp";

const props = defineProps<{ budget: McpCheckBudget }>();
const rows = computed(() => [...props.budget.tools].sort((a, b) => b.total - a.total));
</script>

<template>
  <section class="mc-budget" aria-label="Tokens before any call">
    <p class="mc-small">
      Claude estimate for {{ plural(budget.tools.length, "tool") }} before the first call.
      <template v-if="budget.instructions">
        Instructions add ~{{ fmt(budget.instructions) }} tokens.</template
      >
      <template v-if="budget.outputSchemas"> Output schemas excluded.</template>
    </p>
    <McpList v-slot="{ shown, extraRef }" :items="rows">
      <div class="mc-scroll" tabindex="0" role="region" aria-label="Tool costs">
        <table>
          <thead>
            <tr>
              <th scope="col">Tool</th>
              <th scope="col">Total tokens</th>
              <th scope="col">Description</th>
              <th scope="col">Input schema</th>
              <th v-if="budget.outputSchemas" scope="col">Output schema</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(t, index) in shown" :key="t.tool" :ref="extraRef(index)" tabindex="-1">
              <th scope="row" class="mono">{{ t.tool }}</th>
              <td>{{ fmt(t.total) }}</td>
              <td>{{ fmt(t.description) }}</td>
              <td>{{ fmt(t.inputSchema) }}</td>
              <td v-if="budget.outputSchemas">{{ t.outputSchema ? fmt(t.outputSchema) : "–" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </McpList>
  </section>
</template>
