<script setup lang="ts" generic="T">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the standalone report tests render this slot without Nuxt auto-imports
import { type ComponentPublicInstance, nextTick, ref, watch } from "vue";

const props = withDefaults(defineProps<{ items: T[]; limit?: number; active?: number }>(), {
  limit: 5,
});
const open = ref(false);
watch(
  () => props.active,
  (index) => {
    if (index !== undefined && index >= props.limit) open.value = true;
  },
  { immediate: true },
);
let firstExtra: HTMLElement | undefined;

function setFirstExtra(element: Element | ComponentPublicInstance | null) {
  firstExtra = element instanceof HTMLElement ? element : undefined;
}

function extraRef(index: number) {
  return index === props.limit ? setFirstExtra : undefined;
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
