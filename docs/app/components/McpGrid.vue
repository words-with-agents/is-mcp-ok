<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from "vue";
import McpClientMark from "./McpClientMark.vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import { type McpGridRow, effectLabel, mcpGrid, mcpHash, mcpMd, plural } from "../lib/mcp";

/** A finding opens next to its tool. On small screens the whole row opens all its findings in one tap. */
const props = defineProps<{ grid: ReturnType<typeof mcpGrid> }>();
const emit = defineEmits<{ go: [anchor: string] }>();

// Past this many rows, all but the first FIRST fold away.
const FOLD = 8;
const FIRST = 5;

const open = ref(false);
const shown = computed(() =>
  open.value || props.grid.rows.length <= FOLD ? props.grid.rows : props.grid.rows.slice(0, FIRST),
);
const table = useTemplateRef<HTMLTableElement>("table");
async function showAll() {
  open.value = true;
  await nextTick();
  table.value?.querySelector<HTMLButtonElement>(`tbody:nth-of-type(${FIRST + 1}) button`)?.focus();
}
const name = (row: McpGridRow) => row.tool ?? "server";
// An error in one row can drop the whole list ("none of them load"), so a client with one gets no check anywhere.
const listed = computed(() => {
  const broken = new Set(
    props.grid.rows.flatMap((row) =>
      Object.entries(row.cells).flatMap(([id, cell]) =>
        cell[0]?.severity === "error" ? [id] : [],
      ),
    ),
  );
  return new Set(props.grid.clients.filter((c) => !broken.has(c.id)).map((c) => c.id));
});
const cellsOf = (row: McpGridRow) =>
  props.grid.clients.map((c) => ({ c, finding: row.cells[c.id]?.[0], ok: listed.value.has(c.id) }));

const narrow = useMediaQuery("(max-width: 459px)");
const picked = shallowRef<{ row: McpGridRow; client?: string }>();
watch([() => props.grid, narrow], () => (picked.value = undefined));
const isPicked = (row: McpGridRow, client?: string) =>
  picked.value?.row === row && picked.value.client === client;
function pick(row: McpGridRow, client?: string) {
  picked.value = isPicked(row, client) ? undefined : { row, client };
}
const legend = { error: "Error", warn: "Warning", info: "Note" };
const statuses = computed(
  () =>
    new Set(
      props.grid.rows.flatMap((row) => Object.values(row.cells).map((cell) => cell[0]?.severity)),
    ),
);
const details = computed(() => {
  const selection = picked.value;
  if (!selection) return [];
  return props.grid.clients.flatMap(({ id, label }) =>
    selection.client && selection.client !== id
      ? []
      : (selection.row.cells[id] ?? []).map((f) => ({ ...f, label })),
  );
});
const unlistedText = computed(() => {
  const { rows, unlisted } = props.grid;
  const noun = rows.some((row) => row.tool !== undefined) ? "other tool" : "tool";
  return `${plural(unlisted, noun)} ${unlisted === 1 ? "has" : "have"} no tool-specific findings in these clients.`;
});
</script>

<template>
  <section class="mc-grid" aria-label="What each client does to each tool">
    <div class="mc-keyline">
      <details :open="!grid.rows.length">
        <summary>{{ plural(grid.clients.length, "client") }}</summary>
        <ul>
          <li v-for="c in grid.clients" :key="c.id">
            <McpClientMark :id="c.id" :label="c.label" />{{ c.label }}
          </li>
        </ul>
      </details>
      <template v-for="(label, status) in legend" :key="status">
        <span v-if="statuses.has(status)"><McpStatusIcon :status="status" />{{ label }}</span>
      </template>
    </div>
    <template v-if="grid.rows.length">
      <table ref="table" class="mc-gt" :style="{ '--clients': grid.clients.length }">
        <thead>
          <tr>
            <th scope="col">Tool</th>
            <th v-for="c in grid.clients" :key="c.id" scope="col" :title="c.label">
              <McpClientMark :id="c.id" :label="c.label" />
              <span class="sr">{{ c.label }}</span>
            </th>
          </tr>
        </thead>
        <tbody v-for="row in shown" :key="row.tool ?? 0">
          <tr>
            <th scope="row" class="mono">
              <button v-if="narrow" type="button" :aria-expanded="isPicked(row)" @click="pick(row)">
                {{ name(row) }}
              </button>
              <template v-else>{{ name(row) }}</template>
            </th>
            <td
              v-for="{ c, finding, ok } in cellsOf(row)"
              :key="c.id"
              :class="finding ? `s-${finding.severity}` : ok && 'ok'"
            >
              <button
                v-if="finding && !narrow"
                type="button"
                :aria-expanded="isPicked(row, c.id)"
                :aria-label="`${legend[finding.severity]}: ${name(row)} in ${c.label} (${effectLabel(finding.effect)})`"
                @click="pick(row, c.id)"
              >
                <McpStatusIcon :status="finding.severity" />
              </button>
              <template v-else-if="finding">
                <McpStatusIcon :status="finding.severity" /><span class="sr">{{
                  legend[finding.severity]
                }}</span>
              </template>
              <template v-else-if="ok">
                <McpStatusIcon status="ok" /><span class="sr">No problem with this row</span>
              </template>
              <template v-else>
                <span aria-hidden="true">·</span><span class="sr">No finding for this row</span>
              </template>
            </td>
          </tr>
          <tr v-if="picked?.row === row">
            <td class="mc-gd" :colspan="grid.clients.length + 1">
              <ul>
                <li v-for="(f, i) in details" :key="i">
                  <b>{{ f.label }}</b> · <span v-html="mcpMd(f.message)" />{{ " " }}
                  <a :href="mcpHash(f.anchor)" @click.prevent="emit('go', f.anchor)"
                    >{{ f.severity === "info" ? "Details" : "How to fix" }} ({{ f.code }})</a
                  >
                </li>
              </ul>
            </td>
          </tr>
        </tbody>
      </table>
      <button v-if="shown.length < grid.rows.length" type="button" class="mc-link" @click="showAll">
        {{ plural(grid.rows.length - FIRST, "more tool") }}
      </button>
      <p v-if="grid.unlisted" class="mc-small">{{ unlistedText }}</p>
    </template>
  </section>
</template>
