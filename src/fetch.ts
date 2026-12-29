import pkg from "../package.json" with { type: "json" };
import { parseMcpEndpoint } from "./endpoint.ts";
import { isRecord, parseJson } from "./json.ts";
import { normalizeToolResult, validateInitialize, validateTools } from "./input.ts";
import type { McpCall, McpInitializeResult, McpSession, McpToolList } from "./types.ts";

const PROTOCOL_VERSION = "2025-11-25";

// DeepWiki and Cloudflare's docs end a stream 4 to 5 ms after its message. What follows a message is
// the end of the stream or a few keep-alive comments, so this little needs no share of `maxBytes`.
const DRAIN_MS = 100;
const DRAIN_BYTES = 16 * 1024;

export interface FetchMcpToolListOptions {
  /** Extra request headers, such as `authorization`. */
  headers?: Record<string, string>;
  /** The client the `initialize` request names. @default { name: "is-mcp-ok", version } */
  clientInfo?: { name: string; version: string; [field: string]: unknown };
  /** Aborts each request after this many milliseconds. @default 10_000 */
  timeout?: number;
  /** Aborts the whole read, every request and body together, after this many milliseconds. @default 30_000 */
  deadline?: number;
  /** The most response bytes to read across every request. @default 8 MiB */
  maxBytes?: number;
  /**
   * The most `tools/list` pages to read. With `initialize`, `notifications/initialized` and the
   * closing DELETE, the default 40 keeps a full read under a Cloudflare Worker's 50 subrequests.
   * @default 40
   */
  maxPages?: number;
  /**
   * Takes the closing DELETE, so the read resolves without waiting for it; `timeout`, `deadline` and
   * `signal` still bound it, and the promise never rejects. A Cloudflare Worker passes
   * `ctx.waitUntil`. Without it the read awaits the DELETE.
   */
  waitUntil?: (closing: Promise<void>) => void;
  /** Aborts the read when it aborts. */
  signal?: AbortSignal;
  /** Sends every request. Redirects are never followed. @default globalThis.fetch */
  fetch?: typeof globalThis.fetch;
}

/**
 * Why a read failed: `invalid-url` before any request, `http` for a non-2xx answer (see `status`),
 * `timeout` per request or at the deadline, `too-large` past `maxBytes`, `too-many-pages` past
 * `maxPages`, `invalid-response` when the answer isn't an MCP `tools/list`, and `network` when the
 * request couldn't be sent or its body read.
 */
export type McpFetchErrorReason =
  | "invalid-url"
  | "http"
  | "timeout"
  | "too-large"
  | "too-many-pages"
  | "invalid-response"
  | "network";

// The root and fetch bundles each define their own constructor.
const fetchErrorBrand = Symbol.for("is-mcp-ok/McpFetchError");

function isError(value: unknown): value is Error {
  if (typeof Error.isError === "function") return Error.isError(value);
  return Object.prototype.toString.call(value) === "[object Error]";
}

export class McpFetchError extends Error {
  static override [Symbol.hasInstance](value: unknown): boolean {
    if (super[Symbol.hasInstance](value)) return true;
    return this === McpFetchError && isError(value) && fetchErrorBrand in value;
  }

  readonly reason: McpFetchErrorReason;
  readonly status: number | undefined;
  /** The `WWW-Authenticate` header of a 401 or 403, for `discoverMcpAuthorization`. */
  readonly wwwAuthenticate: string | undefined;
  constructor(
    message: string,
    reason: McpFetchErrorReason,
    status?: number,
    wwwAuthenticate?: string,
  ) {
    super(message);
    Object.defineProperty(this, fetchErrorBrand, { value: true });
    this.name = "McpFetchError";
    this.reason = reason;
    this.status = status;
    this.wwwAuthenticate = wwwAuthenticate;
  }
}

/**
 * Reads a Streamable HTTP MCP server's `initialize` result and every page of `tools/list`,
 * the same requests a client sends when it connects. Redirects are not followed.
 */
export async function fetchMcpToolList(
  url: string | URL,
  options: FetchMcpToolListOptions = {},
): Promise<McpToolList> {
  const requester = connect(url, options);
  try {
    return await readToolList(requester);
  } finally {
    await requester.close();
  }
}

/** A call `fetchMcpSession` may make: a tool's name and the arguments to send it. */
export interface McpSampleCall {
  name: string;
  arguments?: { [argument: string]: unknown };
}

export interface FetchMcpSessionOptions extends FetchMcpToolListOptions {
  /** The calls to make, in order, after `tools/list`; only tools listed with `readOnlyHint: true` are called. */
  calls: readonly McpSampleCall[] | ((list: McpToolList) => readonly McpSampleCall[]);
}

