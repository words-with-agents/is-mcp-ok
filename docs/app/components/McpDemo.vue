<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the demo runs in the form tests without Nuxt
import { computed, ref, useTemplateRef } from "vue";
import McpViewIcon from "./McpViewIcon.vue";
import { mcpDocs, plural } from "../lib/mcp";

const docs = ["Authentication", "OAuth setup", "Authorizing requests", "Pagination", "Rate limits"];
const tools = {
  "search.docs": { field: "query", value: "auth" },
  list_docs: { field: "limit", value: "2" },
  delete_doc: { field: "id", value: "doc_01" },
};
type Tool = keyof typeof tools;
const selected = ref<Tool>("search.docs");
const argument = ref<string | number>(tools[selected.value].value);
const removed = ref<number[]>([]);
const message = ref("");
const ran = ref(false);
const runButton = useTemplateRef("runButton");

function reset() {
  ran.value = false;
  message.value = "";
}
function select(tool: Tool) {
  selected.value = tool;
  argument.value = tools[tool].value;
  reset();
}

const results = computed(() => {
  if (!ran.value || selected.value === "delete_doc") return;
  const available = docs.filter((_, i) => !removed.value.includes(i));
  const query = String(argument.value).trim().toLowerCase();
  const rows =
    selected.value === "list_docs"
      ? available.slice(0, Number(query))
      : available.filter((title) => title.toLowerCase().includes(query));
  return { rows, bytes: new TextEncoder().encode(JSON.stringify(rows)).length };
});

function run() {
  ran.value = true;
  if (selected.value !== "delete_doc") return;
  const index = docs.findIndex((_, i) => `doc_0${i + 1}` === String(argument.value).trim());
  if (index < 0 || removed.value.includes(index)) {
    message.value = "No doc with that ID in the sample. Try doc_01 to doc_05.";
    return;
  }
  removed.value.push(index);
  message.value = `Deleted "${docs[index]}" from the simulated docs.`;
}

function undo() {
  const index = removed.value.pop()!;
  if (selected.value === "delete_doc") {
    argument.value = `doc_0${index + 1}`;
    message.value = `Restored "${docs[index]}" to the simulated docs.`;
  }
  if (!removed.value.length) runButton.value?.focus();
}
</script>

<template>
  <div class="hm-demo">
    <div class="library">
      <div class="library-items" role="group" aria-label="Simulated tools">
        <button
          v-for="(_, name) in tools"
          :key="name"
          type="button"
          class="slot"
          :aria-pressed="selected === name"
          @click="select(name)"
        >
          <McpViewIcon name="tools" />{{ name }}
        </button>
      </div>
    </div>
    <div>
      <h3>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" /></svg
        >Inspector
      </h3>
      <form class="row" @submit.prevent="run">
        <label
          ><span>{{ tools[selected].field }}</span>
          <input
            :key="selected"
            v-model="argument"
            :type="selected === 'list_docs' ? 'number' : 'text'"
            min="1"
            :max="docs.length"
            required
            autocomplete="off"
            spellcheck="false"
            @input="reset"
          />
        </label>
        <button ref="runButton" type="submit" data-slot="button" data-variant="solid">
          <McpViewIcon name="run" />Run example
        </button>
      </form>
      <output aria-label="Answer breakdown" class="hint">
        <template v-if="results">
          <b>{{ plural(results.rows.length, "result") }}</b> · {{ results.bytes }} B<br />{{
            results.rows.join(" · ")
          }}
        </template>
        <template v-else-if="selected === 'delete_doc'">{{
          message || "Try an ID like doc_01. This runs on simulated data, and you can undo it."
        }}</template>
        <template v-else>Change the query or limit and click Run example to see results.</template>
      </output>
      <button v-if="removed.length" type="button" class="undo" @click="undo">Undo</button>
    </div>
    <div aria-live="polite">
      <h3>
        <McpViewIcon name="doctor" />Doctor<small v-if="selected === 'search.docs'"
          ><a class="mono" :href="mcpDocs('MCP0007')" target="_blank" rel="noopener"
            >MCP0007 ↗</a
          ></small
        >
      </h3>
      <template v-if="selected === 'search.docs'">
        <p>
          Codex and VS Code rename <code>search.docs</code> to <code>search_docs</code> because of
          the dot.
        </p>
        <p class="fix">
          Rename <code>search.docs</code> to <code>search_docs</code> for consistent tool names.
        </p>
      </template>
      <p v-else-if="selected === 'list_docs'">
        <code>list_docs</code> passes all checks across nine clients.
      </p>
      <p v-else>
        Destructive write tool. Preview the target or require confirmation before deleting a real
        doc.
      </p>
    </div>
  </div>
</template>
