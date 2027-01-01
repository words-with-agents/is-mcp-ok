<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone Vue entry
import { computed, ref } from "vue";
import { skillFiles, type CatalogKind } from "../lib/catalog";
import { fmt } from "../lib/format";
import { mcpItemKey, type McpItem } from "../lib/items";
import McpViewIcon from "./McpViewIcon.vue";
import McpList from "./McpList.vue";

const props = defineProps<{
  kind: CatalogKind;
  items: McpItem[];
  selected?: string;
  /** Each tool's tokens by name, once the whole list is measured. */
  costs?: Map<string, number>;
}>();
defineEmits<{ select: [key: string] }>();
const folders = ref(new Set<string>());
// The server's own order until the visitor sorts.
const sort = ref<{ by: "name" | "tokens"; reverse: boolean }>();
function sortBy(by: "name" | "tokens") {
  sort.value = { by, reverse: sort.value?.by === by && !sort.value.reverse };
}
type Row = { main: McpItem; label: string; files: McpItem[]; tokens?: number };
const rows = computed<Row[]>(() => {
  if (props.kind === "skills") return skillFiles(props.items);
  const list = props.items.map((main): Row => ({
    main,
    label: typeof main.name === "string" && main.name ? main.name : mcpItemKey(main),
    files: [],
    tokens: props.costs?.get(String(main.name)),
  }));
  if (!sort.value || !props.costs) return list;
  const { by, reverse } = sort.value;
  list.sort((a, b) =>
    by === "name" ? a.label.localeCompare(b.label) : (b.tokens ?? 0) - (a.tokens ?? 0),
  );
  return reverse ? list.reverse() : list;
});
const active = computed(() =>
  rows.value.findIndex(
    (row) =>
      mcpItemKey(row.main) === props.selected ||
      row.files.some((file) => mcpItemKey(file) === props.selected),
  ),
);
</script>
<template>
  <section v-if="rows.length" class="mc-category">
    <h2>{{ kind[0]!.toUpperCase() + kind.slice(1) }} <small>{{ rows.length }}</small></h2>
    <div v-if="costs && rows.length > 1" class="mc-sorter" role="group" aria-label="Sort tools">
      <button
        v-for="by in ['name', 'tokens'] as const"
        :key="by"
        type="button"
        :aria-pressed="sort?.by === by"
        :data-reverse="(sort?.by === by && sort.reverse) || undefined"
        @click="sortBy(by)"
      >
        {{ by === "name" ? "Name" : "Tokens" }}
        <McpViewIcon v-if="sort?.by === by" name="down" />
      </button>
    </div>
    <McpList v-slot="{ shown, extraRef }" :items="rows" :limit="100" :active>
      <div
        v-for="({ main, label, files, tokens }, index) in shown"
        :key="mcpItemKey(main)"
        class="mc-catalog-row"
      >
        <button
          type="button"
          :ref="extraRef(index)"
          class="mc-rail-button mc-entry"
          :title="kind === 'resources' ? mcpItemKey(main) : label"
          :aria-current="active === index ? 'page' : undefined"
          @click="$emit('select', mcpItemKey(main))"
        >
          <span>{{ label }}</span>
          <small v-if="tokens !== undefined"
            >{{ fmt(tokens) }}<span class="sr"> tokens</span></small
          >
        </button>
        <button
          v-if="files.length"
          type="button"
          class="mc-reload"
          :aria-label="`Files in ${label}`"
          :aria-expanded="folders.has(label)"
          @click="folders.has(label) ? folders.delete(label) : folders.add(label)"
        >
          <McpViewIcon name="down" />
        </button>
        <div v-if="folders.has(label)" class="mc-files">
          <button
            v-for="file in files"
            :key="mcpItemKey(file)"
            type="button"
            class="mc-rail-button"
            :aria-current="selected === mcpItemKey(file) ? 'page' : undefined"
            @click="$emit('select', mcpItemKey(file))"
          >
            <span>{{ mcpItemKey(file).split("/").slice(3).join("/") }}</span>
          </button>
        </div>
      </div>
    </McpList>
  </section>
</template>