/**
 * Why a sample call was not made or gave no result: the tool is `not-listed`, is `not-read-only`
 * (its `annotations.readOnlyHint` is not `true`), was skipped because the response byte budget was
 * exhausted, or `failed` at the transport or JSON-RPC level, with `error` saying how.
 */
export interface McpRefusedCall {
  name: string;
  reason: "not-listed" | "not-read-only" | "budget-exhausted" | "failed";
  /** For `failed`: the read's failure reason, and `status` for an HTTP answer. */
  error?: McpFetchErrorReason;
  status?: number;
}

/** A name listed twice is read-only only when every entry says so. */
export function toolReadOnlyHints(tools: readonly Record<string, unknown>[]) {
  const hints = new Map<string, boolean>();
  for (const { name, annotations } of tools) {
    if (typeof name !== "string") continue;
    const readOnly = isRecord(annotations) && annotations.readOnlyHint === true;
    hints.set(name, (hints.get(name) ?? true) && readOnly);
  }
  return hints;
}

/**
 * Connects like `fetchMcpToolList`, then calls each listed read-only tool of `calls` in the same
 * MCP session and records its answer. A tool that isn't listed, isn't marked read-only, or whose
 * call fails is not in the session's `calls`; `refused` names it, with no argument or error text.
 */
export async function fetchMcpSession(
  url: string | URL,
  { calls, ...options }: FetchMcpSessionOptions,
): Promise<{ session: McpSession; refused: McpRefusedCall[] }> {
  const requester = connect(url, options);
  try {
    const list = await readToolList(requester);
    const readOnly = toolReadOnlyHints(list.tools);
    const made: McpCall[] = [];
    const refused: McpRefusedCall[] = [];
    for (const call of typeof calls === "function" ? calls(list) : calls) {
      const isReadOnly = readOnly.get(call.name);
      if (isReadOnly === undefined) {
        refused.push({ name: call.name, reason: "not-listed" });
        continue;
      }
      if (!isReadOnly) {
        refused.push({ name: call.name, reason: "not-read-only" });
        continue;
      }
      if (!requester.hasBudget()) {
        refused.push({ name: call.name, reason: "budget-exhausted" });
        continue;
      }
      const params = { name: call.name, arguments: call.arguments ?? {} };
      try {
        const result = await requester.request("tools/call", params, normalizeToolResult);
        made.push({ ...params, result });
      } catch (error) {
        if (!(error instanceof McpFetchError)) throw error;
        refused.push({
          name: call.name,
          reason: "failed",
          error: error.reason,
          ...(error.status === undefined ? {} : { status: error.status }),
        });
      }
    }
    return { session: { ...list, calls: made }, refused };
  } finally {
    await requester.close();
  }
}

function connect(url: string | URL, options: FetchMcpToolListOptions) {
  const endpoint = parseMcpEndpoint(url);
  if (!endpoint)
    throw new McpFetchError("Expected an absolute HTTP(S) MCP endpoint.", "invalid-url");
  return createRequester(endpoint, options);
}

async function readToolList(requester: ReturnType<typeof createRequester>): Promise<McpToolList> {
  const initialize = await requester.initialize();
  const tools = await requester.list("tools/list", "tools", validateTools);
  return { initialize, tools };
}

/** A persistent client shares only negotiated state across reads. Each action gets a fresh deadline and byte budget. */
interface HttpSession {
  id: number;
  sessionId?: string;
  protocolVersion?: string;
}

export class McpRpcError extends McpFetchError {
  readonly code: number;
  constructor(method: string, code: number) {
    super(`${method} returned JSON-RPC error ${code}.`, "invalid-response");
    this.code = code;
  }
}

