<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from "vue";
import McpClientMark from "./McpClientMark.vue";
import { type McpGridRow, andList, effectLabel, mcpGrid, mcpHash, mcpMd, plural } from "../lib/mcp";
import { esc, hideTip, tipUnder } from "../lib/ui";

/**
  What each client does to each tool, as `mcpGrid()` lays it out: a row per tool, a column per client, each cell the
  worst effect or a check. Picking a cell says why under the grid, with a link that asks the view (`go`) to show the
  problem's fix. The worst cell starts picked. With no row to show, the clients follow as marks.
*/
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
  table.value
    ?.querySelector<HTMLButtonElement>(`tbody > tr:nth-child(${FIRST + 1}) button`)
    ?.focus();
}
const label = (id: string) => props.grid.clients.find((c) => c.id === id)?.label ?? id;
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

type Pick = { row: McpGridRow; client: string };
// Shallow, so a picked row stays the very object `grid.rows` holds.
const chosen = shallowRef<Pick>();
watch(
  () => props.grid,
  () => (chosen.value = undefined),
);
// The first cell with the grid's worst finding; rows come worst first, after the server's.
const worst = computed<Pick | undefined>(() => {
  const top =
    shown.value.find((row) => row.worst === "error") ??
    shown.value.find((row) => row.worst === "warn");
  const client =
    top && props.grid.clients.find((c) => top.cells[c.id]?.[0]?.severity === top.worst);
  return top && client && { row: top, client: client.id };
});
const picked = computed(() => chosen.value ?? worst.value);
const isPicked = (row: McpGridRow, client: string) =>
  picked.value?.row === row && picked.value.client === client;

const fineText = computed(() => `Fine in ${andList(props.grid.fine.map((c) => c.label))}.`);
const unlistedText = computed(() => {
  const { rows, unlisted } = props.grid;
  const noun = rows.some((row) => row.tool !== undefined) ? "other tool" : "tool";
  return `${plural(unlisted, noun)} ${unlisted === 1 ? "has" : "have"} no tool-specific findings in these clients.`;
});
</script>

<template>
  <section class="mc-grid" aria-label="What each client does to each tool">
    <template v-if="grid.rows.length">
      <div class="mc-gw">
        <table ref="table" class="mc-gt">
          <thead>
            <tr>
              <th scope="col"><span class="sr">Tool</span></th>
              <th v-for="c in grid.clients" :key="c.id" scope="col">
                <span data-slot="avatar" aria-hidden="true"
                  ><McpClientMark :id="c.id" :label="c.label"
                /></span>
                {{ c.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in shown" :key="name(row)">
              <th scope="row" class="mono" :title="name(row)">{{ name(row) }}</th>
              <td
                v-for="{ c, finding, ok } in cellsOf(row)"
                :key="c.id"
                :class="finding ? `s-${finding.severity}` : ok && 'ok'"
              >
                <button
                  v-if="finding"
                  type="button"
                  :aria-pressed="isPicked(row, c.id)"
                  :aria-label="`${effectLabel(finding.effect)}: ${name(row)} in ${c.label}`"
                  @click="chosen = { row, client: c.id }"
                >
                  {{ effectLabel(finding.effect) }}
                </button>
                <template v-else-if="ok"
                  ><span aria-hidden="true">✓</span
                  ><span class="sr">No problem with this row</span></template
                >
                <template v-else
                  ><span aria-hidden="true">·</span
                  ><span class="sr">No finding for this row</span></template
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="shown.length < grid.rows.length" type="button" class="mc-link" @click="showAll">
        {{ plural(grid.rows.length - FIRST, "more tool") }}
      </button>
      <div v-if="picked" class="mc-gd">
        <p>
          <b>{{ label(picked.client) }} · {{ name(picked.row) }}</b>
        </p>
        <ul>
          <li v-for="f in picked.row.cells[picked.client]" :key="f.anchor">
            {{ effectLabel(f.effect) }}. <span v-html="mcpMd(f.message)" />{{ " " }}
            <a :href="mcpHash(f.anchor)" @click.prevent="emit('go', f.anchor)"
              >How to fix ({{ f.code }})</a
            >
          </li>
        </ul>
      </div>
      <p v-if="grid.unlisted" class="mc-small">{{ unlistedText }}</p>
    </template>
    <div v-if="!grid.rows.length && grid.fine.length" class="mc-fine">
      <ul data-slot="vh-avatar-group" :aria-label="fineText">
        <li
          v-for="c in grid.fine"
          :key="c.id"
          data-slot="avatar"
          tabindex="0"
          :aria-label="c.label"
          @mouseenter="tipUnder($event, esc(c.label))"
          @mouseleave="hideTip"
          @focus="tipUnder($event, esc(c.label))"
          @blur="hideTip"
        >
          <McpClientMark :id="c.id" :label="c.label" />
        </li>
      </ul>
      <span v-if="grid.fine.length < grid.clients.length">{{ fineText }}</span>
    </div>
  </section>
</template>
