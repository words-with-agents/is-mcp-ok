<script setup lang="ts">
import type { McpView } from "../lib/client";

defineProps<{ name: McpView | "switch" | "reload" | "run" | "down" | "panel" }>();
const paths = {
  tools:
    "M20.5 4.5a6 6 0 0 1-7.8 7.8l-8 8a2 2 0 0 1-2.8-2.8l8-8A6 6 0 0 1 17.7 1.7L13 6.4l2.8 2.8Z",
  prompts: "M3 21V5q0-2 2-2h14q2 0 2 2v10q0 2-2 2H7ZM7 8h10M7 12h6",
  resources: "M5 3q0-1 1-1h8l5 5v14q0 1-1 1H6q-1 0-1-1ZM14 2v6h5M9 12h6M9 16h6",
  skills: "M12 5Q8 2 2 4v15q6-2 10 1 4-3 10-1V4q-6-2-10 1v15",
  server: "M2 3h20v7H2ZM2 14h20v7H2ZM6 6.5h.2M6 17.5h.2",
  doctor: "M2 10C0 4 7 0 12 6c5-6 12-2 10 4-1 4-6 8-10 11-2-1-5-4-7-6M2 12h6l2-3 3 6 2-3h7",
  costs: "M5 20V10M12 20V3M19 20v-6",
  panel: "M3 3h18v18H3zM10 3v18m7-12-3 3 3 3",
  switch: "m7 9 5-5 5 5M7 15l5 5 5-5",
  reload: "M20 5v5h-5M20 10a8 8 0 1 0-1.6 7",
  run: "M6 4v16l13-8Z",
  down: "m6 9 6 6 6-6",
};
</script>

<template>
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path :d="paths[name]" />
  </svg>
</template>