export function createRequester(
  url: URL,
  options: FetchMcpToolListOptions,
  session: HttpSession = { id: 0 },
) {
  // Workers throw "Illegal invocation" when `fetch` is called detached from the global.
  const fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const timeout = options.timeout ?? 10_000;
  const deadlineMs = options.deadline ?? 30_000;
  const deadline = AbortSignal.timeout(deadlineMs);
  const budget = { left: options.maxBytes ?? 8 * 1024 * 1024 };
  function headers() {
    const result = new Headers({
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    });
    for (const [name, value] of Object.entries(options.headers ?? {})) result.set(name, value);
    if (session.sessionId) result.set("mcp-session-id", session.sessionId);
    if (session.protocolVersion) result.set("mcp-protocol-version", session.protocolVersion);
    return result;
  }
  const requestSignal = () =>
    AbortSignal.any([
      AbortSignal.timeout(timeout),
      deadline,
      ...(options.signal ? [options.signal] : []),
    ]);
  async function send(method: "POST" | "DELETE", body?: unknown, signal = requestSignal()) {
    return fetch(url, {
      method,
      headers: headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal,
    });
  }
  // One at a time, so a server that never ends its streams holds one connection, not one per answer.
  let stopDrain = () => {};
  function drain(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
    stopDrain();
    stopDrain = drainStream(body, signal);
  }
  async function close() {
    // Reading on past the caller's answer would hold the CLI open and outlive a Worker's response.
    stopDrain();
    if (!session.sessionId) return;
    // The session ends with the read; a server that refuses the DELETE changes nothing for the caller.
    const closing = send("DELETE").then(cancelBody, () => {});
    if (options.waitUntil) options.waitUntil(closing);
    else await closing;
  }
  /** POSTs a JSON-RPC message and returns the response once its status is 2xx. */
  async function postMessage(
    method: string,
    body: unknown,
    signal: AbortSignal,
  ): Promise<Response> {
    const response = await send("POST", body, signal);
    if (!response.ok) {
      cancelBody(response);
      const auth = response.status === 401 || response.status === 403;
      const hint =
        response.status >= 300 && response.status < 400
          ? " MCP redirects are not followed; configure the final endpoint URL."
          : auth
            ? " The endpoint needs authorization; pass a token in `headers`."
            : "";
      throw new McpFetchError(
        `${method} answered HTTP ${response.status}.${hint}`,
        "http",
        response.status,
        (auth && response.headers.get("www-authenticate")) || undefined,
      );
    }
    if (method === "initialize")
      session.sessionId = response.headers.get("mcp-session-id") ?? undefined;
    return response;
  }
  /** Runs one exchange, turning a failure to send or read it into an `McpFetchError`. */
  async function exchange<T>(method: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof McpFetchError) throw error;
      if (options.signal?.aborted) throw options.signal.reason;
      if (deadline.aborted)
        throw new McpFetchError(
          `${method} was still running at the ${deadlineMs} ms deadline for the whole read.`,
          "timeout",
        );
      if (error instanceof DOMException && error.name === "TimeoutError")
        throw new McpFetchError(
          `${method} got no complete response within ${timeout} ms.`,
          "timeout",
        );
      throw new McpFetchError(
        `${method} failed to send the request or read the response.`,
        "network",
      );
    } finally {
      await socketFreed?.();
    }
  }
  /** Sends a request and returns its result as `parse` reads it; a `TypeError` from `parse` is an invalid response. */
  function request<T>(method: string, params: unknown, parse: (result: unknown) => T): Promise<T> {
    return exchange(method, async () => {
      const requestId = ++session.id;
      const body = {
        jsonrpc: "2.0",
        id: requestId,
        method,
        ...(params === undefined ? {} : { params }),
      };
      const signal = requestSignal();
      const message = await readMessage(
        await postMessage(method, body, signal),
        requestId,
        budget,
        signal,
        drain,
      );
      if (message.error) {
        if (isRecord(message.error) && typeof message.error.code === "number")
          throw new McpRpcError(method, message.error.code);
        throw new McpFetchError(`${method} returned JSON-RPC error.`, "invalid-response");
      }
      try {
        return parse(message.result);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        throw new McpFetchError(error.message, "invalid-response");
      }
    });
  }
  function notify(method: string): Promise<void> {
    return exchange(method, async () => {
      const signal = requestSignal();
      const { body } = await postMessage(method, { jsonrpc: "2.0", method }, signal);
      if (body) drain(body, signal);
    });
  }
  async function initialize(): Promise<McpInitializeResult> {
    const clientInfo = options.clientInfo ?? { name: pkg.name, version: pkg.version };
    const result = await request(
      "initialize",
      { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo },
      validateInitialize,
    );
    session.protocolVersion = result.protocolVersion;
    await notify("notifications/initialized");
    return result;
  }
  async function list<T>(
    method: string,
    key: string,
    parse: (items: unknown[]) => T[],
    onPage?: (items: T[]) => void,
  ): Promise<T[]> {
    const items: T[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    const maxPages = options.maxPages ?? 40;
    for (let page = 0; page < maxPages; page++) {
      cursor = await request(method, cursor === undefined ? {} : { cursor }, (result) => {
        if (!isRecord(result) || !Array.isArray(result[key]))
          throw new TypeError(`The server's ${method} result has no \`${key}\` array.`);
        const { nextCursor } = result;
        if (nextCursor !== undefined) {
          if (typeof nextCursor !== "string")
            throw new TypeError(`The server's ${method} returned a non-string cursor.`);
          if (seen.has(nextCursor))
            throw new TypeError(`The server's ${method} repeated a cursor.`);
          seen.add(nextCursor);
        }
        for (const item of parse(result[key])) items.push(item);
        return nextCursor;
      });
      if (cursor === undefined) return items;
      onPage?.([...items]);
    }
    throw new McpFetchError(
      `The server's ${method} kept paginating past ${maxPages} pages; raise \`maxPages\` to read more.`,
      "too-many-pages",
    );
  }
  return { request, list, initialize, close, hasBudget: () => budget.left > 0 };
}

