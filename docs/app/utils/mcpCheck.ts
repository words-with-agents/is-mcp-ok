import type { SignInDiscovery } from "../../shared/mcpLogin";
import type {
  McpCheck,
  McpCheckError,
  McpRefusedCall,
  McpSampleCall,
  McpSamplePreview,
  McpSignIn,
} from "../lib/mcp";
import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { SignInEvent, SignInOutcome, SignInProbe } from "./mcpSignIn";
import { takeSignIn, type SignInStorage, type StoredSignIn } from "./mcpSignInStore";

/** The parts of `mcpSignIn.ts` the page calls, once its chunk has loaded. */
export type SignInModule = Pick<
  typeof import("./mcpSignIn"),
  "beginSignIn" | "countSignIn" | "finishSignIn" | "probeHosted" | "probeSignIn" | "signedInHeaders"
>;

/** The parts of `mcpLocal.ts` the page calls: previewing and sampling calls in the tab. */
type LocalModule = Pick<typeof import("./mcpLocal"), "previewMcp" | "sampleMcp">;

export interface McpCheckDeps {
  /** POSTs the URL to `/api/mcp`, rejecting with `$fetch`'s error. */
  scan: (url: string) => Promise<McpCheck>;
  /** Loads `mcpSignIn.ts`, which stays out of the main bundle. */
  load: () => Promise<SignInModule>;
  /** Loads `mcpLocal.ts`, which stays out of the main bundle too. */
  local: () => Promise<LocalModule>;
  /** The page's origin and sessionStorage. Throws where the browser blocks storage. */
  env: () => { origin: string; storage: SignInStorage };
  /** Replaces the address bar's query with this one. */
  replaceQuery: (query: Record<string, string>) => void;
  /** Sends the browser to the authorization server. */
  assign: (url: string) => void;
}

const BLOCKED = { state: "blocked" } as const;

/** What `$fetch` rejects with when `/api/mcp` answers with an error. */
interface ScanFailure {
  status?: number;
  data?: {
    error?: string;
    message?: string;
    command?: string;
    tokenCommand?: string;
    status?: number;
    oauth?: boolean;
  };
}

/** The page's state: the refs the view reads, and the plain fields only the steps use. */
interface CheckState {
  url: Ref<string>;
  pending: Ref<"worker" | "browser" | undefined>;
  result: Ref<McpCheck | undefined>;
  error: Ref<McpCheckError | undefined>;
  signIn: Ref<McpSignIn | undefined>;
  refused: Ref<McpRefusedCall[] | undefined>;
  sampling: Ref<boolean>;
  /** The step between the tools list and the report: the tab reading the tools, or the visitor picking calls. */
  step: Ref<"reading" | "open" | undefined>;
  samplePreview: Ref<McpSamplePreview[] | undefined>;
  previewRefused: Ref<McpRefusedCall[] | undefined>;
  sampleFailed: Ref<{ reason: string; status?: number } | undefined>;
  /** A public list or a browser sign-in leaves the tab able to try calls. */
  sampleable: Ref<boolean>;
  canSample: ComputedRef<boolean>;
  sampleController?: AbortController;
  discovery?: SignInDiscovery;
  run: number;
  /** oauth-ready and oauth-blocked count once per server per page load. */
  counted: Set<string>;
}

function createState(initialUrl: string): CheckState {
  const url = ref(initialUrl);
  const result = ref<McpCheck>();
  const sampleable = ref(false);
  return {
    url,
    pending: ref(initialUrl ? "worker" : undefined),
    result,
    error: ref(),
    signIn: ref(),
    refused: ref(),
    sampling: ref(false),
    step: ref(),
    samplePreview: ref(),
    previewRefused: ref(),
    sampleFailed: ref(),
    sampleable,
    canSample: computed(() => sampleable.value && !!url.value && !!result.value),
    run: 0,
    counted: new Set(),
  };
}

function count(state: CheckState, module: SignInModule, event: SignInEvent, server: string) {
  if (event === "oauth-ready" || event === "oauth-blocked") {
    const key = `${event} ${server}`;
    if (state.counted.has(key)) return;
    state.counted.add(key);
  }
  module.countSignIn(event);
}

