<script setup lang="ts">
import { useEventListener, usePreferredReducedMotion } from "@vueuse/core";
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { localCommand } from "../../shared/localCommand";
import Cmd from "./Cmd.vue";
import CopyIcon from "./CopyIcon.vue";
import McpAdvice from "./McpAdvice.vue";
import McpAnswers from "./McpAnswers.vue";
import McpBudget from "./McpBudget.vue";
import McpClientMark from "./McpClientMark.vue";
import McpGrid from "./McpGrid.vue";
import McpHome from "./McpHome.vue";
import McpProblem from "./McpProblem.vue";
import McpSamples from "./McpSamples.vue";
import McpServerMark from "./McpServerMark.vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import McpStep from "./McpStep.vue";
import SiteTop from "./SiteTop.vue";
import {
  type McpCheck,
  type McpCheckError,
  type McpProblem as McpProblemGroup,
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
  mcpGrid,
  mcpHash,
  mcpProblems,
  mcpTarget,
  mcpUrl,
  mcpVerdict,
  plural,
  problemClients,
  problemLabel,
  problemTools,
  shortUrl,
} from "../lib/mcp";
import { fmt } from "../lib/format";
import { copied, copy } from "../lib/ui";

/**
  Checks an MCP server against every client. The host runs the check: it gets `check` with the URL, then passes the
  `url` it checked with `pending`, then `result` or `error`. The report or sign-in shows that URL and emits `restart`
  for the host to clear the check and show a blank form. A failed check brings the form back so the URL can be corrected.
  When a server that wants a token offers an OAuth sign-in
  (`error.oauth`), the host says through `signIn` whether the page can do it, and gets `signIn` when the visitor
  presses the button. A URL fragment such as `#MCP0001-get-blog-post` (`mcpAnchor()`) scrolls to that diagnostic once
  the result is on screen, selecting its tab and fix.

  Between the tools list and the report sits a `step` (`McpStep.vue`): while the host reads the tools from this tab and
  while the visitor picks calls from `samplePreview`, it shows instead of the report. The view emits `sample` with the
  calls to make, `skipStep` to see the report without them and `reopenStep` to pick again; the host passes `sampling`
  while it calls, then `sampleFailed` when it couldn't read or call at all, which offers the agent's prompt instead.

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
  check: [url: string];
  restart: [];
  signIn: [];
  sample: [calls: McpSampleCall[]];
  skipStep: [];
  reopenStep: [];
}>();

const TRY = [
  ["DeepWiki", "https://mcp.deepwiki.com/mcp"],
  ["Nuxt", "https://nuxt.com/mcp"],
  ["Linear", "https://mcp.linear.app/mcp"],
] as const;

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
const labels = computed(() =>
  Object.fromEntries(r.value?.clients.map((c) => [c.id, c.label]) ?? []),
);
const grid = computed(() => (r.value ? mcpGrid(r.value) : undefined));
const problems = computed(() => (r.value ? mcpProblems(r.value) : []));
const real = computed(() => problems.value.filter((p) => p.severity !== "info"));
const notes = computed(() => problems.value.filter((p) => p.severity === "info"));
const verdict = computed(() => (r.value ? mcpVerdict(r.value, problems.value) : undefined));
const sampled = computed(() => r.value?.answers.map((a) => a.tool) ?? []);
const prompt = computed(() =>
  r.value && props.url
    ? mcpFixPrompt(r.value, props.session ? "mcp-session.json" : props.url, problems.value)
    : "",
);
const report = computed(() => !!r.value && !props.step);
const samples = computed(
  () =>
    !props.session && (props.canSample || props.refused || props.sampling || props.sampleFailed),
);
const showCalls = computed(
  () =>
    !!samples.value &&
    !!(props.sampling || props.sampleFailed || props.refused?.length || r.value?.answers.length),
);
const tab = ref<"fixes" | "clients" | "cost">(showCalls.value ? "cost" : "fixes");
const code = ref("");
const current = computed(() => real.value.find((p) => p.code === code.value) ?? real.value[0]);
const groups = computed(() =>
  (["error", "warn"] as const)
    .map((severity) => ({
      label: severity === "error" ? "Blocking" : "Warnings",
      issues: real.value.filter((p) => p.severity === severity),
    }))
    .filter((g) => g.issues.length),
);
function scope(p: McpProblemGroup) {
  const clients = problemClients(p);
  const [first] = clients;
  const who =
    first && clients.length === 1
      ? first === "claude-directory"
        ? "Directory review"
        : labels.value[first]
      : plural(clients.length, "client");
  const count = problemTools(p);
  return [count ? plural(count, "tool") : "Server", clients.length && who]
    .filter(Boolean)
    .join(" · ");
}

const measurement = computed(() => {
  const result = r.value;
  if (!result) return;
  if (props.sampling) return "Calling tools…";
  if (props.sampleFailed) return "Sample calls failed";
  if (result.answers.length) {
    const tokens = result.answers.reduce((n, a) => n + a.tokens, 0);
    return `${plural(result.answers.length, "answer")} · ~${fmt(tokens)} tokens`;
  }
  if (props.refused?.length) return `${props.refused.length} not called`;
});

// The problem the URL fragment points at: marked, unfolded and scrolled to whenever a result lands or the fragment changes.
// Shallow, so `target.problem` stays the very object `problems` holds and the cards can compare against it.
const target = shallowRef<ReturnType<typeof mcpTarget>>();
// A card's id is its code, on the first card of each code: notes on a code can follow its problems.
const cardIds = computed(() => {
  const ids = new Map<McpProblemGroup, string>();
  for (const p of problems.value) if (![...ids.values()].includes(p.code)) ids.set(p, p.code);
  return ids;
});
const motion = usePreferredReducedMotion();
const reportMain = useTemplateRef<HTMLElement>("reportMain");
async function aim(focus = false, anchor = props.session ? "" : anchorOf(location.hash)) {
  target.value = r.value ? mcpTarget(problems.value, anchor) : undefined;
  if (!target.value) return;
  const problem = target.value.problem;
  tab.value = problem.severity === "info" ? "clients" : "fixes";
  if (tab.value === "fixes") code.value = problem.code;
  await nextTick();
  const el =
    reportMain.value?.querySelector<HTMLElement>(".mc-prob[data-on] li[data-on]") ??
    reportMain.value?.querySelector<HTMLElement>(".mc-prob[data-on]");
  if (focus) el?.focus({ preventScroll: true });
  el?.scrollIntoView({
    block: "center",
    behavior: motion.value === "reduce" ? "auto" : "smooth",
  });
}
watch(
  [r, () => props.step, showCalls],
  () => {
    code.value = "";
    tab.value = showCalls.value ? "cost" : "fixes";
    if (!props.step) void aim();
  },
  { flush: "post" },
);
useEventListener("hashchange", () => aim());
onMounted(() => {
  if (r.value) void aim();
});
/** Puts an anchor in the address bar and copies the whole link, the server's URL with it. */
function link(anchor: string) {
  if (props.session && !props.sessionLink) return;
  // A session's fragment is the session itself, so its link goes out whole, without the anchor.
  if (!props.session) history.replaceState(history.state, "", mcpHash(anchor));
  target.value = mcpTarget(problems.value, anchor);
  copy(props.sessionLink ?? location.href, "Link copied", `link:${anchor}`);
}
/** Shows the problem an anchor names, as a shared link would, without copying anything. */
function go(anchor: string) {
  if (props.session) {
    return void aim(true, anchor);
  }
  history.replaceState(history.state, "", mcpHash(anchor));
  void aim(true);
}

