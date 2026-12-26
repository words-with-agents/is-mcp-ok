<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the client also runs outside Nuxt
import { computed, ref } from "vue";
import { plural } from "../lib/mcp";

const PAGE = 100;

const props = defineProps<{ value: unknown; field: string; depth?: number }>();
const obj = computed(() =>
  props.value && typeof props.value === "object" ? props.value : undefined,
);
const count = computed(() => {
  if (!obj.value) return 0;
  return Array.isArray(obj.value) ? obj.value.length : Object.keys(obj.value).length;
});
const long = computed(() => typeof props.value === "string" && props.value.length > 120);
const expanded = ref((props.depth ?? 0) < 3 && count.value <= 4 && !long.value);
// Avoid allocating Object.entries on large collapsed arrays/objects until opened.
const entries = computed(() => (expanded.value && obj.value ? Object.entries(obj.value) : []));
const shown = ref(PAGE);
const remaining = computed(() => Math.max(0, entries.value.length - shown.value));
</script>
<template>
  <div class="mc-json">
    <template v-if="count || long">
      <button type="button" :aria-expanded="expanded" @click="expanded = !expanded">
        <code>{{ field }}</code>
        <small>{{
          long
            ? plural(String(value).length, "character")
            : plural(count, Array.isArray(value) ? "item" : "field")
        }}</small>
      </button>
      <div v-if="expanded">
        <code v-if="long">{{ JSON.stringify(value) }}</code>
        <template v-else>
          <McpJson
            v-for="[key, child] in entries.slice(0, shown)"
            :key="key"
            :field="key"
            :value="child"
            :depth="(depth ?? 0) + 1"
          />
          <button v-if="remaining" type="button" class="mc-more" @click="shown += PAGE">
            {{ remaining > PAGE ? `Show ${PAGE} of ${remaining} more` : `Show ${remaining} more` }}
          </button>
        </template>
      </div>
    </template>
    <code v-else>{{ field }}: <span>{{ JSON.stringify(value) }}</span></code>
  </div>
</template>