function cancelBody(response: Response): void {
  // The body is being dropped; a failed cancel changes nothing.
  void response.body?.cancel().catch(() => {});
}

/**
 * Node's `fetch` frees a connection in a `setImmediate` after the answer's end. A request sent before
 * that opens a second connection, for a TCP and a TLS round trip. Browsers have no `setImmediate`, and
 * reuse the connection without a wait.
 */
const socketFreed =
  typeof setImmediate === "function"
    ? () => new Promise<void>((resolve) => void setImmediate(resolve))
    : undefined;

type Drain = (body: ReadableStream<Uint8Array>, signal: AbortSignal) => void;

/**
 * Reads on, unawaited, for the end of a stream whose message has arrived, and returns what stops it.
 * Cancelling a stream that hasn't ended closes its HTTP/1.1 connection, and the next request pays
 * for TCP and TLS again.
 */
function drainStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): () => void {
  const reader = body.getReader();
  // The stream is being dropped; a failed cancel changes nothing.
  const cancel = () => void reader.cancel().catch(() => {});
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(DRAIN_MS)]);
  async function read() {
    for (let left = DRAIN_BYTES; left >= 0;) {
      const { done, value } = await abortable(reader.read(), bounded);
      if (done) return;
      left -= value.byteLength;
    }
  }
  // The caller has its message; a stream that fails after it changes nothing.
  read()
    .catch(() => {})
    .finally(cancel);
  return cancel;
}

interface JsonRpcResponse {
  id?: unknown;
  result?: unknown;
  error?: unknown;
}

interface ByteBudget {
  left: number;
}

async function readMessage(
  response: Response,
  id: number,
  budget: ByteBudget,
  signal: AbortSignal,
  drain: Drain,
): Promise<JsonRpcResponse> {
  const type = response.headers.get("content-type") ?? "";
  const message = type.toLowerCase().includes("text/event-stream")
    ? await readEventStream(response.body, id, budget, signal, drain)
    : matchingMessage(await readBody(response.body, budget, signal), id);
  if (message) return message;
  throw new McpFetchError(
    `The server sent no JSON-RPC response for request ${id}.`,
    "invalid-response",
  );
}

/** Settles with `promise`, or rejects with the signal's reason once it aborts, whether or not `fetch` honours it. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/**
 * Yields the body's chunks, failing once they pass what is left of `maxBytes`. `onLeave` takes the
 * body of a consumer that stops before its end.
 */
async function* chunks(
  body: Response["body"],
  budget: ByteBudget,
  signal?: AbortSignal,
  onLeave?: (body: ReadableStream<Uint8Array>) => void,
) {
  if (!body) return;
  const reader = body.getReader();
  let leave: typeof onLeave;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await (signal ? abortable(reader.read(), signal) : reader.read());
      if (done) return;
      budget.left -= value.byteLength;
      if (budget.left < 0)
        throw new McpFetchError(
          "The server's responses passed `maxBytes` before tools/list ended.",
          "too-large",
        );
      leave = onLeave;
      yield value;
      leave = undefined;
    }
  } finally {
    // The stream is being dropped; a failed cancel changes nothing.
    if (!leave) void reader.cancel().catch(() => {});
    reader.releaseLock();
    leave?.(body);
  }
}

export async function readBody(
  body: Response["body"],
  budget: ByteBudget,
  signal?: AbortSignal,
): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of chunks(body, budget, signal))
    text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

function matchingMessage(text: string, id: number): JsonRpcResponse | undefined {
  const parsed = parseJson(text);
  for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
    if (isRecord(message) && message.id === id && !("method" in message)) return message;
  }
}

async function readEventStream(
  body: Response["body"],
  id: number,
  budget: ByteBudget,
  signal: AbortSignal,
  drain: Drain,
) {
  const decoder = new TextDecoder();
  let line = "";
  let afterCR = false;
  let data: string[] = [];
  for await (const chunk of chunks(body, budget, signal, (rest) => drain(rest, signal))) {
    let text = decoder.decode(chunk, { stream: true });
    // An empty chunk must not make the next one forget the \r before it.
    if (!text) continue;
    const cutCRLF = afterCR && text.startsWith("\n");
    afterCR = text.endsWith("\r");
    if (cutCRLF) text = text.slice(1);
    let start = 0;
    // Searching for line ends is several times faster than walking a body of some MB by character.
    for (const end of text.matchAll(/\r\n?|\n/g)) {
      line += text.slice(start, end.index);
      start = end.index + end[0].length;
      if (!line && data.length) {
        const message = matchingMessage(data.join("\n"), id);
        if (message) return message;
        data = [];
      } else if (line === "data" || line.startsWith("data:")) {
        data.push(line.slice(5).replace(/^ /, ""));
      }
      line = "";
    }
    line += text.slice(start);
  }
}
