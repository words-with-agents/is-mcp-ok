<script setup lang="ts">
import { useEventListener, useTimeoutFn } from "@vueuse/core";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from "vue";
import McpClient from "./McpClient.vue";
import { localCommand } from "../../shared/localCommand";
import Cmd from "./Cmd.vue";
import CopyIcon from "./CopyIcon.vue";
import McpClientMark from "./McpClientMark.vue";
import McpConnections from "./McpConnections.vue";
import McpHome from "./McpHome.vue";
import { earlyScript, exampleNames, TRY } from "../lib/early";
import McpSamples from "./McpSamples.vue";
import McpStep from "./McpStep.vue";
import SiteTop from "./SiteTop.vue";
import {
  type McpCheck,
  type McpCheckError,
  type McpRefusedCall,
  type McpSampleCall,
  type McpSamplePreview,
  type McpSignIn,
  HOME_CLIENTS,
  anchorOf,
  hostOf,
  mcpAuthPrompt,
  mcpFailure,
  mcpFixPrompt,
  mcpHash,
  mcpProblems,
  mcpSessionFixPrompt,
  mcpUrl,
  plural,
  shortUrl,
} from "../lib/mcp";
import { copied, copy } from "../lib/ui";

/**
  Checks an MCP server against every client. The host runs the check: it gets `check` with the URL, then passes the
  `url` it checked with `pending`, then `result` or `error`. The report or sign-in shows that URL and emits `restart`
  for the host to clear the check and show a blank form. A failed check brings the form back so the URL can be corrected.
  When a server that wants a token offers an OAuth sign-in
  (`error.oauth`), the host says through `signIn` whether the page can do it, and gets `signIn` when the visitor
  presses the button. A URL fragment such as `#MCP0001-get-blog-post` (`mcpAnchor()`) scrolls to that diagnostic once
  the result is on screen, selecting its tab and fix.

  The blank form emits `approach` when the visitor focuses it, types in it or points at an example, before
  there is a URL to check.

  The report opens the optional sample picker (`McpStep.vue`). The host reads the tools from this tab and calls
  only the selected tools. If that connection fails the report offers a prompt for the visitor's agent.

  With `session`, the report comes from a recorded session the host read in this tab: `url` is the server's name, the
  form never shows, and anchors scroll without touching the fragment, which holds the session.
*/
const props = defineProps<{
  url?: string;
  pending?: boolean;
  finishingSignIn?: boolean;
  result?: McpCheck;
  error?: McpCheckError;
  signIn?: McpSignIn;
  refused?: McpRefusedCall[];
  canSample?: boolean;
  sampling?: boolean;
  step?: "reading" | "open";
  samplePreview?: McpSamplePreview[];
  sessionLink?: string;
  previewRefused?: McpRefusedCall[];
  sampleFailed?: { reason: string; status?: number };
  session?: boolean;
}>();
const emit = defineEmits<{
  approach: [];
  check: [url: string];
  restart: [];
  signIn: [];
  sample: [calls: McpSampleCall[]];
  skipStep: [];
  reopenStep: [];
}>();

const activeClient = ref(-1);
const home = computed(() => !props.url && !props.pending && !props.result);

const draft = ref(props.url ?? "");
watch(
  () => props.url,
  (url) => (draft.value = url ?? ""),
);
function check(value = draft.value) {
  const url = mcpUrl(value);
  if (!url) return;
  draft.value = url;
  emit("check", url);
}

