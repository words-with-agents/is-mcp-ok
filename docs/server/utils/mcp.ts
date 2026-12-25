import {
  checkMcpBrowser,
  fetchMcpToolList,
  MCP_CLIENT_LABELS,
  McpFetchError,
  mcpReport,
  normalizeToolList,
  parseWwwAuthenticate,
  type McpClient,
  type McpReport,
  type McpToolList,
} from "is-mcp-ok";
import { sql } from "drizzle-orm";
import { getRequestIP, type H3Event } from "nitro/h3";
import { useDatabase } from "vite-hub/database";
import { localCommand } from "../../shared/localCommand";

type McpScanErrorCode =
  | "invalid-input"
  | "invalid-url"
  | "not-https"
  | "private-host"
  | "timeout"
  | "too-large"
  | "not-mcp"
  | "auth-required";

const STATUS: Record<McpScanErrorCode, number> = {
  "invalid-input": 400,
  "invalid-url": 400,
  "not-https": 400,
  "private-host": 400,
  timeout: 504,
  "too-large": 413,
  "not-mcp": 502,
  "auth-required": 401,
};

/** What an `auth-required` error adds: how to read the server locally, and what it answered. */
interface McpAuthRequired {
  /** The is-mcp-ok command that reads the server with the user's own sign-in or token. */
  command: string;
  /** The server's own HTTP status, 401 or 403. */
  status: number;
  /** The browser can try OAuth discovery without the Worker fetching metadata. */
  oauth: boolean;
  tokenCommand?: string;
}

export class McpScanError extends Error {
  readonly code: McpScanErrorCode;
  /** The status ismcpok.dev answers with. */
  readonly status: number;
  readonly auth: McpAuthRequired | undefined;
  constructor(code: McpScanErrorCode, message: string, auth?: McpAuthRequired) {
    super(message);
    this.name = "McpScanError";
    this.code = code;
    this.status = STATUS[code];
    this.auth = auth;
  }
}

/** The largest request body, and the most bytes read from an MCP server across one scan. */
const MCP_MAX_BYTES = 4 * 1024 * 1024;
/** One scan, every request to the server together. */
const DEADLINE_MS = 15_000;
/**
  A Worker request gets 50 subrequests. `initialize`, `notifications/initialized` and the closing DELETE take three,
  so 40 pages leave room, and the counter write goes through the D1 binding, which isn't a subrequest.
*/
const MAX_PAGES = 40;
/** How much longer a finished read waits for the browser page before the report goes without its advice. */
const PAGE_GRACE_MS = 2_000;

// Object.keys types the keys as string; the labels have one entry per McpClient.
const CLIENTS = Object.keys(MCP_CLIENT_LABELS) as McpClient[];

// Names that resolve inside a private network, or nowhere, rather than on the public internet.
const PRIVATE_SUFFIXES = [
  "localhost",
  "local",
  "localdomain",
  "internal",
  "intranet",
  "private",
  "corp",
  "home",
  "lan",
  "home.arpa",
  "arpa",
  "test",
  "example",
  "invalid",
  "onion",
];

/**
  The endpoint a scan may read: https on its default port, under a public DNS name. IP literals, single-label names
  and private suffixes are refused, so ismcpok.dev never sends a request into someone's network.
*/
export function checkMcpUrl(value: string): URL {
  const url = value.length <= 2048 ? URL.parse(value.trim()) : null;
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:"))
    throw new McpScanError(
      "invalid-url",
      "Pass an absolute https URL, such as https://mcp.example.com/mcp.",
    );
  if (url.protocol === "http:")
    throw new McpScanError("not-https", "ismcpok.dev reads MCP servers over https only.");
  if (url.username || url.password)
    throw new McpScanError("invalid-url", "Leave credentials out of the URL.");
  if (url.port)
    throw new McpScanError(
      "invalid-url",
      "ismcpok.dev reads MCP servers on the default https port only.",
    );
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  const isIp = host.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (
    isIp ||
    !host.includes(".") ||
    PRIVATE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
  )
    throw new McpScanError(
      "private-host",
      "ismcpok.dev reads public MCP servers only. Run `npx is-mcp-ok <url>` on your machine for a private one.",
    );
  return url;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export type McpScanInput =
  | { kind: "url"; url: string; clients?: McpClient[] }
  | { kind: "json"; toolList: unknown; clients?: McpClient[] };

/**
  Reads `{ url }` or `{ toolList }`, with optional `clients`, from a parsed request body. A body with `calls`, at the
  top or inside `toolList`, is refused: recorded answers hold the server's data, so the Worker never sees one; the CLI
  checks sessions on the user's machine.
*/
export function parseMcpScanInput(body: unknown): McpScanInput {
  if (!isRecord(body))
    throw new McpScanError("invalid-input", "Send a JSON object: { url } or { toolList }.");
  const { url, toolList, clients } = body;
  if (Object.hasOwn(body, "calls") || carriesCalls(toolList))
    throw new McpScanError(
      "invalid-input",
      "Check a session with `calls` with `npx is-mcp-ok <file>`; send only `url` or `toolList` here.",
    );
  const picked = parseClients(clients);
  if ((url === undefined) === (toolList === undefined))
    throw new McpScanError("invalid-input", "Send either `url` or `toolList`, not both.");
  if (url !== undefined) {
    if (typeof url !== "string" || !url.trim())
      throw new McpScanError(
        "invalid-url",
        "`url` must be a string, such as https://mcp.example.com/mcp.",
      );
    return { kind: "url", url: url.trim(), ...(picked ? { clients: picked } : {}) };
  }
  let list = toolList;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      throw new McpScanError("invalid-input", "`toolList` is a string that isn't JSON.");
    }
  }
  return { kind: "json", toolList: list, ...(picked ? { clients: picked } : {}) };
}

