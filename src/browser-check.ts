import { parseMcpEndpoint } from "./endpoint.ts";
import type { McpAdvice } from "./types.ts";

export interface CheckMcpBrowserOptions {
  /** Aborts the request after this many milliseconds. @default 2_000 */
  timeout?: number;
  /** Aborts the check when it aborts. */
  signal?: AbortSignal;
  /** Sends the request. Redirects are never followed. @default globalThis.fetch */
  fetch?: typeof globalThis.fetch;
}

/**
 * Opens the endpoint the way a browser does, `GET` with `Accept: text/html` and no credentials, and
 * answers `browser/no-page` when the person gets neither a redirect nor an HTML page. A request that
 * fails to complete says nothing about the page, so it gives no advice.
 */
export async function checkMcpBrowser(
  url: string | URL,
  // A report that is otherwise done waits on this, so a page this slow loses its advice.
  { timeout = 2_000, signal, fetch }: CheckMcpBrowserOptions = {},
): Promise<McpAdvice[]> {
  const endpoint = parseMcpEndpoint(url);
  if (!endpoint) return [];
  let response: Response;
  try {
    // Workers throw "Illegal invocation" when `fetch` is called detached from the global.
    response = await (fetch ?? ((input, init) => globalThis.fetch(input, init)))(endpoint, {
      method: "GET",
      headers: { accept: "text/html" },
      redirect: "manual",
      signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]),
    });
  } catch {
    // An unreachable or slow server is the read's failure to report, not a missing page.
    return [];
  }
  // The body is being dropped; a failed cancel changes nothing.
  void response.body?.cancel().catch(() => {});
  const redirects =
    response.status >= 300 && response.status < 400 && response.headers.has("location");
  const html = response.ok && /^\s*text\/html\b/i.test(response.headers.get("content-type") ?? "");
  if (redirects || html) return [];
  return [
    {
      rule: "browser/no-page",
      severity: "info",
      message: `A person who opens the URL in a browser gets HTTP ${response.status}, not a page or a redirect.`,
      fix: "For a request that accepts text/html, redirect to the server's docs or answer a short page that says what the URL is. Leave requests from agents and MCP clients as they are.",
      status: response.status,
    },
  ];
}
