<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the keyboard picker ships with the Vue client
import { nextTick, ref, useId, useTemplateRef } from "vue";
defineProps<{ label: string; menu?: boolean }>();

const open = ref(false);
const trigger = useTemplateRef<HTMLButtonElement>("trigger");
const content = useTemplateRef<HTMLElement>("content");
const id = useId();

function close() {
  open.value = false;
  trigger.value?.focus();
}
function move(step: number) {
  const buttons = Array.from(content.value!.querySelectorAll("button"));
  const index = buttons.findIndex((button) => button === document.activeElement);
  buttons[(index + step + buttons.length) % buttons.length]?.focus();
}
async function toggle() {
  open.value = !open.value;
  await nextTick();
  if (open.value) {
    const current =
      content.value?.querySelector<HTMLButtonElement>("[aria-current]") ??
      content.value?.querySelector("button");
    current?.focus();
  }
}
function leave(event: FocusEvent) {
  if (
    !(
      event.relatedTarget instanceof Node &&
      event.currentTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
  )
    open.value = false;
}
</script>

<template>
  <div class="mc-picker-wrap" @focusout="leave" @keydown.esc.stop="close">
    <button
      ref="trigger"
      class="mc-rail-button"
      type="button"
      :aria-label="label"
      :aria-expanded="open"
      :aria-controls="open ? id : undefined"
      :aria-haspopup="menu ? 'menu' : undefined"
      @click="toggle"
    >
      <slot name="trigger" />
    </button>
    <div
      v-if="open"
      :id
      ref="content"
      class="mc-popover"
      :role="menu ? 'menu' : undefined"
      :aria-label="menu ? 'Connection views' : undefined"
      @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)"
    >
      <slot :close="close" />
    </div>
  </div>
</template>
