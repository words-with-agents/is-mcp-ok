<script setup lang="ts" generic="T">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the standalone report tests render this slot without Nuxt auto-imports
import { type ComponentPublicInstance, nextTick, ref } from "vue";

defineProps<{ items: T[] }>();
const limit = 5;
const open = ref(false);
let firstExtra: HTMLElement | undefined;

function setFirstExtra(element: Element | ComponentPublicInstance | null) {
  firstExtra = element instanceof HTMLElement ? element : undefined;
}

function extraRef(index: number) {
  return index === limit ? setFirstExtra : undefined;
}

async function toggle() {
  open.value = !open.value;
  if (!open.value) return;
  await nextTick();
  firstExtra?.focus();
}
</script>

<template>
  <slot :shown="open ? items : items.slice(0, limit)" :extra-ref="extraRef" />
  <button
    v-if="items.length > limit"
    type="button"
    class="mc-more"
    :aria-expanded="open"
    @click="toggle"
  >
    {{ open ? "Show less" : `Show ${items.length - limit} more` }}
  </button>
</template>
