import {
  beginMcpAuthorization,
  discoverMcpAuthorization,
  fetchMcpToolList,
  finishMcpAuthorization,
  McpAuthError,
  McpFetchError,
  mcpReport,
} from "is-mcp-ok";
import {
  SITE_ORIGIN,
  WEB_CLIENT_URL,
  type LoginResponse,
  type SignInDiscovery,
} from "../../shared/mcpLogin";
import type { McpCheck } from "../lib/mcp";
import {
  SIGN_IN_KEY,
  SIGN_IN_MAX_AGE_MS,
  type SignInStorage,
  type StoredSignIn,
} from "./mcpSignInStore";

// Direct sign-ins keep the token here for sample calls. A hosted check returns just the report.
const CLIENT_INFO = { name: "ismcpok.dev", version: "1" };

/** Each signed-in server's access token, by the URL it was read at. Only `signedInHeaders` hands one out. */
const tokens = new Map<string, string>();

/** The `authorization` header for a server this tab signed in to, for sample calls; undefined when it didn't. */
export function signedInHeaders(url: string): Record<string, string> | undefined {
  const token = tokens.get(url);
  return token ? { authorization: `Bearer ${token}` } : undefined;
}

export interface SignInEnv {
  /** The page's `location.origin`. */
  origin: string;
  storage: SignInStorage;
  fetch?: typeof globalThis.fetch;
}

export type SignInProbe =
  | { state: "ready"; discovery: SignInDiscovery }
  | { state: "blocked" | "no-oauth" };

async function hostedLogin(body: object, fetch = globalThis.fetch): Promise<LoginResponse> {
  const response = await fetch("/api/mcp/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify(body),
  });
  return response.ok ? response.json() : { error: "failed" };
}

/** Only a network failure changes where discovery runs. The visitor still chooses whether to sign in. */
export async function probeHosted(url: string, env: SignInEnv): Promise<SignInProbe> {
  if (env.origin !== SITE_ORIGIN) return { state: "blocked" };
  const result = await hostedLogin({ url }, env.fetch);
  return "discovery" in result
    ? { state: "ready", discovery: result.discovery }
    : { state: "blocked" };
}

export async function probeSignIn(url: string, env: SignInEnv): Promise<SignInProbe> {
  const fetch = env.fetch;
  let wwwAuthenticate: string | undefined;
  try {
    await fetchMcpToolList(url, {
      clientInfo: CLIENT_INFO,
      timeout: 10_000,
      deadline: 15_000,
      ...(fetch ? { fetch } : {}),
    });
  } catch (error) {
    if (!(error instanceof McpFetchError)) throw error;
    if (error.reason === "network") return probeHosted(url, env);
    if (error.status !== 401 && error.status !== 403) return { state: "blocked" };
    wwwAuthenticate = error.wwwAuthenticate;
  }
  let discovery: SignInDiscovery;
  try {
    discovery = await discoverMcpAuthorization(url, {
      ...(wwwAuthenticate ? { wwwAuthenticate } : {}),
      ...(fetch ? { fetch } : {}),
    });
  } catch (error) {
    if (error instanceof McpAuthError && error.code === "network") return probeHosted(url, env);
    if (error instanceof McpAuthError && error.code === "no-oauth") return { state: "no-oauth" };
    if (error instanceof McpAuthError || error instanceof TypeError) return { state: "blocked" };
    throw error;
  }
  const server = discovery.authorizationServer;
  const cimd = server.client_id_metadata_document_supported === true && env.origin === SITE_ORIGIN;
  return cimd || server.registration_endpoint
    ? { state: "ready", discovery }
    : { state: "blocked" };
}

