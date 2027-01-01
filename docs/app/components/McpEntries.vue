<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the result viewer also renders in a standalone iframe
import { computed, ref, watch } from "vue";
import type { McpItem } from "../lib/items";
import { fmt } from "../lib/format";

/** A resource whose text is a JSON list, as entries to search and page through. */
const props = defineProps<{ entries: McpItem[] }>();

const PAGE = 10;
const query = ref("");
const start = ref(0);
watch([query, () => props.entries], () => (start.value = 0));

const text = (value: unknown) => (typeof value === "string" ? value : "");
function row(item: McpItem, index: number) {
  const heading = ["title", "name", "label", "id"].find((key) => text(item[key]));
  const body = ["description", "summary"].find((key) => text(item[key]));
  const link = ["url", "href", "link"].find((key) => /^https?:\/\//.test(text(item[key])));
  const nestedStrings: string[] = [];
  function indexString(key: string, value: unknown) {
    // JSON display escapes quotes and backslashes that users type literally.
    if (/["\\]/.test(key)) nestedStrings.push(key);
    if (typeof value === "string" && /["\\]/.test(value)) nestedStrings.push(value);
    return value;
  }
  const entry = {
    title: heading ? text(item[heading]) : `Entry ${index + 1}`,
    description: body && text(item[body]),
    url: link && text(item[link]),
    fields: Object.entries(item)
      .filter(([key, value]) => ![heading, body, link].includes(key) && value !== null)
      .map(([key, value]) => ({
        key,
        value: typeof value === "object" ? JSON.stringify(value, indexString) : String(value),
      })),
  };
  const search = [
    entry.title,
    entry.description,
    entry.url,
    ...Object.keys(item),
    ...nestedStrings,
    ...entry.fields.map((field) => field.value),
  ]
    .join("\n")
    .toLowerCase();
  return { ...entry, search };
}
const rows = computed(() => props.entries.map(row));
const matches = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return needle ? rows.value.filter((entry) => entry.search.includes(needle)) : rows.value;
});
</script>

<template>
  <section class="mc-entries" aria-label="Contents">
    <div class="mc-entries-bar">
      <input
        v-model="query"
        type="search"
        aria-label="Filter entries"
        placeholder="Filter entries…"
      />
      <span role="status">{{
        matches.length
          ? `${fmt(start + 1)}–${fmt(Math.min(start + PAGE, matches.length))} of ${fmt(matches.length)}`
          : "No matching entries"
      }}</span>
      <button
        type="button"
        class="mc-reload"
        aria-label="Previous entries"
        :disabled="!start"
        @click="start -= PAGE"
      >
        ‹
      </button>
      <button
        type="button"
        class="mc-reload"
        aria-label="Next entries"
        :disabled="start + PAGE >= matches.length"
        @click="start += PAGE"
      >
        ›
      </button>
    </div>
    <article v-for="(entry, index) in matches.slice(start, start + PAGE)" :key="start + index">
      <h3>
        <a v-if="entry.url" :href="entry.url" target="_blank" rel="noopener noreferrer">{{
          entry.title
        }}</a>
        <template v-else>{{ entry.title }}</template>
      </h3>
      <p v-if="entry.description">{{ entry.description }}</p>
      <dl v-if="entry.fields.length">
        <div v-for="field in entry.fields" :key="field.key">
          <dt>{{ field.key }}</dt>
          <dd>{{ field.value }}</dd>
        </div>
      </dl>
    </article>
  </section>
</template>
