import type { McpAuthDiscovery } from "is-mcp-ok";
import type {
  McpCheck,
  McpCheckError,
  McpRefusedCall,
  McpSamplePreview,
  McpSignIn,
} from "../lib/mcp";
import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { SignInEvent, SignInOutcome, SignInProbe } from "./mcpSignIn";
import { takeSignIn, type SignInStorage, type StoredSignIn } from "./mcpSignInStore";

/** The parts of `mcpSignIn.ts` the page calls, once its chunk has loaded. */
export type SignInModule = Pick<
  typeof import("./mcpSignIn"),
  "beginSignIn" | "countSignIn" | "finishSignIn" | "probeSignIn" | "signedInHeaders"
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
  pending: Ref<"anonymous" | "sign-in" | undefined>;
  result: Ref<McpCheck | undefined>;
  error: Ref<McpCheckError | undefined>;
  signIn: Ref<McpSignIn | undefined>;
  refused: Ref<McpRefusedCall[] | undefined>;
  sampling: Ref<boolean>;
  samplePreview: Ref<McpSamplePreview[] | undefined>;
  previewRefused: Ref<McpRefusedCall[] | undefined>;
  sampleFailed: Ref<{ reason: string; status?: number } | undefined>;
  /** A report read from a server, by the Worker or by this tab after a sign-in. */
  sampleable: Ref<boolean>;
  canSample: ComputedRef<boolean>;
  sampleController?: AbortController;
  discovery?: McpAuthDiscovery;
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
    pending: ref(initialUrl ? "anonymous" : undefined),
    result,
    error: ref(),
    signIn: ref(),
    refused: ref(),
    sampling: ref(false),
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

function cancelSample(state: CheckState) {
  state.samplePreview.value = undefined;
  state.previewRefused.value = undefined;
}

/** Clears the report and everything that came with it, for a new check. */
function reset(state: CheckState) {
  state.sampleController?.abort();
  cancelSample(state);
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
  state.pending.value = "anonymous";
  reset(state);
  try {
    const r = await deps.scan(next);
    if (id !== state.run) return;
    // Sampling calls a third party's tools from this tab, so it waits for the visitor to sign in.
    state.result.value = r;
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

/** Whether this browser can sign in to the server itself: CORS lets it through and it can register. */
async function probe(deps: McpCheckDeps, state: CheckState, id: number, server: string) {
  state.signIn.value = "checking";
  const module = await loadModule(deps);
  const signInEnv = module && envOf(deps);
  const found: SignInProbe =
    module && signInEnv
      ? await module.probeSignIn(server, signInEnv).catch(() => BLOCKED)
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
  state.pending.value = stored ? "sign-in" : undefined;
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
    state.sampleable.value = true;
    module?.countSignIn("oauth-done");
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
    message: outcome.message,
  };
  module?.countSignIn("oauth-failed");
  await probe(deps, state, id, stored.url);
}

/** Read a preview without calling tools, or use it once to dispatch only selected calls. */
async function sample(deps: McpCheckDeps, state: CheckState, selected?: string[]) {
  const before = state.result.value;
  if (!before || !state.canSample.value || state.sampling.value) return;
  if (selected && !state.samplePreview.value) return;
  const approved = state.samplePreview.value?.filter((call) => selected?.includes(call.name));
  if (selected && !approved?.length) return;
  const declined: McpRefusedCall[] = (state.samplePreview.value ?? [])
    .filter((call) => selected && !selected.includes(call.name))
    .map(({ name }) => ({ name, reason: "not-selected" }));
  const skipped = state.previewRefused.value ?? [];
  cancelSample(state);
  const id = state.run;
  const server = state.url.value;
  state.sampling.value = true;
  state.sampleFailed.value = undefined;
  const controller = new AbortController();
  state.sampleController = controller;
  const module = await deps.local().catch(() => undefined);
  const headers = before.signedIn ? (await loadModule(deps))?.signedInHeaders(server) : undefined;
  if (id !== state.run) return;
  const options = { headers, signal: controller.signal };
  const outcome =
    module && headers
      ? await (
          approved?.length
            ? module.sampleMcp(server, approved, options)
            : module.previewMcp(server, options)
        ).catch(() => undefined)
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
  if (outcome.state === "ready") {
    state.samplePreview.value = outcome.calls;
    state.previewRefused.value = outcome.refused;
    return;
  }
  state.result.value = {
    ...outcome.report,
    ...(before.ci ? { ci: before.ci } : {}),
    ...(before.signedIn ? { signedIn: true } : {}),
  };
  state.refused.value = [...skipped, ...declined, ...outcome.refused];
}

/**
  The MCP check page's state and steps. Every step takes a run id, and a step that finishes after a newer check started
  touches nothing, so a late sign-in result never overwrites the URL, the query or the report of the check after it.
  Sample calls go from the tab to the server, with the sign-in's token when the report came from one; that token never
  leaves `mcpSignIn.ts` except as that header.
*/
export function useMcpCheck(deps: McpCheckDeps, initialUrl: string) {
  const state = createState(initialUrl);
  return {
    url: state.url,
    pending: computed(() => state.pending.value !== undefined),
    finishingSignIn: computed(() => state.pending.value === "sign-in"),
    result: state.result,
    error: state.error,
    signIn: state.signIn,
    refused: state.refused,
    sampling: state.sampling,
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
    sample: (selected?: string[]) => sample(deps, state, selected),
    cancelSample: () => cancelSample(state),
    startSignIn: () => startSignIn(deps, state),
    returned: (params: URLSearchParams) => returned(deps, state, params),
    /** Back from the authorization server through the browser's Back button, with the page restored as it was left. */
    pageShown: (event: { persisted: boolean }) => {
      if (event.persisted && state.signIn.value === "signing-in") state.signIn.value = "ready";
    },
  };
}
