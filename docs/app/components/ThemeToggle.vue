<script setup lang="ts">
import { useMounted } from "@vueuse/core";
import { computed } from "vue";

const mode = useColorMode();
const mounted = useMounted();
const dark = computed(() => mounted.value && mode.value === "dark");
</script>

<template>
  <button
    type="button"
    data-slot="button"
    data-variant="ghost"
    :aria-label="dark ? 'Use light theme' : 'Use dark theme'"
    @click="mode.preference = dark ? 'light' : 'dark'"
  >
    <svg
      v-if="dark"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="3" />
      <path
        d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"
      />
    </svg>
    <svg
      v-else
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" />
    </svg>
  </button>
</template>