function carriesCalls(toolList: unknown): boolean {
  let list = toolList;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      return false;
    }
  }
  // A JSON-RPC tools/list response carries its tools, and so any calls, under `result`.
  return (
    isRecord(list) &&
    (Object.hasOwn(list, "calls") || (isRecord(list.result) && Object.hasOwn(list.result, "calls")))
  );
}

function parseClients(value: unknown): McpClient[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || !value.length)
    throw new McpScanError(
      "invalid-input",
      `\`clients\` must be a non-empty array of: ${CLIENTS.join(", ")}.`,
    );
  const known = value.map((client) => CLIENTS.find((name) => name === client));
  const unknown = value.filter((_, index) => !known[index]);
  if (unknown.length)
    throw new McpScanError(
      "invalid-input",
      `Unknown client ${unknown.map((client) => JSON.stringify(client)).join(", ")}; expected one of ${CLIENTS.join(", ")}.`,
    );
  return [...new Set(known.filter((client) => client !== undefined))];
}

interface McpScanResult extends McpReport {
  source: "url" | "json";
  /** The same check in CI, against the live server. Only for a URL scan. */
  ci?: string;
}

interface ScanMcpOptions {
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
  maxPages?: number;
  /** Takes the closing DELETE off the response's path. */
  waitUntil?: (closing: Promise<void>) => void;
}

export async function scanMcp(
  input: McpScanInput,
  options: ScanMcpOptions = {},
): Promise<McpScanResult> {
  if (input.kind === "url") {
    const url = checkMcpUrl(input.url);
    // Alongside the read, so the page costs no extra round trip.
    const pageCheck = new AbortController();
    const page = checkMcpBrowser(url, {
      ...(options.fetch ? { fetch: options.fetch } : {}),
      signal: AbortSignal.any([pageCheck.signal, ...(options.signal ? [options.signal] : [])]),
    });
    const list = await readServer(url, input.url, options).catch((error: unknown) => {
      pageCheck.abort();
      throw error;
    });
    const pageGrace = setTimeout(() => pageCheck.abort(), PAGE_GRACE_MS);
    const report = mcpReport(list, {
      ...(input.clients ? { clients: input.clients } : {}),
      url: url.href,
    });
    report.advice.push(...(await page));
    clearTimeout(pageGrace);
    return {
      source: "url",
      ...report,
      ci: localCommand(input.url),
    };
  }
  let list: McpToolList;
  try {
    list = normalizeToolList(input.toolList);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new McpScanError("not-mcp", error.message);
  }
  return { source: "json", ...mcpReport(list, input.clients ? { clients: input.clients } : {}) };
}

export function fetchServerToolList(
  url: URL,
  options: ScanMcpOptions,
  accessToken?: string,
): Promise<McpToolList> {
  return fetchMcpToolList(url, {
    clientInfo: { name: "ismcpok.dev", version: "1" },
    ...(accessToken ? { headers: { authorization: `Bearer ${accessToken}` } } : {}),
    timeout: 10_000,
    deadline: DEADLINE_MS,
    maxBytes: MCP_MAX_BYTES,
    maxPages: Math.min(options.maxPages ?? MAX_PAGES, MAX_PAGES),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.waitUntil ? { waitUntil: options.waitUntil } : {}),
  });
}

