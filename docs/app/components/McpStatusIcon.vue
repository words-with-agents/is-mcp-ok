<script setup lang="ts">
import type { McpStatus } from "../lib/mcp";

defineProps<{ status: McpStatus }>();
</script>

<template>
  <svg
    class="mc-symbol"
    :class="`s-${status}`"
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path v-if="status === 'ok'" d="m5 12 4.5 4.5L19 7" />
    <path
      v-else-if="status === 'warn'"
      d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 4h.01"
    />
    <template v-else>
      <circle cx="12" cy="12" r="9" />
      <path v-if="status === 'error'" d="m9 9 6 6m0-6-6 6" />
      <path v-else d="M12 11v5m0-9h.01" />
    </template>
  </svg>
</template>