function envOf(deps: McpCheckDeps) {
  try {
    return deps.env();
  } catch {
    return undefined;
  }
}

const loadModule = (deps: McpCheckDeps) => deps.load().catch(() => undefined);

function clearSample(state: CheckState) {
  state.step.value = undefined;
  state.samplePreview.value = undefined;
  state.previewRefused.value = undefined;
}

/** Clears the report and everything that came with it, for a new check. */
function reset(state: CheckState) {
  state.sampleController?.abort();
  clearSample(state);
  state.result.value = state.error.value = state.signIn.value = state.discovery = undefined;
  state.refused.value = state.sampleFailed.value = undefined;
  state.sampleable.value = state.sampling.value = false;
}

function errorOf({ status, data }: ScanFailure): McpCheckError {
  const body = data ?? {};
  // With a sign-in on offer, the view's line under the button is for what a sign-in said, not the API's message.
  return {
    code: status === 429 ? "rate-limited" : (body.error ?? "unknown"),
    ...(body.message && !body.oauth ? { message: body.message } : {}),
    ...(body.command ? { command: body.command } : {}),
    ...(body.tokenCommand ? { tokenCommand: body.tokenCommand } : {}),
    ...(body.status ? { status: body.status } : {}),
    ...(body.oauth ? { oauth: true } : {}),
  };
}

async function scan(deps: McpCheckDeps, state: CheckState, next: string) {
  const id = ++state.run;
  state.url.value = next;
  state.pending.value = "worker";
  reset(state);
  try {
    const r = await deps.scan(next);
    if (id !== state.run) return;
    state.result.value = r;
    state.sampleable.value = true;
    void openStep(deps, state, id);
  } catch (e) {
    if (id !== state.run) return;
    // `$fetch` rejects with a FetchError, which carries the response's status and body.
    const error = errorOf(e as ScanFailure);
    state.error.value = error;
    if (error.oauth) void probe(deps, state, id, next);
  } finally {
    if (id === state.run) state.pending.value = undefined;
  }
}

/** Show who will read the list before the visitor chooses whether to sign in. */
async function probe(
  deps: McpCheckDeps,
  state: CheckState,
  id: number,
  server: string,
  hostedOnly = false,
) {
  state.signIn.value = "checking";
  const module = await loadModule(deps);
  const signInEnv = module && envOf(deps);
  const found: SignInProbe =
    module && signInEnv
      ? await (hostedOnly ? module.probeHosted : module.probeSignIn)(server, signInEnv).catch(
          () => BLOCKED,
        )
      : BLOCKED;
  if (id !== state.run) return;
  const tokenCommand = state.error.value?.tokenCommand;
  if (found.state === "no-oauth" && tokenCommand) {
    state.error.value = {
      code: "auth-required",
      status: state.error.value?.status,
      command: tokenCommand,
    };
    state.signIn.value = undefined;
    return;
  }
  state.discovery = found.state === "ready" ? found.discovery : undefined;
  if (state.error.value) state.error.value.hosted = state.discovery?.hosted;
  state.signIn.value = found.state === "ready" ? "ready" : "blocked";
  if (module)
    count(state, module, found.state === "ready" ? "oauth-ready" : "oauth-blocked", server);
}

async function startSignIn(deps: McpCheckDeps, state: CheckState) {
  const id = state.run;
  const server = state.url.value;
  const command = state.error.value?.command;
  const tokenCommand = state.error.value?.tokenCommand;
  const found = state.discovery;
  if (!found || !command) return;
  state.signIn.value = "signing-in";
  const module = await loadModule(deps);
  const signInEnv = module && envOf(deps);
  const begun =
    module && signInEnv
      ? await module
          .beginSignIn(server, command, found, signInEnv, tokenCommand)
          .catch(() => BLOCKED)
      : BLOCKED;
  if (id !== state.run) return;
  if (begun.state === "redirect") return deps.assign(begun.url);
  state.signIn.value = "blocked";
  if (module) count(state, module, "oauth-blocked", server);
}