export async function readServer(
  url: URL,
  given: string,
  options: ScanMcpOptions,
  accessToken?: string,
): Promise<McpToolList> {
  try {
    return await fetchServerToolList(url, options, accessToken);
  } catch (error) {
    if (!(error instanceof McpFetchError)) throw error;
    if (error.status === 401 || error.status === 403) {
      // Only the header is needed here. Discovery starts in the tab.
      const headerless = error.status === 401 && !error.wwwAuthenticate;
      const oauth =
        headerless || (!!error.wwwAuthenticate && !!parseWwwAuthenticate(error.wwwAuthenticate));
      throw new McpScanError(
        "auth-required",
        `The server answered HTTP ${error.status}: it needs a token. Run is-mcp-ok on your machine with yours.`,
        {
          command: localCommand(given, oauth ? "login" : "token"),
          status: error.status,
          oauth,
          ...(oauth ? { tokenCommand: localCommand(given, "token") } : {}),
        },
      );
    }
    switch (error.reason) {
      case "timeout":
        throw new McpScanError("timeout", error.message);
      case "too-large":
      case "too-many-pages":
        throw new McpScanError("too-large", error.message);
      default:
        throw new McpScanError("not-mcp", error.message);
    }
  }
}

/** The counter event for a scan's outcome: no URL, host or tool name ever goes into one. */
export function scanEvent(input: McpScanInput | undefined, error?: unknown): string {
  if (error instanceof McpScanError)
    return error.code === "auth-required" ? "auth-required" : `error:${error.code}`;
  if (error) return "error:internal";
  return input?.kind === "json" ? "scan-json" : "scan-url";
}

/** What the check page reports about a sign-in, from the visitor's browser. The whole body is one of these names. */
export const MCP_SIGN_IN_EVENTS = [
  "oauth-ready",
  "oauth-blocked",
  "oauth-done",
  "oauth-failed",
] as const;
type McpSignInEvent = (typeof MCP_SIGN_IN_EVENTS)[number];

/** Reads `{ event }` and nothing else, so no URL, host or tool name can ride along into a counter. */
export function parseMcpEvent(body: unknown): McpSignInEvent {
  if (!isRecord(body)) throw new McpScanError("invalid-input", "Send a JSON object: { event }.");
  const keys = Object.keys(body);
  const event =
    keys[0] === "event"
      ? MCP_SIGN_IN_EVENTS.find((name) => name === Object.values(body)[0])
      : undefined;
  if (keys.length !== 1 || !event)
    throw new McpScanError(
      "invalid-input",
      `Send only \`event\`, one of ${MCP_SIGN_IN_EVENTS.join(", ")}.`,
    );
  return event;
}

/** Adds one to today's count for `name`. A failed write never fails the request. */
export function countMcpEvent(event: H3Event, name: string): void {
  const write = (async () => {
    const { db, schema } = useDatabase("default");
    const day = new Date().toISOString().slice(0, 10);
    await db
      .insert(schema.mcpCounters)
      .values({ day, event: name, n: 1 })
      .onConflictDoUpdate({
        target: [schema.mcpCounters.day, schema.mcpCounters.event],
        set: { n: sql`${schema.mcpCounters.n} + 1` },
      });
  })().catch((error: unknown) => {
    console.error("mcp counter write failed", error instanceof Error ? error.name : "unknown");
  });
  event.waitUntil(write);
}

/** Whom a rate limit counts: the visitor's address. */
export function clientKey(event: H3Event): string {
  return (
    event.req.headers.get("cf-connecting-ip") ??
    getRequestIP(event, { xForwardedFor: true }) ??
    "unknown"
  );
}

/** A route's bound on its request body, and what it answers to a body past it or to none. */
interface BodyLimit {
  maxBytes: number;
  tooLarge: string;
  missing: string;
}

const SCAN_BODY: BodyLimit = {
  maxBytes: MCP_MAX_BYTES,
  tooLarge: `The request body passed ${MCP_MAX_BYTES / 1024 / 1024} MiB.`,
  missing: "Send a JSON body: { url } or { toolList }.",
};

/** The request body as JSON, read no further than the route's limit. */
export async function readJson(event: H3Event, limit = SCAN_BODY): Promise<unknown> {
  const tooLarge = () => new McpScanError("too-large", limit.tooLarge);
  if (Number(event.req.headers.get("content-length")) > limit.maxBytes) throw tooLarge();
  const reader = event.req.body?.getReader();
  if (!reader) throw new McpScanError("invalid-input", limit.missing);
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit.maxBytes) {
      void reader.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new McpScanError("invalid-input", "The request body isn't JSON.");
  }
}
