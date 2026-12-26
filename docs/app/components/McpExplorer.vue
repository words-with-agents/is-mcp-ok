<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- hosts mount the explorer without Nuxt
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { mcpItemKey, type McpItem } from "../lib/items";
import McpList from "./McpList.vue";

const props = withDefaults(
  defineProps<{
    items: McpItem[];
    templates?: McpItem[];
    kind?: "tools" | "resources" | "prompts" | "skills";
    label?: string;
    loading?: boolean;
  }>(),
  { kind: "tools" },
);

const selected = defineModel<string>("selected");
const filter = ref("");
const search = useTemplateRef<HTMLInputElement>("search");
const back = useTemplateRef<HTMLButtonElement>("back");
let origin: HTMLButtonElement | undefined;

async function open(key: string, event: MouseEvent) {
  origin = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : undefined;
  selected.value = key;
  await nextTick();
  if (selected.value === key && back.value?.getClientRects().length) back.value.focus();
}

async function close() {
  const row = origin?.getAttribute("aria-current") === "true" ? origin : undefined;
  origin = undefined;
  selected.value = undefined;
  await nextTick();
  if (!current.value) (row?.isConnected ? row : search.value)?.focus();
}

const query = computed(() => filter.value.trim().toLowerCase());
const resourceList = computed(() => props.kind === "resources" || props.kind === "skills");
function text(value: unknown) {
  return typeof value === "string" ? value : "";
}
interface Row {
  item: McpItem;
  key: string;
  label: string;
  caption: string;
  search: string;
}
function toRows(list: McpItem[] | undefined): Row[] {
  const isRes = resourceList.value;
  return (list ?? []).map((item) => {
    const key = mcpItemKey(item);
    const name = text(item.name);
    const title = text(item.title);
    const desc = text(item.description);
    return {
      item,
      key,
      label: isRes ? title || name : name,
      caption: isRes ? key : desc.trim().split("\n")[0] || title,
      search:
        `${name}\n${title}\n${desc}\n${text(item.uri)}\n${text(item.uriTemplate)}`.toLowerCase(),
    };
  });
}
const itemRows = computed(() => toRows(props.items));
const templateRows = computed(() => toRows(props.templates));
const groups = computed(() => {
  const q = query.value;
  const keep = (rows: Row[]) => (q ? rows.filter((row) => row.search.includes(q)) : rows);
  return [
    { title: "", rows: keep(itemRows.value) },
    { title: "Templates", rows: keep(templateRows.value) },
  ].filter((group) => group.rows.length);
});
const current = computed(() => {
  const key = selected.value;
  if (key === undefined) return undefined;
  return (
    itemRows.value.find((row) => row.key === key)?.item ??
    templateRows.value.find((row) => row.key === key)?.item
  );
});
const activeIndex = (rows: Row[]) =>
  selected.value === undefined ? -1 : rows.findIndex((row) => row.key === selected.value);
</script>