/**
  Back from the authorization server. Before anything loads, the pending sign-in leaves sessionStorage and the code
  leaves the address bar. A callback whose state isn't this tab's pending sign-in is dropped and changes nothing.
*/
function returned(deps: McpCheckDeps, state: CheckState, params: URLSearchParams) {
  const id = ++state.run;
  let stored: StoredSignIn | undefined;
  try {
    stored = takeSignIn(deps.env().storage, params.get("state"));
  } catch {
    stored = undefined;
  }
  state.url.value = stored?.url ?? "";
  deps.replaceQuery(stored ? { url: stored.url } : {});
  state.pending.value = stored ? (stored.hosted ? "worker" : "browser") : undefined;
  if (!stored) return;
  // The sign-in started from a ready server, counted on the page that sent the browser away.
  state.counted.add(`oauth-ready ${stored.url}`);
  void finish(deps, state, id, stored, params);
}

async function finish(
  deps: McpCheckDeps,
  state: CheckState,
  id: number,
  stored: StoredSignIn,
  params: URLSearchParams,
) {
  const module = await loadModule(deps);
  const outcome: SignInOutcome = module
    ? await module.finishSignIn(stored, params, {}).catch(() => BLOCKED)
    : BLOCKED;
  if (id !== state.run) return;
  state.pending.value = undefined;
  if (outcome.state === "done") {
    state.result.value = outcome.report;
    state.sampleable.value = outcome.report.signedIn === "browser";
    module?.countSignIn("oauth-done");
    void openStep(deps, state, id);
    return;
  }
  if (outcome.state === "manual-token" && stored.tokenCommand) {
    state.error.value = {
      code: "auth-required",
      command: stored.tokenCommand,
      message: outcome.message,
    };
    state.signIn.value = undefined;
    if (module) count(state, module, "oauth-blocked", stored.url);
    return;
  }
  if (outcome.state === "blocked" || outcome.state === "manual-token") {
    state.error.value = {
      code: "auth-required",
      command: stored.command,
      ...(stored.tokenCommand ? { tokenCommand: stored.tokenCommand } : {}),
      oauth: true,
      ...("message" in outcome ? { message: outcome.message } : {}),
    };
    state.signIn.value = "blocked";
    if (module) count(state, module, "oauth-blocked", stored.url);
    return;
  }
  state.error.value = {
    code: "auth-required",
    command: stored.command,
    ...(stored.tokenCommand ? { tokenCommand: stored.tokenCommand } : {}),
    oauth: true,
    ...(outcome.state === "ready" ? { message: outcome.message } : {}),
  };
  module?.countSignIn("oauth-failed");
  await probe(deps, state, id, stored.url, outcome.state === "network");
}

/** The sign-in's header when the report came from one; `undefined` from a module that won't load. */
async function headersFor(deps: McpCheckDeps, check: McpCheck, server: string) {
  if (!check.signedIn) return {};
  return (await loadModule(deps))?.signedInHeaders(server);
}

/**
  The step after a report lands: this tab reads the tools list itself and drafts a call per read-only tool, calling
  nothing. With calls to offer, the step opens before the report. A tab that can't reach the server, or a server with
  no read-only tool, goes straight to the report, which says why and offers the agent path.
*/
async function openStep(deps: McpCheckDeps, state: CheckState, id: number) {
  const check = state.result.value;
  const server = state.url.value;
  if (!check || !state.canSample.value) return;
  state.step.value = "reading";
  const controller = new AbortController();
  const stale = () => id !== state.run || state.sampleController !== controller;
  state.sampleController = controller;
  const module = await deps.local().catch(() => undefined);
  const headers = await headersFor(deps, check, server);
  if (stale()) return;
  const outcome =
    module && headers
      ? await module
          .previewMcp(server, { headers, signal: controller.signal })
          .catch(() => undefined)
      : undefined;
  if (stale()) return;
  state.sampleController = undefined;
  if (!outcome || outcome.state === "failed") {
    state.step.value = undefined;
    state.sampleFailed.value = outcome
      ? { reason: outcome.reason, ...(outcome.status ? { status: outcome.status } : {}) }
      : { reason: "unknown" };
    return;
  }
  state.samplePreview.value = outcome.calls;
  state.previewRefused.value = outcome.refused;
  state.step.value = outcome.calls.length ? "open" : undefined;
}

