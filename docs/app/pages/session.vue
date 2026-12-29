<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import CopyIcon from "~/components/CopyIcon.vue";
import Mcp from "~/components/Mcp.vue";
import McpStatusIcon from "~/components/McpStatusIcon.vue";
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
const picker = ref<HTMLInputElement>();
const more = ref<HTMLElement>();

function show(outcome: McpSessionOutcome, link?: string) {
  reading.value = false;
  sessionLink.value = link;
  if (outcome.state === "invalid") {
    errors.value = outcome.errors;
    if (!link) {
      void nextTick(() => {
        if (document.activeElement === document.body) (more.value ?? picker.value)?.focus();
      });
    }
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
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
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
  sessionLink.value = undefined;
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
      <div class="w mc mc-session">
        <h1>Open a recorded MCP session</h1>
        <p class="mc-lede">
          See how many tokens each tool answer uses. Your browser reads the session without
          uploading it.
        </p>
        <p v-if="reading" class="mc-status" role="status">
          <span class="mc-sp" aria-hidden="true" />Reading the session in this tab…
        </p>
        <template v-else>
          <div class="mc-session-file">
            <div v-if="errors" id="session-error" role="alert">
              <strong>
                <McpStatusIcon status="error" />
                {{ sessionLink ? "Can't open this session link" : "Can't open this session file" }}
              </strong>
              <p v-if="sessionLink">Get a new link or choose your session file.</p>
              <p class="mono">{{ errors[0] }}</p>
              <details v-if="errors.length > 1">
                <summary ref="more">More errors</summary>
                <ul class="mc-errors">
                  <li v-for="(error, i) in errors.slice(1)" :key="i">{{ error }}</li>
                </ul>
              </details>
            </div>
            <label
              class="mc-drop"
              :data-over="over || undefined"
              @dragover.prevent="over = true"
              @dragleave="over = false"
              @drop.prevent="drop"
            >
              <span data-slot="button" data-variant="solid">Choose session file</span>
              <span class="mc-small">or drop <code>mcp-session.json</code> here</span>
              <input
                ref="picker"
                type="file"
                accept="application/json,.json"
                :aria-invalid="(errors && !sessionLink) || undefined"
                :aria-describedby="errors ? 'session-error' : undefined"
                @change="fromFile(($event.target as HTMLInputElement).files?.[0])"
              />
            </label>
          </div>
          <div class="mc-agent">
            <p class="mc-small">
              No session yet? Paste this prompt into your coding agent to record answers from
              read-only tools.
            </p>
            <div>
              <button
                type="button"
                data-slot="button"
                :data-done="copied.key === prompt || undefined"
                @click="copy(prompt, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === prompt" />Copy recording prompt
              </button>
            </div>
          </div>
        </template>
      </div>
    </main>
  </div>
</template>
