<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ host: string }>();
const letter = computed(() => props.host.replace(/^(mcp|api)\./, "")[0]?.toUpperCase() ?? "?");
</script>

<template>
  <span class="mc-mk" aria-hidden="true">{{ letter }}</span>
</template>
