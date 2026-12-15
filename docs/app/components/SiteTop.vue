<script setup lang="ts">
import ThemeToggle from "./ThemeToggle.vue";
</script>

<template>
  <header class="site w">
    <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
    <a href="/" class="home-link">
      <span class="lock">
        <img src="/logo.svg" width="24" height="24" alt="" />
        <span>is-mcp-ok<span>?</span></span>
      </span>
    </a>
    <nav aria-label="Site">
      <slot />
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a class="nav-link" href="/docs">Docs</a>
      <a class="nav-link" href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <ThemeToggle />
    </nav>
  </header>
</template>
