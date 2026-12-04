<script setup lang="ts">
import ThemeToggle from "./ThemeToggle.vue";

/**
 * The site's header: the mark and the name, which lead home, then the docs, the repository and the theme. The mark is a
 * 3×3 grid with one cell left out, the tool a client drops; public/logo.svg and the favicons draw the same cells.
 */
const cells = [
  [0, 0],
  [6, 0],
  [12, 0],
  [0, 6],
  [6, 6],
  [0, 12],
  [6, 12],
  [12, 12],
] as const;
</script>

<template>
  <header class="site w">
    <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
    <a href="/" class="home-link"
      ><span class="lock"
        ><svg viewBox="0 0 16 16" aria-hidden="true">
          <rect
            v-for="[x, y] in cells"
            :key="`${x}-${y}`"
            :x="x"
            :y="y"
            width="4"
            height="4"
            rx="0.5"
            fill="currentColor"
          /></svg
        >is-mcp-ok</span
      ></a
    >
    <nav aria-label="Site">
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a class="nav-link" href="/docs">Docs</a>
      <a class="nav-link" href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <ThemeToggle />
    </nav>
  </header>
</template>
