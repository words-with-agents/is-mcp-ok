<script setup lang="ts">
import Overlays from "~/components/Overlays.vue";
</script>

<template>
  <!-- The site's scope root: its styles and the kit's apply only inside, so a docs page keeps its own theme. -->
  <div class="ui-sdk ismcpok is-page">
    <slot />
    <Overlays />
  </div>
</template>

<style>
/* Tall reports and short sign-in screens share the same horizontal center. */
html:has(.is-page) {
  scrollbar-gutter: stable;
}
.is-page {
  min-height: 100dvh;
}
</style>