/** Calls the tools the visitor picked, with their edited arguments, from this tab, then reports with the answers. */
async function sample(deps: McpCheckDeps, state: CheckState, picked: McpSampleCall[]) {
  const before = state.result.value;
  const offered = state.samplePreview.value;
  if (!before || !offered || !state.canSample.value || state.sampling.value || !picked.length)
    return;
  const names = new Set(picked.map((call) => call.name));
  const declined: McpRefusedCall[] = offered
    .filter((call) => !names.has(call.name))
    .map(({ name }) => ({ name, reason: "not-selected" }));
  const skipped = state.previewRefused.value ?? [];
  const id = state.run;
  const server = state.url.value;
  state.step.value = undefined;
  state.sampling.value = true;
  state.sampleFailed.value = undefined;
  const controller = new AbortController();
  state.sampleController = controller;
  const module = await deps.local().catch(() => undefined);
  const headers = await headersFor(deps, before, server);
  if (id !== state.run) return;
  const outcome =
    module && headers
      ? await module
          .sampleMcp(server, picked, { headers, signal: controller.signal })
          .catch(() => undefined)
      : undefined;
  if (id !== state.run) return;
  state.sampleController = undefined;
  state.sampling.value = false;
  if (!outcome || outcome.state === "failed") {
    state.sampleFailed.value = outcome
      ? { reason: outcome.reason, ...(outcome.status ? { status: outcome.status } : {}) }
      : { reason: "unknown" };
    return;
  }
  state.result.value = {
    ...outcome.report,
    ...(before.ci ? { ci: before.ci } : {}),
    ...(before.signedIn ? { signedIn: before.signedIn } : {}),
  };
  state.refused.value = [...skipped, ...declined, ...outcome.refused];
}

/**
  The MCP check page's state and steps. Every step takes a run id, and a step that finishes after a newer check started
  touches nothing, so a late sign-in result never overwrites the URL, the query or the report of the check after it.
  The tab offers sample calls for public lists and browser sign-ins. A hosted sign-in ends with the report.
*/
export function useMcpCheck(deps: McpCheckDeps, initialUrl: string) {
  const state = createState(initialUrl);
  return {
    url: state.url,
    pending: computed(() => state.pending.value !== undefined),
    finishingSignIn: computed(() => state.pending.value === "browser"),
    result: state.result,
    error: state.error,
    signIn: state.signIn,
    refused: state.refused,
    sampling: state.sampling,
    step: state.step,
    samplePreview: state.samplePreview,
    previewRefused: state.previewRefused,
    sampleFailed: state.sampleFailed,
    canSample: state.canSample,
    scan: (next: string) => scan(deps, state, next),
    /** Back to the empty form: a check still under way finds a newer run and touches nothing. */
    clear: () => {
      state.run++;
      state.url.value = "";
      state.pending.value = undefined;
      reset(state);
    },
    sample: (picked: McpSampleCall[]) => sample(deps, state, picked),
    /** Leaves the step for the report without calling anything. */
    skipStep: () => {
      if (!state.step.value) return;
      state.sampleController?.abort();
      state.sampleController = undefined;
      state.step.value = undefined;
    },
    reopenStep: () => {
      if (state.step.value || state.sampling.value || !state.canSample.value) return;
      if (state.samplePreview.value?.length) state.step.value = "open";
      else if (!state.samplePreview.value && !state.sampleFailed.value)
        void openStep(deps, state, state.run);
    },
    startSignIn: () => startSignIn(deps, state),
    returned: (params: URLSearchParams) => returned(deps, state, params),
    /** Back from the authorization server through the browser's Back button, with the page restored as it was left. */
    pageShown: (event: { persisted: boolean }) => {
      if (event.persisted && state.signIn.value === "signing-in") state.signIn.value = "ready";
    },
  };
}
