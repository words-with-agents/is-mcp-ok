<script setup lang="ts">
import ThemeToggle from "./ThemeToggle.vue";

/** The site's header: the name, which leads home, then the docs, the repository and the theme. */
</script>

<template>
  <header class="site w">
    <a href="/" class="home-link"
      ><span class="lock" :style="{ '--mk': '22px' }">is-mcp-ok</span></a
    >
    <nav aria-label="Site">
      <a class="nav-link" href="/docs">Docs</a>
      <a class="nav-link" href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <ThemeToggle />
    </nav>
  </header>
</template>
