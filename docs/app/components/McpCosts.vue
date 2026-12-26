<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone Vue entry
import { computed } from "vue";
import { Tabs, TabsItem } from "comark-tabs/vue";
import { mcpBudgetCost } from "is-mcp-ok";
import { fmt } from "../lib/format";
import type { McpCheckBudget } from "../lib/mcp";
import McpList from "./McpList.vue";
const props = defineProps<{ budget: McpCheckBudget; output: Map<string, number> }>();
defineEmits<{ select: [name: string] }>();
// Keep input and output sorts separate so recording a tool's output doesn't re-sort every input tool.
const inputView = computed(() => ({
  label: "Input",
  total: mcpBudgetCost(props.budget),
  rows: [...props.budget.tools].sort((a, b) => b.total - a.total),
}));
const outputView = computed(() => ({
  label: "Output",
  total: [...props.output.values()].reduce((a, b) => a + b, 0),
  rows: [...props.output]
    .map(([tool, total]) => ({ tool, total }))
    .sort((a, b) => b.total - a.total),
}));
const views = computed(() => [inputView.value, outputView.value]);
</script>
<template>
  <section class="mc-costs">
    <h2>Token cost</h2>
    <Tabs :labels="['Input', 'Output']">
      <TabsItem
        v-for="({ label, total, rows }, index) in views"
        :key="label"
        :index="index + 1"
        :label
      >
        <p v-if="!index"><strong>≈{{ fmt(total) }}</strong> input tokens before the first call</p>
        <p v-if="!index">
          {{ fmt(budget.total) }} for tool definitions and {{ fmt(budget.instructions) }} for server
          instructions. Excludes call arguments and output schemas.
        </p>
        <p v-else-if="rows.length">
          <strong>≈{{ fmt(total) }}</strong> output tokens across the latest result per tool for
          this account. Excludes media.
        </p>
        <p v-else>Run a tool to estimate its output tokens.</p>
        <section v-if="rows.length" aria-label="Tool costs">
          <McpList v-slot="{ shown, extraRef }" :items="rows" :limit="50">
            <button
              v-for="(row, rowIndex) in shown"
              :key="row.tool"
              :ref="extraRef(rowIndex)"
              type="button"
              @click="$emit('select', row.tool)"
            >
              <code>{{ row.tool }}</code>
              <meter
                min="0"
                :max="rows[0]!.total || 1"
                :value="row.total"
                :aria-label="label + ' tokens'"
              />
              {{ fmt(row.total) }}
            </button>
          </McpList>
        </section>
      </TabsItem>
    </Tabs>
  </section>
</template>