<template>
  <div class="mc-explorer" :class="{ 'mc-empty-list': !items.length && !templates?.length }">
    <section class="mc-browser" :class="{ 'mc-has-item': current }" :aria-label="label || kind">
      <div class="mc-filter">
        <input
          ref="search"
          v-model="filter"
          type="search"
          :placeholder="`Filter ${kind}…`"
          :aria-label="`Filter ${kind}`"
        />
        <slot name="reload" />
      </div>
      <div class="mc-rows" :aria-busy="loading">
        <slot name="status">
          <p v-if="!items.length && !templates?.length">
            {{ loading ? "Loading…" : `This server lists no ${kind}.` }}
          </p>
          <p v-else-if="!groups.length">
            No {{ kind }} match “{{ filter }}”.
            <button type="button" @click="filter = ''">Clear filter</button>
          </p>
          <template v-for="group in groups" :key="group.title">
            <h4 v-if="group.title">{{ group.title }}</h4>
            <McpList
              v-slot="{ shown, extraRef }"
              :items="group.rows"
              :limit="100"
              :active="activeIndex(group.rows)"
            >
              <button
                v-for="(row, index) in shown"
                :key="row.key"
                :ref="extraRef(index)"
                type="button"
                class="mc-entry"
                :aria-current="selected === row.key || undefined"
                @click="open(row.key, $event)"
              >
                <strong>{{ row.label }}</strong>
                <span v-if="row.caption">{{ row.caption }}</span>
              </button>
            </McpList>
          </template>
        </slot>
      </div>
    </section>
    <section
      v-if="current"
      :key="selected"
      class="mc-detail"
      :aria-label="text(current.name) || mcpItemKey(current)"
    >
      <header>
        <button ref="back" type="button" class="mc-back" @click="close">← All {{ kind }}</button>
        <div>
          <h3>{{ text(current.name) || mcpItemKey(current) }}</h3>
          <slot name="badges" :item="current" />
          <code v-if="text(current.mimeType)">{{ text(current.mimeType) }}</code>
        </div>
        <b v-if="text(current.title) && current.title !== current.name">{{
          text(current.title)
        }}</b>
        <code v-if="text(current.uri)">{{ text(current.uri) }}</code>
        <code v-if="text(current.uriTemplate)">{{ text(current.uriTemplate) }}</code>
        <p v-if="text(current.description)">{{ text(current.description) }}</p>
      </header>
      <slot :item="current" />
    </section>
    <p v-else-if="items.length || templates?.length" class="mc-choose">
      Choose a {{ kind.slice(0, -1) }} to inspect it.
    </p>
  </div>
</template>

<style>
.mc-explorer {
  display: grid;
  min-height: 0;
  flex: 1;
  grid-template-columns: minmax(14rem, 18rem) minmax(0, 1fr);
  container: mc-explorer / inline-size;
  font-size: 13px;
  color: var(--muted-foreground);
  &.mc-empty-list {
    grid-template-columns: minmax(0, 1fr);
  }
  .mc-browser {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  &:not(.mc-empty-list) .mc-browser {
    border-inline-end: 1px solid var(--border);
  }
  .mc-filter {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
  }
  .mc-filter input {
    min-width: 0;
    flex: 1;
    background: var(--background);
    color: var(--foreground);
    border: 1px solid var(--input);
    border-radius: 6px;
    padding: 6px 9px;
  }
  .mc-rows {
    overflow: auto;
    padding: 8px;
  }
  .mc-rows :is(h4, p) {
    padding: 8px;
  }
  .mc-rows p button {
    text-decoration: underline;
  }
  .mc-entry {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    padding: 7px 8px;
    width: 100%;
    text-align: start;
    border-radius: 6px;
    font-size: 12px;
  }
  .mc-entry:hover,
  .mc-entry[aria-current] {
    background: var(--muted);
  }
  .mc-entry[aria-current] {
    color: var(--foreground);
  }
  .mc-entry > * {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mc-entry strong,
  .mc-detail > header h3 {
    font: 500 12px var(--font-mono);
    color: var(--foreground);
  }
  .mc-detail {
    grid-column: 2;
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 24px;
    padding: clamp(16px, 3cqi, 32px);
    overflow: auto;
    container-type: inline-size;
  }
  .mc-detail > header {
    display: grid;
    gap: 8px;
    overflow-wrap: anywhere;
  }
  .mc-detail > header div {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .mc-detail > header h3 {
    font-size: 14px;
    font-weight: 600;
  }
  .mc-detail > header p {
    white-space: pre-line;
    max-width: 68ch;
    line-height: 1.6;
  }
  .mc-choose {
    place-self: center;
    text-align: center;
    padding: 16px;
  }
  .mc-back {
    display: none;
  }
  @container mc-explorer (max-width: 660px) {
    .mc-browser,
    .mc-detail {
      grid-column: 1/-1;
    }
    .mc-browser.mc-has-item,
    .mc-choose {
      display: none;
    }
    .mc-back {
      display: block;
      justify-self: start;
      min-height: 36px;
    }
  }
}
</style>
