<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the result viewer also renders in a standalone iframe
import { computed, ref } from "vue";
import type { McpOutcome } from "../lib/client";

const props = defineProps<{ outcome: McpOutcome }>();
const raw = ref(false);
const text = computed(() => {
  const { result, error } = props.outcome;
  if (error) return error.message;
  const blocks = result?.content ?? result?.messages ?? result?.contents;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .flatMap((block) => {
      const content = block?.content ?? block;
      return typeof content?.text === "string" ? [content.text] : [];
    })
    .join("\n\n");
});
</script>

<template>
  <div class="mc-result">
    <div>
      {{ outcome.error || outcome.result?.isError ? "Error" : "Result" }} ·
      {{ outcome.durationMs }} ms
      <button v-if="text" type="button" :aria-pressed="raw" @click="raw = !raw">JSON</button>
    </div>
    <pre v-if="!raw && text">{{ text }}</pre>
    <pre v-else>{{ JSON.stringify(outcome.error ?? outcome.result, null, 2) }}</pre>
  </div>
</template>
