<script setup lang="ts">
defineProps<{ host: string }>();

function letterOf(host: string) {
  return host.replace(/^(mcp|api)\./, "")[0]?.toUpperCase() ?? "?";
}
</script>

<template>
  <span class="mc-mk" aria-hidden="true">{{ letterOf(host) }}</span>
</template>
