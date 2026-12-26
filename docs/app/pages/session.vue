<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import CopyIcon from "~/components/CopyIcon.vue";
import Mcp from "~/components/Mcp.vue";
import SiteTop from "~/components/SiteTop.vue";
import { type McpCheck, mcpSessionPrompt } from "~/lib/mcp";
import { copied, copy } from "~/lib/ui";
import type { McpSessionOutcome } from "~/utils/mcpSession";

/**
  `/session#s=<code>` opens a recorded session's report: `is-mcp-ok <file> --web` builds the link, the session
  compressed into the fragment, which the browser never sends, so the server gets a plain page load. Without a
  fragment, or for a session too long for a link, the visitor drops `mcp-session.json` onto the page. Either way the
  tab checks the session (`utils/mcpSession.ts`, loaded only then) and builds the report itself.
*/
useSeoMeta({
  title: "A recorded MCP session · is-mcp-ok",
  description: "Open a recorded MCP session and see what its answers cost, read in your browser.",
});

const reading = ref(false);
const report = shallowRef<McpCheck>();
const sessionLink = ref<string>();
const name = ref("");
const errors = ref<string[]>();
const over = ref(false);

function show(outcome: McpSessionOutcome, link?: string) {
  reading.value = false;
  sessionLink.value = outcome.state === "done" ? link : undefined;
  if (outcome.state === "invalid") {
    errors.value = outcome.errors;
    return;
  }
  report.value = outcome.report;
  name.value = outcome.name ?? "Recorded session";
}

async function fromHash() {
  sessionLink.value = undefined;
  report.value = errors.value = undefined;
  if (!location.hash.includes("s=")) return;
  const link = location.href;
  reading.value = true;
  const { openSessionLink } = await import("~/utils/mcpSession");
  show(await openSessionLink(link), link);
}

async function fromFile(file: File | undefined) {
  if (!file) return;
  sessionLink.value = undefined;
  report.value = errors.value = undefined;
  reading.value = true;
  const { openSessionFile } = await import("~/utils/mcpSession");
  show(await openSessionFile(file));
}

// The page is prerendered, so Nuxt keeps the fragment out of the address bar until hydration ends.
onNuxtReady(fromHash);
useEventListener("hashchange", fromHash);

function drop(event: DragEvent) {
  over.value = false;
  void fromFile(event.dataTransfer?.files[0]);
}

/** Back to the drop zone, with the session gone from the address bar. */
function restart() {
  history.replaceState(history.state, "", location.pathname);
  report.value = errors.value = undefined;
}

const prompt = mcpSessionPrompt();
</script>

<template>
  <Mcp
    v-if="report"
    :url="name"
    :result="report"
    session
    :session-link="sessionLink"
    @restart="restart"
  />
  <div v-else class="land">
    <SiteTop />
    <main>
      <div class="w mc">
        <h1>Open a recorded MCP session</h1>
        <p class="mc-lede">
          See what each of a server's answers costs in tokens, from a session your agent recorded.
        </p>
        <p v-if="reading" class="mc-status">
          <span class="mc-sp" aria-hidden="true" />Reading the session in this tab…
        </p>
        <template v-else>
          <div v-if="errors" class="mc-state err" role="alert">
            <h2 class="px">That isn't a session is-mcp-ok can read</h2>
            <ul class="mc-errors">
              <li v-for="(error, i) in errors" :key="i">{{ error }}</li>
            </ul>
          </div>
          <label
            class="mc-drop"
            :data-over="over || undefined"
            @dragover.prevent="over = true"
            @dragleave="over = false"
            @drop.prevent="drop"
          >
            <strong>Drop <code>mcp-session.json</code> here</strong>
            <span class="mc-small">or pick the file</span>
            <input
              type="file"
              accept="application/json,.json"
              @change="fromFile(($event.target as HTMLInputElement).files?.[0])"
            />
          </label>
          <p class="mc-priv">
            A session holds a server's real answers. This tab reads it and builds the report;
            nothing goes to ismcpok.dev.
          </p>
          <div class="mc-agent">
            <p class="mc-small">
              No session yet? Your coding agent records one with its own client, calling only
              read-only tools, and comes back with a link to this page.
            </p>
            <div>
              <button
                type="button"
                data-slot="button"
                :data-done="copied.key === prompt || undefined"
                @click="copy(prompt, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === prompt" />Copy prompt for your agent
              </button>
            </div>
          </div>
        </template>
      </div>
    </main>
  </div>
</template>