/**
  Registers when it must, keeps the pending sign-in in sessionStorage, and returns the authorization URL to open.
  The client metadata URL goes only from ismcpok.dev itself; a preview or local copy registers dynamically.
*/
export async function beginSignIn(
  url: string,
  command: string,
  discovery: SignInDiscovery,
  env: SignInEnv,
  tokenCommand?: string,
): Promise<{ state: "redirect"; url: string } | { state: "blocked" }> {
  let begun: Awaited<ReturnType<typeof beginMcpAuthorization>>;
  try {
    begun = await beginMcpAuthorization(discovery, {
      redirectUri: `${env.origin}/`,
      clientName: "ismcpok.dev",
      ...(env.origin === SITE_ORIGIN ? { clientMetadataUrl: WEB_CLIENT_URL } : {}),
      ...(env.fetch ? { fetch: env.fetch } : {}),
    });
  } catch (error) {
    if (error instanceof McpAuthError) return { state: "blocked" };
    throw error;
  }
  const stored: StoredSignIn = {
    pending: begun.pending,
    url,
    command,
    ...(discovery.hosted ? { hosted: true } : {}),
    ...(tokenCommand ? { tokenCommand } : {}),
    expires: Date.now() + SIGN_IN_MAX_AGE_MS,
  };
  env.storage.setItem(SIGN_IN_KEY, JSON.stringify(stored));
  return { state: "redirect", url: begun.url };
}

export type SignInOutcome =
  | { state: "done"; report: McpCheck }
  | { state: "ready"; message: string }
  | { state: "network" }
  | { state: "manual-token"; message: string }
  | { state: "blocked"; message?: string };

/** A direct sign-in never sends a code, verifier or token to the hosted check, even if the exchange fails. */
export async function finishSignIn(
  stored: StoredSignIn,
  params: URLSearchParams,
  env: Pick<SignInEnv, "fetch">,
): Promise<SignInOutcome> {
  const fetch = env.fetch ? { fetch: env.fetch } : {};
  try {
    if (Date.now() > stored.expires)
      throw new McpAuthError("This sign-in expired; start it again.", "expired");
    if (stored.hosted) {
      const callback = new URLSearchParams();
      for (const key of ["code", "state", "iss", "error"])
        for (const value of params.getAll(key)) callback.append(key, value);
      const result = await hostedLogin(
        { url: stored.url, pending: stored.pending, callback: callback.toString() },
        env.fetch,
      );
      if ("report" in result)
        return { state: "done", report: { ...result.report, signedIn: "hosted" } };
      if ("error" in result) throw new McpAuthError("The online sign-in failed.", result.error);
      return { state: "blocked" };
    }
    const token = await finishMcpAuthorization(stored.pending, params, fetch);
    const list = await fetchMcpToolList(stored.url, {
      clientInfo: CLIENT_INFO,
      headers: { authorization: `Bearer ${token.accessToken}` },
      // The tab stays open, so the closing DELETE finishes after the report is on screen.
      waitUntil: () => {},
      ...fetch,
    });
    tokens.set(stored.url, token.accessToken);
    return {
      state: "done",
      report: { ...mcpReport(list, { url: stored.url }), signedIn: "browser" },
    };
  } catch (error) {
    if (
      !stored.hosted &&
      ((error instanceof McpAuthError && error.code === "network") ||
        (error instanceof McpFetchError && error.reason === "network"))
    )
      return { state: "network" };
    if (error instanceof McpAuthError) {
      if (error.code === "issuer-mismatch")
        return {
          state: "manual-token",
          message:
            "The callback didn’t identify the expected authorization server with a matching issuer (iss).",
        };
      const again = AGAIN[error.code];
      return again ? { state: "ready", message: again } : { state: "blocked" };
    }
    if (error instanceof McpFetchError) return { state: "blocked" };
    throw error;
  }
}

const AGAIN: Partial<Record<McpAuthError["code"], string>> = {
  denied: "The sign-in was declined.",
  expired: "The sign-in took too long. Start it again.",
  "state-mismatch": "That sign-in didn't match this tab. Start it again.",
};

export type SignInEvent = "oauth-ready" | "oauth-blocked" | "oauth-done" | "oauth-failed";

/** Counts how a sign-in went on ismcpok.dev: the event name and nothing else. Failures are ignored. */
export function countSignIn(event: SignInEvent, fetch = globalThis.fetch): void {
  fetch("/api/mcp/event", {
    method: "POST",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event }),
  }).catch(() => {});
}