const r = computed(() => (props.pending ? undefined : props.result));
const Markdown = defineAsyncComponent(
  async () => (await import("@vite-hub/ui/markdown")).MarkdownRenderer,
);
const components = { img: () => null };
const live = shallowRef<ReturnType<typeof import("../lib/inspector").openCatalog>>();
const opening = ref(false);
const unavailable = ref(false);
const status = computed(() => live.value?.client.connections[0]?.status);
const connected = computed(() => status.value === "connected");
// Back to report only hides the catalog: its session, lists and inputs stay, so opening it again asks the server nothing.
const browsing = ref(false);
const showCatalog = computed(() => browsing.value && connected.value);
let reopened = false;
// Servers drop idle sessions, and some answer as if the request itself were wrong.
const { start: expire, stop: keep } = useTimeoutFn(closeCatalog, 5 * 60_000, { immediate: false });
let attempt = 0;
function closeCatalog() {
  attempt++;
  keep();
  browsing.value = false;
  reopened = false;
  live.value?.dispose();
  live.value = undefined;
  opening.value = false;
  unavailable.value = false;
}
watch([r, () => props.url], closeCatalog);
onBeforeUnmount(closeCatalog);
// A closing tab would otherwise leave the hidden session open on the server.
useEventListener("pagehide", () => {
  if (!browsing.value) closeCatalog();
});
function toggleCatalog() {
  if (showCatalog.value) {
    browsing.value = false;
    expire();
  } else if (connected.value && !live.value?.failed) {
    keep();
    reopened = true;
    browsing.value = true;
  } else void browse();
}
// The session can end while the catalog is hidden, which only its next request finds out.
watch(status, (now) => {
  if (now === "failed" && reopened && browsing.value) void browse();
});
async function browse() {
  closeCatalog();
  const id = attempt;
  opening.value = true;
  browsing.value = true;
  try {
    const { openCatalog } = await import("../lib/inspector");
    if (id !== attempt || !props.url) return;
    const session = openCatalog(props.url);
    live.value = session;
    await session.initialize();
  } catch {
    if (id !== attempt) return;
    closeCatalog();
    unavailable.value = true;
  } finally {
    if (id === attempt) opening.value = false;
  }
}
const problems = computed(() => (r.value ? mcpProblems(r.value) : []));
const real = computed(() => problems.value.filter((p) => p.severity !== "info"));
const sampled = computed(() => r.value?.answers.map((a) => a.tool) ?? []);
const prompt = computed(() => {
  if (!r.value) return "";
  if (props.session) return mcpSessionFixPrompt(real.value);
  return props.url ? mcpFixPrompt(r.value, props.url) : "";
});
const report = computed(() => !!r.value && !props.step);
const canPick = computed(
  () =>
    !props.session &&
    props.canSample &&
    !props.sampling &&
    (props.samplePreview ? !!props.samplePreview.length : !props.sampleFailed),
);
const showCalls = computed(
  () =>
    !props.session &&
    !!(
      props.sampling ||
      props.sampleFailed ||
      props.samplePreview?.length === 0 ||
      props.refused?.length ||
      (props.canSample && r.value?.answers.length)
    ),
);
const showCi = ref(false);
watch(r, () => {
  showCi.value = false;
});
const anchor = ref("");
function readAnchor() {
  anchor.value = props.session ? "" : anchorOf(location.hash);
}
onMounted(readAnchor);
useEventListener("hashchange", readAnchor);
function navigate(id: string) {
  if (!props.session) history.replaceState(history.state, "", mcpHash(id));
}
function link(id: string) {
  navigate(id);
  copy(props.sessionLink ?? location.href, "Link copied", `link:${id}`);
}

const failed = computed(() => (props.pending ? undefined : props.error));
const failure = computed(() => (failed.value ? mcpFailure(failed.value) : undefined));
const host = computed(() => (props.url ? hostOf(props.url) : ""));
const serverName = computed(() => {
  if (r.value?.server?.name) return r.value.server.name;
  if (props.session || !props.url) return props.url;
  return exampleNames[props.url] ?? host.value;
});
// The sign-in states, once the host says where signing in stands; without OAuth or `signIn`, the token command.
const oauth = computed(() => (failed.value?.oauth ? props.signIn : undefined));
const signingIn = computed(() => oauth.value === "signing-in");
const fold = useTemplateRef("fold");
// The other sign-in states show the command outside the fold. A visitor who was in the fold keeps their place.
watch(oauth, async () => {
  if (!fold.value?.contains(document.activeElement)) return;
  const state = fold.value.parentElement?.parentElement;
  await nextTick();
  if (!fold.value) state?.querySelector<HTMLElement>(".mc-state .cmd button")?.focus();
});
const answered = computed(() =>
  failed.value?.status
    ? `${host.value} answered HTTP ${failed.value.status}.`
    : `${host.value} won't answer without a token.`,
);
const ask = computed(() =>
  mcpAuthPrompt(failed.value?.command ?? "", host.value, oauth.value === "blocked"),
);
</script>

