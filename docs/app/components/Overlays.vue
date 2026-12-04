<script setup lang="ts">
import { ToastRegion } from "@ui-sdk/vue/toast";
import { computed } from "vue";
import { tip } from "../lib/ui";

/** The tooltip and the toasts every view uses; the host renders this once, after its page. */
const at = computed(() => ({ left: `${tip.x}px`, top: `${tip.y}px` }));
</script>

<template>
  <!-- doctor-disable-next-line design-system/no-inline-styles -- the tooltip follows the pointer -->
  <!-- doctor-disable-next-line vue/security/restrict-v-html -- showTip() gets only esc() and the code spans McpProblem adds to it -->
  <div class="tip" :data-on="tip.on || undefined" :style="at" v-html="tip.html" />
  <ToastRegion side="bottom" align="center" />
</template>
