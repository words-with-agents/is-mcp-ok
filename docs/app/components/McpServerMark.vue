<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

/**
  A server's favicon, loaded by the visitor's browser and never through ismcpok.dev, so no other service learns which
  server was checked. An MCP endpoint's own host often has none (mcp.deepwiki.com), so the site's domain comes next;
  when neither loads, the host's first letter stands in. The image waits for the mount: a server-rendered one can fail
  before hydration, and its `error` would never reach the fallback.
*/
const props = defineProps<{ host: string }>();

const sources = computed(() => {
  const labels = props.host.split(":")[0]!.split(".");
  const hosts = [props.host];
  if (labels.length > 2) hosts.push(labels.slice(1).join("."));
  return hosts.map((h) => `https://${h}/favicon.ico`);
});
const mounted = ref(false);
onMounted(() => (mounted.value = true));
const tried = ref(0);
watch(sources, () => (tried.value = 0));
const letter = computed(() => props.host.replace(/^(mcp|api)\./, "")[0]?.toUpperCase() ?? "?");
</script>

<template>
  <span class="mc-mk" aria-hidden="true">
    <img
      v-if="mounted && tried < sources.length"
      :key="sources[tried]"
      :src="sources[tried]"
      alt=""
      width="32"
      height="32"
      @error="tried++"
    />
    <span v-else-if="mounted">{{ letter }}</span>
  </span>
</template>
