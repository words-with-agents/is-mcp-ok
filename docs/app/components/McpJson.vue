<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the client also runs outside Nuxt
import { computed, ref } from "vue";
import { plural } from "../lib/mcp";
const props = defineProps<{ value: unknown; field: string; depth?: number }>();
const entries = computed(() =>
  props.value && typeof props.value === "object" ? Object.entries(props.value) : [],
);
const long = computed(() => typeof props.value === "string" && props.value.length > 120);
const expanded = ref((props.depth ?? 0) < 3 && entries.value.length <= 4 && !long.value);
</script>
<template>
  <div class="mc-json">
    <template v-if="entries.length || long">
      <button type="button" :aria-expanded="expanded" @click="expanded = !expanded">
        <code>{{ field }}</code>
        <small>{{
          long
            ? plural(String(value).length, "character")
            : plural(entries.length, Array.isArray(value) ? "item" : "field")
        }}</small>
      </button>
      <div v-if="expanded">
        <code v-if="long">{{ JSON.stringify(value) }}</code>
        <McpJson
          v-for="[key, child] in entries"
          v-else
          :key="key"
          :field="key"
          :value="child"
          :depth="(depth ?? 0) + 1"
        />
      </div>
    </template>
    <code v-else>{{ field }}: <span>{{ JSON.stringify(value) }}</span></code>
  </div>
</template>
