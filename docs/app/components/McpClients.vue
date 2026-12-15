<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- McpClients is mounted directly in the client navigation tests without Nuxt
import { computed, shallowRef } from "vue";
import McpList from "./McpList.vue";
import McpClientMark from "./McpClientMark.vue";
import { type McpCheck, type McpClientCell, mcpClients, mcpHash, mcpMd, plural } from "../lib/mcp";
import McpStatusIcon from "./McpStatusIcon.vue";

const props = defineProps<{ report: McpCheck }>();
defineEmits<{ go: [anchor: string] }>();
const filter = shallowRef("");
const grid = computed(() => mcpClients(props.report, filter.value));
const labels = { error: "Error", warn: "Warning", info: "Note" };
const short: Record<string, string> = {
  "claude-directory": "Directory",
  "copilot-studio": "Copilot",
};
const selected = shallowRef<McpClientCell>();
</script>

<template>
  <div class="mc-clients">
    <div class="mc-overview">
      <slot />
      <label v-if="report.clients.length > 1" class="mc-comparison-filter">
        Filter client comparison
        <select v-model="filter" class="mc-client-filter" @change="selected = undefined">
          <option value="">All clients</option>
          <option v-for="client in report.clients" :key="client.id" :value="client.id">
            {{ client.label }}
          </option>
        </select>
      </label>
      <div v-if="grid.tools.length" class="mc-legend">
        <template v-for="(label, status) in labels" :key="status">
          <span v-if="grid.severities.has(status)"
            ><McpStatusIcon :status="status" />{{ label }}</span
          >
        </template>
      </div>
    </div>
    <ul v-if="!grid.tools.length" class="mc-tools">
      <li v-for="c in grid.clients" :key="c.id">
        <McpClientMark :id="c.id" :label="c.label" /> {{ c.label }}
      </li>
    </ul>
    <template v-else>
      <McpList v-slot="{ shown, extraRef }" :items="grid.tools">
        <div class="mc-scroll" tabindex="0" role="region" aria-label="Client comparison">
          <table>
            <thead>
              <tr>
                <th scope="col">Tool</th>
                <th
                  v-for="c in grid.clients"
                  :key="c.id"
                  scope="col"
                  :title="c.label"
                  :aria-label="c.label"
                >
                  <McpClientMark :id="c.id" :label="c.label" />{{ short[c.id] ?? c.label }}
                </th>
              </tr>
            </thead>
            <tbody v-for="(row, i) in shown" :key="row.tool ?? 0">
              <tr :ref="extraRef(i)" tabindex="-1">
                <th scope="row" class="mono">{{ row.tool ?? "Server" }}</th>
                <td v-for="cell in row.cells" :key="cell.client.id">
                  <button
                    v-if="cell.first"
                    type="button"
                    :aria-label="`${labels[cell.first.severity]}: ${row.tool ?? 'Server'} in ${cell.client.label}`"
                    :aria-expanded="selected === cell"
                    @click="selected = selected === cell ? undefined : cell"
                  >
                    <McpStatusIcon :status="cell.first.severity" />
                  </button>
                  <template v-else
                    ><span class="mc-empty" aria-hidden="true">–</span
                    ><span class="sr">No finding</span></template
                  >
                </td>
              </tr>
              <tr v-if="selected && row.cells.includes(selected)">
                <td :colspan="grid.clients.length + 1">
                  <div class="mc-breakdown">
                    <b>{{ selected.client.label }} · {{ row.tool ?? "Server" }}</b>
                    <p v-for="(f, j) in selected.findings" :key="j">
                      <span v-html="mcpMd(f.message)" />{{ " " }}
                      <a :href="mcpHash(f.anchor)" @click.prevent="$emit('go', f.anchor)"
                        >{{ f.severity === "info" ? "Details" : "How to fix" }} ({{ f.code }})</a
                      >
                    </p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </McpList>
      <p v-if="grid.clear" class="mc-small">
        {{ plural(grid.clear, "tool") }} with no tool-specific findings.
      </p>
    </template>
  </div>
</template>
