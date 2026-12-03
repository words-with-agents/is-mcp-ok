<script setup lang="ts">
/** The site's header: the name, which leads home, then the diagnostic codes' reference and the repository. */
</script>

<template>
  <header class="site w">
    <a href="/" class="home-link"
      ><span class="lock" :style="{ '--mk': '22px' }">is-mcp-ok</span></a
    >
    <nav aria-label="Site">
      <a class="nav-link" href="/docs/reference/mcp">Docs</a>
      <a class="nav-link" href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
    </nav>
  </header>
</template>
