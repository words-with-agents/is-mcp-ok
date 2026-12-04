<script setup lang="ts">
import type { NuxtError } from "nuxt/app";
import SiteTop from "~/components/SiteTop.vue";

const props = defineProps<{ error: NuxtError }>();
const missing = computed(() => props.error.status === 404);
useSeoMeta({ title: () => (missing.value ? "Not found · is-mcp-ok" : "Error · is-mcp-ok") });
</script>

<template>
  <NuxtLayout>
    <div class="land">
      <SiteTop />
      <main class="w mc">
        <div class="mc-state" :class="{ err: !missing }">
          <h1 class="px">{{ missing ? "There's no page here" : "This page broke" }}</h1>
          <p>
            {{
              missing
                ? "The address may be mistyped, or the page has moved."
                : "Something went wrong while it rendered. Try again in a moment."
            }}
          </p>
          <div>
            <button
              type="button"
              data-slot="button"
              data-variant="solid"
              @click="clearError({ redirect: '/' })"
            >
              Check a server
            </button>
          </div>
        </div>
      </main>
    </div>
  </NuxtLayout>
</template>