<template>
  <div class="land" :class="{ 'mc-report': pending || !!r }">
    <SiteTop>
      <button v-if="url" type="button" class="nav-link mc-reset" @click="emit('restart')">
        {{ session ? "New session" : "New check" }}
      </button>
    </SiteTop>
    <!-- The script of the static page fills and shows this for a report link (lib/early.ts). Its empty elements keep
         that text through hydration, and the app replaces it with its own checking state. `hidden` also keeps it out
         of /index.md. -->
    <!-- doctor-disable-next-line vue/ssr/data-allow-mismatch-surgical -- the script of the static page removes `hidden` before the app hydrates it -->
    <div v-if="home" class="mc-early" hidden data-allow-mismatch="attribute">
      <div class="w mc">
        <div class="mc-verdict">
          <div class="mc-id">
            <h1></h1>
            <p class="mc-endpoint mono"></p>
          </div>
        </div>
        <div class="mc-loading">
          <p class="mc-status"><span class="mc-sp" aria-hidden="true" />Reading the tools list…</p>
          <p class="mc-priv">ismcpok.dev reads the list once and logs no URL, host or tool name.</p>
        </div>
      </div>
      <!-- Runs as the static page is parsed, before the form after it can be painted. As HTML, since a template
           keeps no script; the app setting it again runs nothing. -->
      <!-- doctor-disable-next-line vue/security/restrict-v-html -- earlyScript is the source of this site's own functions; the link reaches the page only as textContent -->
      <div v-html="earlyScript" />
    </div>
    <main :class="{ 'mc-home': home }">
      <div class="w mc" :class="{ 'mc-res': report }" aria-live="polite">
        <div v-if="!home" class="mc-verdict">
          <div v-if="serverName" class="mc-id">
            <h1>
              {{ serverName }}
              <span v-if="r?.server?.version" class="mono">{{ r.server.version }}</span>
            </h1>
            <p v-if="r" class="mc-meta">{{ plural(r.toolCount, "tool") }}</p>
            <p v-if="url && !session" class="mc-endpoint mono">{{ shortUrl(url) }}</p>
          </div>
          <template v-if="report && r">
            <div class="mc-actions">
              <button
                v-if="!session && !r.signedIn && url?.startsWith('https://')"
                data-slot="button"
                data-variant="ghost"
                type="button"
                :disabled="opening"
                @click="toggleCatalog"
              >
                {{ opening ? "Connecting…" : showCatalog ? "Back to report" : "Open live catalog" }}
              </button>
              <button
                v-if="r.ci"
                type="button"
                data-slot="button"
                data-variant="ghost"
                aria-controls="mc-ci"
                :aria-expanded="showCi"
                @click="showCi = !showCi"
              >
                Run in CI
              </button>
              <button
                v-if="real.length && prompt"
                type="button"
                data-slot="button"
                class="mc-copy"
                :data-done="copied.key === prompt || undefined"
                @click="copy(prompt, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === prompt" />Copy fix prompt
              </button>
            </div>
            <div v-if="r.ci" v-show="showCi" id="mc-ci" class="mc-wide mc-ci">
              <p v-if="r.copilotStudioStandardBreaks">Default check</p>
              <Cmd :fix="{ type: 'cmd', text: r.ci }" />
              <p v-if="r.copilotStudioStandardBreaks">
                To fail CI on breaks in Copilot Studio’s standard harness, add
                <code>--copilot-studio-standard</code> when using an is-mcp-ok version that supports
                it. Check with <code>npx is-mcp-ok@latest --help</code>.
              </p>
              <p>
                Run it as a step in your own workflow.
                <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
                <a href="/docs/guide/ci">How to set it up</a>
              </p>
            </div>
            <p v-if="r.copilotStudioStandardBreaks" class="mc-small mc-wide">
              Copilot Studio’s standard harness can break.
            </p>
            <p v-if="r.signedIn === 'hosted'" class="mc-small mc-wide">
              ismcpok.dev read the tools list once and discarded the token. To try sample calls, use
              the CLI.
            </p>
            <p v-else-if="r.signedIn" class="mc-small mc-wide">
              Read in this tab with your sign-in. Nothing was sent to ismcpok.dev.
            </p>
          </template>
        </div>
        <template v-else>
          <McpConnections :active="activeClient" />
          <h1>MCP inspector and doctor</h1>
          <p class="mc-lede">
            Browse all tools on your server. Run selected read-only tools in your browser. Diagnose
            compatibility across nine clients.
          </p>
        </template>
        <form
          v-if="home || (failed && (!oauth || oauth === 'blocked'))"
          class="mc-check"
          @focusin="home && emit('approach')"
          @input="home && emit('approach')"
          @submit.prevent="check()"
        >
          <label for="mcp-url" class="sr">MCP server URL</label>
          <input
            id="mcp-url"
            v-model="draft"
            class="inp"
            required
            inputmode="url"
            placeholder="MCP server URL"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
          />
          <button type="submit" data-slot="button" data-variant="solid">
            Check
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              aria-hidden="true"
            >
              <path d="M2 8h12m-5-5 5 5-5 5" />
            </svg>
          </button>
        </form>
        <div v-if="home" class="mc-under">
          <p class="mc-try">
            Try
            <button
              v-for="[name, example, icon] in TRY"
              :key="example"
              type="button"
              data-slot="button"
              data-variant="soft"
              :title="example"
              @pointerenter="emit('approach')"
              @click="check(example)"
            >
              <img :src="icon" alt="" width="16" height="16" />{{ name }}
            </button>
          </p>
          <ul data-slot="vh-avatar-group" aria-label="9 clients checked">
            <li
              v-for="([id, label], index) in HOME_CLIENTS"
              :key="id"
              data-slot="avatar"
              :title="label"
              :aria-label="label"
              tabindex="0"
              @pointerenter="activeClient = index"
              @pointerleave="activeClient = -1"
              @focus="activeClient = index"
              @blur="activeClient = -1"
            >
              <McpClientMark :id="id" :label="label" />
            </li>
          </ul>
          <span>Free, no sign-up.</span>
        </div>

        <template v-if="!home">
          <div v-if="pending" class="mc-loading">
            <p class="mc-status">
              <span class="mc-sp" aria-hidden="true" />
              {{ url ? "Reading the tools list…" : "Finishing sign-in…" }}
            </p>
            <p v-if="finishingSignIn" class="mc-priv">
              This tab reads the tools list and builds the report.
            </p>
            <p v-else-if="url" class="mc-priv">
              ismcpok.dev reads the list once and logs no URL, host or tool name.
            </p>
          </div>

          <template v-else-if="r">
            <McpStep
              v-if="step"
              :url="url ?? ''"
              :reading="step === 'reading'"
              :preview="samplePreview"
              :refused="previewRefused"
              :signed-in="r.signedIn === 'browser'"
              @call="emit('sample', $event)"
              @skip="emit('skipStep')"
            />

            <p v-if="unavailable || (live && browsing && !opening && !connected)" role="alert">
              Couldn’t open the catalog from this browser. You can still inspect the report or try
              again.
            </p>
            <KeepAlive v-if="live">
              <McpClient v-if="showCatalog" class="mc-public" :client="live.client">
                <!-- When this renders nothing, the client's own viewer shows the answer. -->
                <template #result="{ outcome, text, request }">
                  <Markdown
                    v-if="request.method === 'prompts/get' && !outcome.error && text"
                    :value="text"
                    :components
                    data-slot="markdown"
                  />
                </template>
              </McpClient>
            </KeepAlive>
            <KeepAlive>
              <McpClient
                v-if="!step && !showCatalog"
                :report="r"
                :server="session ? url : host"
                :anchor="anchor"
                :shareable="!session || !!sessionLink"
                :show-calls="showCalls"
                :sampling="sampling"
                @link="link"
                @navigate="navigate"
              >
                <template #actions>
                  <button
                    v-if="canPick"
                    type="button"
                    class="mc-try-tools"
                    @click="emit('reopenStep')"
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      stroke-linejoin="round"
                      stroke-width="1.25"
                      aria-hidden="true"
                    >
                      <path d="M3 1.5 10 6 3 10.5Z" />
                    </svg>
                    Try tools
                  </button>
                </template>
                <template #samples>
                  <McpSamples
                    v-if="showCalls"
                    :class="{ 'mc-pending': sampling || sampleFailed || !r.budget.tools.length }"
                    :url="url ?? ''"
                    :sampled="sampled"
                    :refused="refused"
                    :sampling="sampling"
                    :failed="sampleFailed"
                    :no-read-only="samplePreview?.length === 0"
                  />
                </template>
              </McpClient>
            </KeepAlive>
            <p v-if="session && !step" class="mc-privacy mc-small">
              Checked in this tab.
              {{
                sessionLink
                  ? "This link includes recorded answers. Share it only with people allowed to see them."
                  : "The file stays on this device."
              }}
            </p>
          </template>

          <div
            v-else-if="failed?.code === 'auth-required' && failed.command && oauth"
            class="mc-state mc-signin"
            :data-checking="oauth === 'checking' || undefined"
          >
            <h2>
              {{
                oauth === "blocked" ? "Sign in from your terminal" : "Sign in to check this server"
              }}
            </h2>
            <p v-if="oauth === 'checking'" class="mc-status">
              <span class="mc-sp" aria-hidden="true" />Checking sign-in options…
            </p>
            <template v-if="oauth === 'blocked'">
              <p>{{ failed.message || "We couldn't complete sign-in from this page." }}</p>
              <p>Run this in your terminal, then follow the sign-in link in your browser.</p>
              <Cmd :fix="{ type: 'cmd', text: failed.command }" />
              <div>
                <button
                  type="button"
                  data-slot="button"
                  :data-done="copied.key === ask || undefined"
                  @click="copy(ask, 'Prompt copied, paste it into your agent')"
                >
                  <CopyIcon :done="copied.key === ask" />Copy prompt for your agent
                </button>
              </div>
              <details v-if="failed.tokenCommand" class="mc-fold">
                <summary>Use an existing token</summary>
                <p class="mc-small">Set <code>TOKEN</code> in your terminal first.</p>
                <Cmd :fix="{ type: 'cmd', text: failed.tokenCommand }" />
              </details>
            </template>
            <!-- Also laid out, unseen, during the check: its height keeps the fold below in place. -->
            <template v-else>
              <p v-if="failed.hosted">
                ismcpok.dev will use your token to read the tools list once, then discard it.
              </p>
              <p v-else>This tab will read the tools list using your account.</p>
              <p v-if="failed.message" class="mc-small">{{ failed.message }}</p>
              <div>
                <button
                  type="button"
                  data-slot="button"
                  data-variant="solid"
                  :disabled="oauth !== 'ready'"
                  :aria-busy="signingIn"
                  :data-disabled="signingIn || undefined"
                  @click="emit('signIn')"
                >
                  <span :aria-hidden="signingIn">Sign in to {{ host }}</span>
                  <span v-if="signingIn">Signing in…</span>
                </button>
              </div>
              <p v-if="failed.hosted" class="mc-priv">No tools will run.</p>
              <p v-else class="mc-priv">ismcpok.dev never sees the token or the report.</p>
            </template>
            <!-- One element from the check to the answer, so an opened fold stays open and focused. -->
            <details v-if="oauth !== 'blocked'" ref="fold" class="mc-fold">
              <summary>
                {{ failed.hosted ? "Keep the token on your machine" : "Or run it on your machine" }}
              </summary>
              <Cmd :fix="{ type: 'cmd', text: failed.command }" />
            </details>
          </div>

          <div v-else-if="failed?.code === 'auth-required' && failed.command" class="mc-state">
            <h2>This server needs a token</h2>
            <p v-if="failed.message">{{ failed.message }}</p>
            <p>
              {{ answered }} ismcpok.dev never asks for your token, so run the same check on your
              machine:
            </p>
            <Cmd :fix="{ type: 'cmd', text: failed.command }" />
            <p class="mc-small">
              Set <code>TOKEN</code> to an API key for this server first. You get the same report in
              your terminal.
            </p>
            <div>
              <button
                type="button"
                data-slot="button"
                :data-done="copied.key === ask || undefined"
                @click="copy(ask, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === ask" />Copy prompt for your agent
              </button>
            </div>
          </div>

          <div v-else-if="failure" class="mc-state err">
            <h2>{{ failure.title }}</h2>
            <p>{{ failure.text }}</p>
            <p v-if="failure.said" class="mc-said mono">The server said: {{ failure.said }}</p>
            <Cmd v-if="failure.local && url" :fix="{ type: 'cmd', text: localCommand(url) }" />
          </div>
        </template>
      </div>
      <McpHome v-if="home" />
    </main>
    <footer v-if="home" class="w hm-foot">
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a href="/docs">Docs</a>
      <a href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <span>MIT</span>
      <span class="grow" />
      <a href="https://github.com/words-with-agents">By Words With Agents</a>
    </footer>
  </div>
</template>
