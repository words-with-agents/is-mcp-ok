<script setup lang="ts" generic="T">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the standalone report tests render this slot without Nuxt auto-imports
import { ref } from "vue";

defineProps<{ items: T[] }>();
const limit = 5;
const open = ref(false);
</script>

<template>
  <slot :shown="open ? items : items.slice(0, limit)" />
  <button
    v-if="items.length > limit"
    type="button"
    class="mc-more"
    :aria-expanded="open"
    @click="open = !open"
  >
    {{ open ? "Show less" : `Show ${items.length - limit} more` }}
  </button>
</template>
