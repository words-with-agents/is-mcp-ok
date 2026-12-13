<script setup lang="ts">
import ThemeToggle from "./ThemeToggle.vue";
</script>

<template>
  <header class="site w">
    <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
    <a href="/" class="home-link"
      ><span class="lock"
        ><svg viewBox="0 0 30 30" aria-hidden="true">
          <path
            fill="currentColor"
            d="M0 0h8v8H0zM11 0h8v8h-8zM0 11h8v8H0zM11 11h8v8h-8zM22 11h8v8h-8zM0 22h8v8H0zM11 22h8v8h-8zM22 22h8v8h-8z"
          />
          <path fill="var(--signal)" d="M24 -3h8v8h-8z" /></svg
        ><span>is-mcp-ok<span>?</span></span></span
      ></a
    >
    <nav aria-label="Site">
      <slot />
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a class="nav-link" href="/docs">Docs</a>
      <a class="nav-link" href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <ThemeToggle />
    </nav>
  </header>
</template>