const failed = computed(() => (props.pending ? undefined : props.error));
const failure = computed(() => (failed.value ? mcpFailure(failed.value) : undefined));
const host = computed(() => (props.url ? hostOf(props.url) : ""));
// The sign-in states, once the host says where signing in stands; without OAuth or `signIn`, the token command.
const oauth = computed(() => (failed.value?.oauth ? props.signIn : undefined));
const signingIn = computed(() => oauth.value === "signing-in");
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
  <div class="land" :class="{ 'mc-report': report }">
    <SiteTop />
    <main>
      <div class="w mc" aria-live="polite">
        <div v-if="url && !report" class="mc-bar">
          <McpServerMark :host="host" />
          <h1 class="mc-host mono">{{ shortUrl(url) }}</h1>
          <button type="button" data-slot="button" data-variant="ghost" @click="emit('restart')">
            <span aria-hidden="true">←</span><span class="mc-again">Check another server</span>
          </button>
        </div>
        <div v-else-if="pending" class="mc-bar" aria-hidden="true" />
        <template v-else-if="home">
          <h1>Check your MCP server</h1>
          <p class="mc-lede">See which tools Claude, ChatGPT and 7 other clients can use.</p>
        </template>
        <form
          v-if="home || (failed && (!oauth || oauth === 'blocked'))"
          class="mc-check"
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
              v-for="[name, example] in TRY"
              :key="example"
              type="button"
              data-slot="button"
              data-variant="soft"
              :title="example"
              @click="check(example)"
            >
              {{ name }}
            </button>
          </p>
          <ul data-slot="vh-avatar-group" aria-label="9 clients checked">
            <li v-for="[id, label] in HOME_CLIENTS" :key="id" data-slot="avatar" :title="label">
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

          <McpStep
            v-else-if="r && step"
            :url="url ?? ''"
            :reading="step === 'reading'"
            :preview="samplePreview"
            :refused="previewRefused"
            :signed-in="r.signedIn === 'browser'"
            @call="emit('sample', $event)"
            @skip="emit('skipStep')"
          />

          <div v-else-if="r && verdict" class="mc-res">
            <div class="mc-verdict">
              <div class="mc-id">
                <h1>
                  {{ r.server?.name || (session ? url : host) }}
                  <span v-if="r.server?.version" class="mono">{{ r.server.version }}</span>
                </h1>
                <p class="mc-meta">
                  {{ plural(r.toolCount, "tool") }} · {{ plural(r.answers.length, "call") }} ·
                  {{ plural(r.clients.length, "client") }}
                </p>
                <p v-if="url && !session" class="mc-endpoint mono">{{ shortUrl(url) }}</p>
              </div>
              <button
                v-if="real.length && prompt"
                type="button"
                data-slot="button"
                data-variant="solid"
                :data-done="copied.key === prompt || undefined"
                @click="copy(prompt, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === prompt" />Copy fix prompt
              </button>
              <p v-if="r.copilotStudioStandardBreaks" class="mc-small mc-wide">
                Copilot Studio’s standard harness can break.
              </p>
              <p v-if="r.signedIn === 'hosted'" class="mc-small mc-wide">
                ismcpok.dev read the tools list once and discarded the token. To try sample calls,
                use the CLI.
              </p>
              <p v-else-if="r.signedIn" class="mc-small mc-wide">
                Read in this tab with your sign-in. Nothing was sent to ismcpok.dev.
              </p>
            </div>
            <div ref="reportMain" class="mc-main">
              <nav class="mc-tabs" aria-label="Report">
                <button type="button" :aria-pressed="tab === 'fixes'" @click="tab = 'fixes'">
                  Fixes <span>{{ real.length }}</span>
                </button>
                <button type="button" :aria-pressed="tab === 'clients'" @click="tab = 'clients'">
                  Clients
                </button>
                <button
                  v-if="r.advice.length || r.budget.tools.length || r.answers.length || samples"
                  type="button"
                  :aria-pressed="tab === 'cost'"
                  @click="tab = 'cost'"
                >
                  Token cost
                </button>
              </nav>
              <section v-show="tab === 'fixes'" aria-label="Fixes">
                <div v-if="current" class="mc-split" :class="{ 'mc-single': real.length === 1 }">
                  <template v-if="real.length > 1">
                    <span class="mc-select">
                      <select
                        class="mc-picker"
                        :value="current.code"
                        aria-label="Choose a problem"
                        @change="code = ($event.target as HTMLSelectElement).value"
                      >
                        <optgroup v-for="group in groups" :key="group.label" :label="group.label">
                          <option v-for="p in group.issues" :key="p.code" :value="p.code">
                            {{ problemLabel(p) }}
                          </option>
                        </optgroup>
                      </select>
                    </span>
                    <aside aria-label="Problems">
                      <div v-for="group in groups" :key="group.label">
                        <h2>{{ group.label }} <span>{{ group.issues.length }}</span></h2>
                        <button
                          v-for="p in group.issues"
                          :key="p.code"
                          type="button"
                          :aria-pressed="current.code === p.code"
                          @click="code = p.code"
                        >
                          <McpStatusIcon :status="p.severity" />
                          <span>{{ problemLabel(p) }}<small>{{ scope(p) }}</small></span>
                        </button>
                      </div>
                    </aside>
                  </template>
                  <ol class="mc-probs">
                    <McpProblem
                      :id="current.code"
                      :key="current.code"
                      :problem="current"
                      :server="r.server?.name || (session ? url : host)"
                      :labels="labels"
                      :tools="r.toolCount"
                      :target="target?.problem === current ? target : undefined"
                      :no-copy="session && !sessionLink"
                      @link="link"
                    />
                  </ol>
                </div>
                <h2 v-else class="mc-summary">
                  <McpStatusIcon :status="verdict.status" />{{ verdict.detail }}
                </h2>
              </section>
              <section v-show="tab === 'clients'" class="mc-checks" aria-label="Client checks">
                <h2 class="mc-summary">
                  <McpStatusIcon :status="verdict.status" /><b v-if="verdict.title">{{
                    verdict.title
                  }}</b
                  >{{ verdict.detail }}
                </h2>
                <McpGrid v-if="grid" :grid="grid" @go="go" />
                <template v-if="notes.length">
                  <h3 class="mc-notes">Notes on client behavior</h3>
                  <ol class="mc-probs">
                    <McpProblem
                      v-for="p in notes"
                      :id="cardIds.get(p)"
                      :key="p.code"
                      :problem="p"
                      :labels="labels"
                      :tools="r.toolCount"
                      :target="target?.problem === p ? target : undefined"
                      :no-copy="session && !sessionLink"
                      @link="link"
                    />
                  </ol>
                </template>
              </section>
              <section v-show="tab === 'cost'" class="mc-measurements" aria-label="Token cost">
                <p v-if="measurement" class="mc-small">{{ measurement }}</p>
                <details
                  v-if="r.advice.length || r.budget.tools.length"
                  class="mc-disclosure"
                  :open="!r.answers.length && !showCalls"
                >
                  <summary>Tools list <span>~{{ fmt(r.budget.total) }} tokens</span></summary>
                  <section v-if="r.advice.length" class="mc-sec" aria-labelledby="mc-advice">
                    <h3 id="mc-advice" class="mc-sh">Advice on the tools list</h3>
                    <McpAdvice :advice="r.advice" />
                  </section>
                  <McpBudget v-if="r.budget.tools.length" :budget="r.budget" />
                </details>
                <McpAnswers v-if="r.answers.length" :answers="r.answers" :labels="labels" />
                <McpSamples
                  v-if="samples"
                  :url="url ?? ''"
                  :sampled="sampled"
                  :refused="refused"
                  :can-reopen="
                    canSample && (samplePreview ? !!samplePreview.length : !sampleFailed)
                  "
                  :sampling="sampling"
                  :failed="sampleFailed"
                  :no-read-only="!!samplePreview && !samplePreview.length"
                  @reopen="emit('reopenStep')"
                />
              </section>
              <p v-if="session" class="mc-privacy mc-small">
                Checked in this tab.
                {{
                  sessionLink
                    ? "This link includes recorded answers. Share it only with people allowed to see them."
                    : "The file stays on this device."
                }}
              </p>
              <details v-if="r.ci" class="mc-disclosure">
                <summary>Run in CI</summary>
                <p v-if="r.copilotStudioStandardBreaks">Default check</p>
                <Cmd :fix="{ type: 'cmd', text: r.ci }" />
                <p v-if="r.copilotStudioStandardBreaks">
                  To fail CI on breaks in Copilot Studio’s standard harness, add
                  <code>--copilot-studio-standard</code> when using an is-mcp-ok version that
                  supports it. Check with <code>npx is-mcp-ok@latest --help</code>.
                </p>
                <p>
                  Run it as a step in your own workflow.
                  <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
                  <a href="/docs/guide/ci">How to set it up</a>
                </p>
              </details>
              <button v-if="url" type="button" class="mc-reset" @click="emit('restart')">
                <span aria-hidden="true">←</span
                >{{ session ? "Open another session" : "Check another server" }}
              </button>
            </div>
          </div>

          <div
            v-else-if="failed?.code === 'auth-required' && failed.command && oauth"
            class="mc-state mc-signin"
          >
            <h2>
              {{
                oauth === "blocked" ? "Sign in from your terminal" : "Sign in to check this server"
              }}
            </h2>
            <p v-if="oauth === 'checking'" class="mc-status">
              <span class="mc-sp" aria-hidden="true" />Checking sign-in options…
            </p>
            <template v-else-if="oauth === 'blocked'">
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
                  :disabled="signingIn"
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
              <details class="mc-fold">
                <summary>
                  {{
                    failed.hosted ? "Keep the token on your machine" : "Or run it on your machine"
                  }}
                </summary>
                <Cmd :fix="{ type: 'cmd', text: failed.command }" />
              </details>
            </template>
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
