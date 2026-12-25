<script setup lang="ts" generic="T">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the standalone report tests render this slot without Nuxt auto-imports
import { type ComponentPublicInstance, computed, nextTick, ref, watch } from "vue";

// A server can have thousands of tools, and mounting every row at once freezes the page for seconds.
const PAGE = 100;

const props = withDefaults(defineProps<{ items: T[]; limit?: number; active?: number }>(), {
  limit: 5,
});
const count = ref(props.limit);
const hidden = computed(() => Math.max(0, props.items.length - count.value));
watch(
  () => props.active,
  (index = -1) => {
    while (index >= count.value) count.value += PAGE;
  },
  { immediate: true },
);
let extraIndex = props.limit;
let firstExtra: HTMLElement | undefined;

function setFirstExtra(element: Element | ComponentPublicInstance | null) {
  firstExtra = element instanceof HTMLElement ? element : undefined;
}

function extraRef(index: number) {
  return index === extraIndex ? setFirstExtra : undefined;
}

async function toggle() {
  if (!hidden.value) {
    count.value = props.limit;
    return;
  }
  extraIndex = count.value;
  count.value += PAGE;
  await nextTick();
  firstExtra?.focus();
}
</script>

<template>
  <slot :shown="items.slice(0, count)" :extra-ref="extraRef" />
  <button
    v-if="items.length > limit"
    type="button"
    class="mc-more"
    :aria-expanded="!hidden"
    @click="toggle"
  >
    {{
      hidden > PAGE
        ? `Show ${PAGE} of ${hidden} more`
        : hidden
          ? `Show ${hidden} more`
          : "Show less"
    }}
  </button>
</template>
