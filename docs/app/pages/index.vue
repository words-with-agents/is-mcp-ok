<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import Mcp from "~/components/Mcp.vue";
import { type McpCheck, mcpUrl, shortUrl } from "~/lib/mcp";
import { useMcpCheck } from "~/utils/mcpCheck";

/**
  `/?url=<server URL>` is the shareable link to a report: opening it checks that server again, live, and checking
  one from the input puts its URL in the query. A `#MCP0001-get-blog-post` fragment points at one diagnostic (the
  view handles it). The page is served with `referrer-policy: no-referrer` (nuxt.config.ts), so neither a server's
  URL nor a sign-in's code leaves in a Referer.

  A server that answers 401 with an OAuth challenge can be signed in to from this tab (`utils/mcpSignIn.ts`, loaded
  only then; the steps are in `utils/mcpCheck.ts`): the authorization server sends the browser back to
  `/?code=…&state=…`. The page swaps that for `?url=` before exchanging the code. A direct sign-in keeps the
  token here for sampling. When the visitor chooses a hosted sign-in, `/api/mcp/login` returns the report alone.

  For public lists and direct sign-ins, this tab offers the read-only tools with arguments to edit
  when the visitor chooses Try tools (`utils/mcpLocal.ts`). The Worker never calls a tool.
*/
const route = useRoute();
const requestUrl = useRequestURL();
const queried = () => {
  const q = route.query.url;
  return mcpUrl((Array.isArray(q) ? q[0] : q) ?? "");
};

const first = queried();
const {
  url,
  pending,
  finishingSignIn,
  result,
  error,
  signIn,
  refused,
  sampling,
  step,
  samplePreview,
  previewRefused,
  sampleFailed,
  canSample,
  scan,
  clear,
  sample,
  skipStep,
  reopenStep,
  startSignIn,
  returned,
  pageShown,
} = useMcpCheck(
  {
    scan: (next) => $fetch<McpCheck>("/api/mcp", { method: "POST", body: { url: next } }),
    load: () => import("~/utils/mcpSignIn"),
    local: () => import("~/utils/mcpLocal"),
    // The sign-in needs the Storage itself, read when a sign-in starts or returns so a blocked one throws there.
    // doctor-disable-next-line nuxt/hydration/no-browser-global-in-universal-code -- useMcpCheck calls env() only from the sign-in steps, which run in the browser
    // doctor-disable-next-line vueuse/prefer-use-storage -- the sign-in keeps its own state in the raw Storage, and a blocked one must throw where the sign-in starts
    env: () => ({ origin: requestUrl.origin, storage: window.sessionStorage }),
    replaceQuery: (query) => void navigateTo({ query }, { replace: true }),
    assign: (next) => void navigateTo(next, { external: true }),
  },
  first,
);

const description =
  "Paste an MCP server URL to list its tools and run selected read-only ones from your browser. Check every tool against rules from 9 clients, with fixes.";
const server = computed(() => (url.value ? shortUrl(url.value) : ""));
useSeoMeta({
  title: () =>
    server.value
      ? `${server.value} in every MCP client · is-mcp-ok`
      : "MCP inspector and doctor · is-mcp-ok",
  description,
  ogTitle: () =>
    server.value
      ? `Does ${server.value} work in every MCP client?`
      : "MCP inspector and doctor · is-mcp-ok",
  ogDescription: description,
});

useHead({ link: [{ rel: "alternate", type: "text/markdown", href: "/index.md" }] });

useEventListener("pageshow", pageShown);
// Hydrating the static HTML, `first` is empty and the watcher below starts a report link's check.
onMounted(() => {
  if (first) void scan(first);
});
// The HTML of `/` is built without a query, which the router restores only after hydration. An earlier
// `replaceQuery` would be overwritten by that restore.
onNuxtReady(() => {
  // Read here: the router holds the bare `/` while it hydrates.
  const params = new URLSearchParams(window.location.search);
  if (params.has("state") && (params.has("code") || params.has("error"))) returned(params);
});
// Back and forward between checks, or a link to another server's report.
watch(queried, (next) => {
  if (!next) clear();
  else if (next !== url.value) void scan(next);
});

/** What an authorization server's redirect adds to the query, which a check never carries on. */
const CALLBACK_PARAMS = new Set([
  "code",
  "state",
  "iss",
  "error",
  "error_description",
  "error_uri",
]);

/** A check from the input: its URL goes into the address bar, which drops the old fragment, then it runs. */
function check(next: string) {
  if (next !== queried()) {
    const kept = Object.entries(route.query).filter(([name]) => !CALLBACK_PARAMS.has(name));
    void navigateTo({ query: { ...Object.fromEntries(kept), url: next } }, { replace: true });
  }
  void scan(next);
}

/**
  The page is a static file, so without this the visitor's first check waits for the Worker to start. A preflight of the
  control fixture is the cheapest answer the Worker gives: empty, uncached, and no log, counter or database.
*/
function wake() {
  // A failure changes nothing: the check itself reports a server it can't reach.
  void fetch("/api/fixtures/mcp/control", { method: "OPTIONS" }).catch(() => {});
}

/** "New check": the empty form, and an address without the server's URL. */
function restart() {
  clear();
  const kept = Object.entries(route.query).filter(([name]) => name !== "url");
  void navigateTo({ query: Object.fromEntries(kept), hash: "" });
}
</script>

<template>
  <Mcp
    :url="url"
    :pending="pending"
    :finishing-sign-in="finishingSignIn"
    :result="result"
    :error="error"
    :sign-in="signIn"
    :refused="refused"
    :can-sample="canSample"
    :sampling="sampling"
    :step="step"
    :sample-preview="samplePreview"
    :preview-refused="previewRefused"
    :sample-failed="sampleFailed"
    @approach.once="wake"
    @check="check"
    @restart="restart"
    @sign-in="startSignIn"
    @sample="sample"
    @skip-step="skipStep"
    @reopen-step="reopenStep"
  />
</template>
