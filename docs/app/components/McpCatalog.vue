<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone Vue entry
import { computed, ref, watch } from "vue";
import { skillFiles, type CatalogKind } from "../lib/catalog";
import { mcpItemKey, type McpItem } from "../lib/items";
import McpViewIcon from "./McpViewIcon.vue";
import McpList from "./McpList.vue";

const props = defineProps<{ kind: CatalogKind; items: McpItem[]; selected?: string }>();
defineEmits<{ select: [key: string] }>();
const closed = ref(false);
const folders = ref(new Set<string>());
const rows = computed(() =>
  props.kind === "skills"
    ? skillFiles(props.items)
    : props.items.map((main) => ({ main, label: mcpItemKey(main), files: [] as McpItem[] })),
);
const active = computed(() =>
  rows.value.findIndex(
    (row) =>
      mcpItemKey(row.main) === props.selected ||
      row.files.some((file) => mcpItemKey(file) === props.selected),
  ),
);
watch(active, (index) => {
  if (index >= 0) closed.value = false;
});
</script>
<template>
  <section v-if="rows.length" class="mc-category">
    <button class="mc-rail-button" type="button" :aria-expanded="!closed" @click="closed = !closed">
      <McpViewIcon :name="kind" />{{ kind[0]!.toUpperCase() + kind.slice(1) }}
      <small>{{ rows.length }}</small>
      <McpViewIcon name="down" />
    </button>
    <McpList v-if="!closed" v-slot="{ shown, extraRef }" :items="rows" :limit="7" :active>
      <div
        v-for="({ main, label, files }, index) in shown"
        :key="mcpItemKey(main)"
        class="mc-catalog-row"
      >
        <button
          type="button"
          :ref="extraRef(index)"
          class="mc-rail-button mc-entry"
          :title="label"
          :aria-current="active === index ? 'page' : undefined"
          @click="$emit('select', mcpItemKey(main))"
        >
          <span>{{ label }}</span>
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
