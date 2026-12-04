<script setup lang="ts">
// `::is-mcp-ok-hero` on /docs: the headline and the pitch, a prompt for agents and a command for people, and the ways
// in, beside one tool as four clients receive it.

import { nth } from "../../lib/nth";

const slots = useSlots();

const tabs = [
  { slot: "agents", label: "For agents" },
  { slot: "humans", label: "For humans" },
].filter((tab) => slots[tab.slot]);
const tab = ref(tabs[0]?.slot);

const tabIds = useId();
const tabButtons = ref<HTMLButtonElement[]>([]);

// Arrow keys, Home and End move between tabs, as the ARIA tabs pattern does.
function onTabKey(event: KeyboardEvent, index: number) {
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[
    event.key
  ];
  if (next === undefined) return;
  event.preventDefault();
  const target = (next + tabs.length) % tabs.length;
  tab.value = nth(tabs, target).slot;
  tabButtons.value[target]?.focus();
}

// What four clients do with a tools/list that passes the MCP specification, from the client rules in src/clients.
const clients = [
  {
    name: "Claude Code",
    effect: "left out",
    why: "a schema that isn't valid draft 2020-12",
    worst: true,
  },
  { name: "VS Code", effect: "left out", why: "a schema that isn't valid draft-07", worst: true },
  {
    name: "Codex",
    effect: "stripped",
    why: "minimum and maxLength, gone before the model sees them",
  },
  { name: "Copilot Studio", effect: "dropped", why: "a $ref, on the standard harness" },
];
</script>

<template>
  <section class="mcp-hero">
    <div class="mcp-hero-copy">
      <slot />

      <div v-if="tabs.length" class="mcp-hero-tabs">
        <div role="tablist" aria-label="Start with is-mcp-ok" class="mcp-hero-tablist">
          <button
            v-for="(item, index) in tabs"
            :id="`${tabIds}-tab-${item.slot}`"
            :key="item.slot"
            ref="tabButtons"
            type="button"
            role="tab"
            class="mcp-hero-tab"
            :aria-selected="tab === item.slot"
            :aria-controls="`${tabIds}-panel-${item.slot}`"
            :tabindex="tab === item.slot ? 0 : -1"
            @click="tab = item.slot"
            @keydown="onTabKey($event, index)"
          >
            {{ item.label }}
          </button>
        </div>
        <div
          v-for="item in tabs"
          v-show="tab === item.slot"
          :id="`${tabIds}-panel-${item.slot}`"
          :key="item.slot"
          role="tabpanel"
          class="mcp-hero-panel docs-content"
          :aria-labelledby="`${tabIds}-tab-${item.slot}`"
        >
          <slot :name="item.slot" />
        </div>
      </div>

      <div class="mcp-hero-links">
        <UButton to="/docs/guide/installation" size="lg" trailing-icon="i-lucide-arrow-right">
          Get started
        </UButton>
        <UButton to="/" color="neutral" variant="outline" size="lg" icon="i-lucide-scan-search">
          Check a server
        </UButton>
        <UButton
          to="https://github.com/words-with-agents/is-mcp-ok"
          target="_blank"
          color="neutral"
          variant="ghost"
          size="lg"
          icon="i-simple-icons-github"
        >
          GitHub
        </UButton>
      </div>
    </div>

    <figure class="mcp-hero-tool">
      <figcaption>
        <code>tools/list</code>
        <span>valid MCP, as four clients read it</span>
      </figcaption>
      <ul>
        <li v-for="client in clients" :key="client.name" :class="{ worst: client.worst }">
          <b>{{ client.name }}</b>
          <span class="effect">{{ client.effect }}</span>
          <span class="why">{{ client.why }}</span>
        </li>
      </ul>
    </figure>
  </section>
</template>

<style scoped>
.mcp-hero {
  display: grid;
  /* minmax(0, …) so a long line in a code block scrolls inside its frame instead of widening the column. */
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;
  align-items: center;
  width: 100%;
  max-width: 76rem;
  margin-inline: auto;
  padding: 2.5rem 1rem 3.5rem;
}

@media (min-width: 40rem) {
  .mcp-hero {
    padding-inline: 1.5rem;
  }
}

@media (min-width: 64rem) {
  .mcp-hero {
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
    gap: 4rem;
    padding-block: 4.5rem 4rem;
  }
}

.mcp-hero-copy :deep(h1) {
  margin: 0;
  color: var(--ui-text-highlighted);
  font-size: clamp(2.25rem, 5vw, 3.25rem);
  font-weight: 650;
  line-height: 1.05;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

.mcp-hero-copy :deep(h1 + p) {
  max-width: 34rem;
  margin-top: 1.25rem;
  color: var(--ui-text-muted);
  font-size: 1.125rem;
  line-height: 1.6;
  text-wrap: pretty;
}

.mcp-hero-tabs {
  max-width: 36rem;
  margin-top: 1.75rem;
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: calc(var(--ui-radius) * 2);
  background: var(--ui-bg-muted);
}

.mcp-hero-tablist {
  display: flex;
  gap: 0.125rem;
  padding: 0.375rem;
  border-bottom: 1px solid var(--ui-border);
}

.mcp-hero-tab {
  padding: 0.3125rem 0.75rem;
  border-radius: 0.4375rem;
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition:
    color 0.15s,
    background-color 0.15s;
}

.mcp-hero-tab:hover {
  color: var(--ui-text-highlighted);
}

.mcp-hero-tab:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 1px;
}

.mcp-hero-tab[aria-selected="true"] {
  background: var(--ui-bg);
  color: var(--ui-text-highlighted);
  box-shadow: inset 0 0 0 1px var(--ui-border-accented);
}

/* Inside the frame the switch's border is the only line above the code. */
.mcp-hero-panel > :deep(*) {
  margin-block: 0;
}

.mcp-hero-panel :deep(:is(.ck, .ct)) {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.mcp-hero-panel :deep(pre) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.mcp-hero-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1.75rem;
}

.mcp-hero-tool {
  margin: 0;
  padding: 1.25rem;
  border: 1px solid var(--ui-border);
  border-radius: calc(var(--ui-radius) * 2);
  background: var(--ui-bg-elevated);
  font-size: 0.875rem;
}

.mcp-hero-tool figcaption {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: baseline;
  margin-bottom: 1rem;
  color: var(--ui-text-muted);
}

.mcp-hero-tool figcaption code {
  color: var(--ui-text-highlighted);
  font-size: 1rem;
}

.mcp-hero-tool ul {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mcp-hero-tool li {
  display: grid;
  grid-template-columns: 8rem 5.5rem minmax(0, 1fr);
  gap: 0.75rem;
  align-items: baseline;
  padding: 0.625rem 0.75rem;
  border-radius: var(--ui-radius);
  background: var(--ui-bg);
}

.mcp-hero-tool b {
  color: var(--ui-text-highlighted);
  font-weight: 550;
}

.mcp-hero-tool .effect {
  color: var(--ui-text-toned);
  font-family: var(--font-mono);
  font-size: 0.8125rem;
}

.mcp-hero-tool .worst .effect {
  color: var(--ui-error);
}

.mcp-hero-tool .why {
  color: var(--ui-text-muted);
}

@media (max-width: 30rem) {
  .mcp-hero-tool li {
    grid-template-columns: 1fr auto;
  }

  .mcp-hero-tool .why {
    grid-column: 1 / -1;
  }
}
</style>
