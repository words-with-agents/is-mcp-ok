import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import pkg from "../package.json" with { type: "json" };
import type { AddressInfo } from "node:net";
import { afterEach, expect, test } from "vite-plus/test";
import { createRequester } from "../src/fetch.ts";
import { fetchMcpSession, fetchMcpToolList, McpFetchError } from "../src/index.ts";

type Handler = (
  message: { method: string; id?: number; params?: any },
  request: IncomingMessage,
  response: ServerResponse,
) => void;

const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});

async function serve(handler: Handler): Promise<string> {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => handler(JSON.parse(body || "{}"), request, response));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

function json(response: ServerResponse, id: number | undefined, result: unknown, headers = {}) {
  response.writeHead(200, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
}

function sse(response: ServerResponse, id: number | undefined, result: unknown) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(
    `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress" })}\n\n`,
  );
  response.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`);
}

const initialize = {
  protocolVersion: "2025-06-18",
  serverInfo: { name: "docs", version: "1.0.0" },
  instructions: "Search the docs.",
};

test("reads initialize and every tools/list page over JSON and SSE with the session id", async () => {
  const seen: { method: string; session?: string; version?: string; cursor?: string }[] = [];
  const url = await serve((message, request, response) => {
    seen.push({
      method: request.method === "DELETE" ? "DELETE" : message.method,
      session: request.headers["mcp-session-id"] as string | undefined,
      version: request.headers["mcp-protocol-version"] as string | undefined,
      cursor: message.params?.cursor,
    });
    if (request.method === "DELETE") return void response.writeHead(204).end();
    if (message.method === "initialize")
      return json(response, message.id, initialize, { "mcp-session-id": "session-1" });
    if (message.method === "notifications/initialized") {
      response.writeHead(202);
      return response.end();
    }
    if (!message.params?.cursor)
      return json(response, message.id, { tools: [{ name: "search" }], nextCursor: "page-2" });
    return sse(response, message.id, { tools: [{ name: "fetch" }] });
  });

  const list = await fetchMcpToolList(url);

  expect(list).toEqual({ initialize, tools: [{ name: "search" }, { name: "fetch" }] });
  expect(seen).toEqual([
    { method: "initialize", session: undefined, version: undefined, cursor: undefined },
    {
      method: "notifications/initialized",
      session: "session-1",
      version: "2025-06-18",
      cursor: undefined,
    },
    { method: "tools/list", session: "session-1", version: "2025-06-18", cursor: undefined },
    { method: "tools/list", session: "session-1", version: "2025-06-18", cursor: "page-2" },
    { method: "DELETE", session: "session-1", version: "2025-06-18", cursor: undefined },
  ]);
});

test("reports a 401 with a hint, the status and its WWW-Authenticate header", async () => {
  const challenge =
    'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"';
  const url = await serve((_message, _request, response) => {
    response.writeHead(401, { "www-authenticate": challenge });
    response.end();
  });
  const error = await fetchMcpToolList(url, { headers: { authorization: "Bearer x" } }).catch(
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(McpFetchError);
  expect(error).toMatchObject({ reason: "http", status: 401, wwwAuthenticate: challenge });
  expect((error as Error).message).toContain("needs authorization");
});

test("returns the matching SSE result without waiting for the connection to close", async () => {
  let canceled = false;
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json({ id: message.id, result: initialize });
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of [
            'data: {"id":99,"result":{}}\r\n\r\n',
            `data: {"jsonrpc":"2.0","id":${message.id},"method":"ping"}\r\n\r\n`,
            `data: {"jsonrpc":"2.0",\r`,
            `\ndata: "id":${message.id},"result":{"tools":[{"name":"café"}]}}\r\n\r\n`,
          ])
            controller.enqueue(encoder.encode(chunk));
        },
        cancel() {
          canceled = true;
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  await expect(fetchMcpToolList("https://example.test/mcp", { fetch })).resolves.toMatchObject({
    tools: [{ name: "café" }],
  });
  expect(canceled).toBe(true);
}, 1_000);

/** Answers `tools/list` with the chunks `events` makes for its request id, and everything else as JSON. */
function eventStream(events: (id: number) => Uint8Array[]): typeof globalThis.fetch {
  return async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: initialize });
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of events(message.id)) controller.enqueue(chunk);
          controller.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
}

test.each([
  ["LF", "\n"],
  ["CR", "\r"],
  ["CRLF", "\r\n"],
])("reads an SSE answer with %s line ends cut at any byte", async (_name, end) => {
  const events = (id: number) =>
    new TextEncoder().encode(
      [
        "\uFEFFdata",
        `data: {"id":${id},"method":"ping"}`,
        "",
        ": keep-alive",
        "",
        "event: message",
        `data: {"jsonrpc":"2.0","id":${id},`,
        'data:"result":{"tools":[{"name":"café 😀"}]}}',
        "",
        `data: {"id":${id},"result":{"tools":[{"name":"late"}]}}`,
        "",
        "",
      ].join(end),
    );
  const read = (cut: (bytes: Uint8Array) => Uint8Array[]) =>
    fetchMcpToolList("https://example.test/mcp", { fetch: eventStream((id) => cut(events(id))) });
  const expected = { tools: [{ name: "café 😀" }] };
  // The request id has one digit on every read, so each body has this length.
  for (let at = 0; at <= events(2).length; at++)
    await expect(
      read((bytes) => [bytes.slice(0, at), new Uint8Array(), bytes.slice(at)]),
      `cut at byte ${at}`,
    ).resolves.toMatchObject(expected);
  await expect(
    read((bytes) => Array.from(bytes, (byte) => Uint8Array.of(byte))),
  ).resolves.toMatchObject(expected);
});

test("does not walk a long SSE line one character at a time", async () => {
  const description = "x".repeat(100_000);
  const fetch = eventStream((id) => [
    new TextEncoder().encode(
      `data: ${JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [{ name: "a", description }] } })}\n\n`,
    ),
  ]);
  const iterate = String.prototype[Symbol.iterator];
  let walked = 0;
  String.prototype[Symbol.iterator] = function (this: string) {
    walked += this.length;
    return iterate.call(this);
  };
  try {
    await fetchMcpToolList("https://example.test/mcp", { fetch });
  } finally {
    String.prototype[Symbol.iterator] = iterate;
  }
  expect(walked).toBeLessThan(10_000);
});

test("reports a redirect without enabling automatic forwarding", async () => {
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    expect(init?.redirect).toBe("manual");
    return Response.redirect("https://other.example.test/mcp", 307);
  };
  await expect(fetchMcpToolList("https://example.test/mcp", { fetch })).rejects.toThrow(
    "redirects are not followed",
  );
});

test("rejects redirects without forwarding MCP headers", async () => {
  let forwarded = false;
  const other = await serve((_message, _request, response) => {
    forwarded = true;
    response.writeHead(403).end();
  });
  const url = await serve((_message, _request, response) => {
    response.writeHead(307, { location: other }).end();
  });
  await expect(fetchMcpToolList(url, { headers: { "X-API-Key": "test-token" } })).rejects.toThrow(
    "redirect",
  );
  expect(forwarded).toBe(false);
});

test("rejects malformed tools and terminates the assigned session on failure", async () => {
  const terminated: Array<[unknown, unknown]> = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    if (init?.method === "DELETE") {
      const headers = new Headers(init.headers);
      terminated.push([headers.get("mcp-session-id"), headers.get("mcp-protocol-version")]);
      return new Response(null, { status: 405 });
    }
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json(
        { id: message.id, result: initialize },
        { headers: { "mcp-session-id": "session-1" } },
      );
    return Response.json({ id: message.id, result: { tools: [{ description: "Search" }] } });
  };
  await expect(fetchMcpToolList("https://example.test/mcp", { fetch })).rejects.toThrow("tools[0]");
  expect(terminated).toEqual([["session-1", "2025-06-18"]]);
});

test("sends the given headers", async () => {
  let authorization: string | undefined;
  const url = await serve((message, request, response) => {
    authorization ??= request.headers.authorization;
    if (message.method === "notifications/initialized") {
      response.writeHead(202);
      return response.end();
    }
    json(response, message.id, message.method === "initialize" ? initialize : { tools: [] });
  });
  await fetchMcpToolList(url, { headers: { authorization: "Bearer token" } });
  expect(authorization).toBe("Bearer token");
});

test("reports a JSON-RPC error after a server request with the same id", async () => {
  const url = await serve((message, _request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify([
        { jsonrpc: "2.0", id: message.id, method: "ping" },
        { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Nope" } },
      ]),
    );
  });
  await expect(fetchMcpToolList(url)).rejects.toThrow("initialize returned JSON-RPC error -32601.");
});

/** A server that answers `initialize`, then `tools/list` with whatever `page` returns. */
function toolsServer(
  page: (cursor: string | undefined, response: ServerResponse, id?: number) => void,
) {
  return serve((message, request, response) => {
    if (request.method === "DELETE") return void response.writeHead(204).end();
    if (message.method === "initialize") return json(response, message.id, initialize);
    if (message.method === "notifications/initialized") return void response.writeHead(202).end();
    page(message.params?.cursor, response, message.id);
  });
}

test("names is-mcp-ok in initialize unless given another clientInfo", async () => {
  const seen: unknown[] = [];
  const url = await serve((message, _request, response) => {
    if (message.method === "initialize") seen.push(message.params.clientInfo);
    if (message.method === "notifications/initialized") return void response.writeHead(202).end();
    json(response, message.id, message.method === "initialize" ? initialize : { tools: [] });
  });
  await fetchMcpToolList(url);
  await fetchMcpToolList(url, { clientInfo: { name: "checker", version: "1.0.0" } });
  expect(seen).toEqual([
    { name: "is-mcp-ok", version: pkg.version },
    { name: "checker", version: "1.0.0" },
  ]);
});

test("sends an empty cursor unchanged and stops only when the cursor is absent", async () => {
  const url = await toolsServer((cursor, response, id) => {
    if (cursor === undefined) return json(response, id, { tools: [], nextCursor: "" });
    json(response, id, { tools: [{ name: "last" }] });
  });
  expect((await fetchMcpToolList(url)).tools).toEqual([{ name: "last" }]);
});

test("rejects a malformed cursor instead of returning a partial list", async () => {
  const url = await toolsServer((cursor, response, id) => {
    json(response, id, {
      tools: [{ name: "search" }],
      nextCursor: cursor === undefined ? "n" : 123,
    });
  });
  await expect(fetchMcpToolList(url)).rejects.toMatchObject({ reason: "invalid-response" });
});

test("stops a cursor cycle before requesting a page twice", async () => {
  const seen: (string | undefined)[] = [];
  const url = await toolsServer((cursor, response, id) => {
    seen.push(cursor);
    json(response, id, { tools: [], nextCursor: cursor === "a" ? "b" : "a" });
  });
  await expect(fetchMcpToolList(url)).rejects.toMatchObject({ reason: "invalid-response" });
  expect(seen).toEqual([undefined, "a", "b"]);
});

test("stops after maxPages tools/list pages, 40 by default", async () => {
  let pages = 0;
  const url = await toolsServer((cursor, response, id) => {
    pages++;
    json(response, id, { tools: [{ name: `tool-${cursor ?? 0}` }], nextCursor: String(pages) });
  });
  await expect(fetchMcpToolList(url)).rejects.toThrow(
    "The server's tools/list kept paginating past 40 pages; raise `maxPages` to read more.",
  );
  expect(pages).toBe(40);
  pages = 0;
  await expect(fetchMcpToolList(url, { maxPages: 3 })).rejects.toThrow("past 3 pages");
  expect(pages).toBe(3);
});

test("stops reading once the responses pass maxBytes, over JSON and SSE", async () => {
  const tools = Array.from({ length: 200 }, (_, index) => ({ name: `tool_${index}` }));
  const jsonUrl = await toolsServer((_cursor, response, id) => json(response, id, { tools }));
  const sseUrl = await toolsServer((_cursor, response, id) => sse(response, id, { tools }));
  for (const url of [jsonUrl, sseUrl]) {
    await expect(fetchMcpToolList(url, { maxBytes: 2_000 })).rejects.toThrow(
      new McpFetchError(
        "The server's responses passed `maxBytes` before tools/list ended.",
        "too-large",
      ),
    );
    expect((await fetchMcpToolList(url, { maxBytes: 100_000 })).tools).toHaveLength(200);
  }
});

test("gives up at the deadline even when every request is within its timeout", async () => {
  let pages = 0;
  const url = await toolsServer((_cursor, response, id) => {
    pages++;
    setTimeout(() => json(response, id, { tools: [], nextCursor: String(pages) }), 60);
  });
  await expect(fetchMcpToolList(url, { deadline: 250, timeout: 1_000 })).rejects.toThrow(
    /tools\/list was still running at the 250 ms deadline for the whole read\./,
  );
  expect(pages).toBeLessThan(10);
});

test("hands a stalled closing DELETE to waitUntil, keeping its full timeout", async () => {
  let deletes = 0;
  const url = await serve((message, request, response) => {
    if (request.method === "DELETE") return void deletes++;
    if (message.method === "notifications/initialized") return void response.writeHead(202).end();
    json(
      response,
      message.id,
      message.method === "initialize" ? initialize : { tools: [] },
      message.method === "initialize" ? { "mcp-session-id": "session-1" } : {},
    );
  });
  let closing: Promise<void> | undefined;
  const list = await fetchMcpToolList(url, {
    timeout: 1_000,
    waitUntil: (promise) => (closing = promise),
  });
  expect(list.tools).toEqual([]);
  let settled = false;
  void closing?.then(() => (settled = true));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect({ deletes, settled }).toEqual({ deletes: 1, settled: false });
  await expect(closing).resolves.toBeUndefined();
});

test("reports a request that outlives its timeout", async () => {
  const url = await toolsServer(() => {});
  await expect(fetchMcpToolList(url, { timeout: 100 })).rejects.toThrow(
    "tools/list got no complete response within 100 ms.",
  );
});

test("rethrows the caller's abort reason", async () => {
  const url = await toolsServer(() => {});
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("cancelled")), 50);
  await expect(fetchMcpToolList(url, { signal: controller.signal })).rejects.toThrow("cancelled");
});

const sampleTools = [
  { name: "search", annotations: { readOnlyHint: true } },
  { name: "fetch_page", annotations: { readOnlyHint: true } },
  { name: "broken", annotations: { readOnlyHint: true } },
  { name: "delete_page", annotations: { readOnlyHint: false, destructiveHint: true } },
  { name: "unannotated" },
  { name: "stringly", annotations: { readOnlyHint: "true" } },
];

test("fetchMcpSession calls only listed read-only tools, in the same session, and names the rest", async () => {
  const seen: { method: string; session?: string; params?: unknown }[] = [];
  const url = await serve((message, request, response) => {
    seen.push({
      method: request.method === "DELETE" ? "DELETE" : message.method,
      session: request.headers["mcp-session-id"] as string | undefined,
      ...(message.method === "tools/call" ? { params: message.params } : {}),
    });
    if (request.method === "DELETE") return void response.writeHead(204).end();
    if (message.method === "initialize")
      return json(response, message.id, initialize, { "mcp-session-id": "session-1" });
    if (message.method === "notifications/initialized") return void response.writeHead(202).end();
    if (message.method === "tools/list") return json(response, message.id, { tools: sampleTools });
    if (message.params.name === "broken") {
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32603, message: "private backend detail" },
        }),
      );
    }
    return sse(response, message.id, {
      content: [{ type: "text", text: `answer for ${message.params.name}` }],
    });
  });

  const { session, refused } = await fetchMcpSession(url, {
    calls: [
      { name: "search", arguments: { query: "x" } },
      { name: "delete_page", arguments: { id: "1" } },
      { name: "fetch_page" },
      { name: "missing" },
      { name: "unannotated" },
      { name: "stringly" },
      { name: "broken" },
      { name: "search", arguments: { query: "y" } },
    ],
  });

  expect(session.initialize).toEqual(initialize);
  expect(session.tools).toEqual(sampleTools);
  expect(session.calls).toEqual([
    {
      name: "search",
      arguments: { query: "x" },
      result: { content: [{ type: "text", text: "answer for search" }] },
    },
    {
      name: "fetch_page",
      arguments: {},
      result: { content: [{ type: "text", text: "answer for fetch_page" }] },
    },
    {
      name: "search",
      arguments: { query: "y" },
      result: { content: [{ type: "text", text: "answer for search" }] },
    },
  ]);
  expect(refused).toEqual([
    { name: "delete_page", reason: "not-read-only" },
    { name: "missing", reason: "not-listed" },
    { name: "unannotated", reason: "not-read-only" },
    { name: "stringly", reason: "not-read-only" },
    { name: "broken", reason: "failed", error: "invalid-response" },
  ]);
  expect(JSON.stringify(refused)).not.toContain("private backend detail");
  const calls = seen.filter((request) => request.method === "tools/call");
  expect(calls.map((call) => call.params)).toEqual([
    { name: "search", arguments: { query: "x" } },
    { name: "fetch_page", arguments: {} },
    { name: "broken", arguments: {} },
    { name: "search", arguments: { query: "y" } },
  ]);
  expect(calls.every((call) => call.session === "session-1")).toBe(true);
  expect(seen.at(-1)).toMatchObject({ method: "DELETE", session: "session-1" });
});

test("fetchMcpSession refuses a name listed twice unless every entry is read-only", async () => {
  const called: string[] = [];
  const tools = [
    { name: "delete_all", annotations: { readOnlyHint: false } },
    { name: "delete_all", annotations: { readOnlyHint: true } },
    { name: "search", annotations: { readOnlyHint: true } },
    { name: "search", annotations: { readOnlyHint: true } },
  ];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: initialize });
    if (message.method === "tools/list")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: { tools } });
    called.push(message.params.name);
    return Response.json({ jsonrpc: "2.0", id: message.id, result: { content: [] } });
  };

  const { refused } = await fetchMcpSession("https://example.test/mcp", {
    fetch,
    calls: [{ name: "delete_all" }, { name: "search" }],
  });

  expect(refused).toEqual([{ name: "delete_all", reason: "not-read-only" }]);
  expect(called).toEqual(["search"]);
});

test("fetchMcpSession names an HTTP failure or a malformed result and keeps calling", async () => {
  const methods: string[] = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    methods.push(message.params?.name ?? message.method);
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: initialize });
    if (message.method === "tools/list")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: { tools: sampleTools } });
    if (message.params.name === "broken") return new Response("oops", { status: 502 });
    if (message.params.name === "fetch_page")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: { content: "not a list" } });
    return Response.json({ jsonrpc: "2.0", id: message.id, result: { structuredContent: {} } });
  };

  const { session, refused } = await fetchMcpSession("https://example.test/mcp", {
    fetch,
    calls: [{ name: "broken" }, { name: "fetch_page" }, { name: "search" }],
  });

  expect(refused).toEqual([
    { name: "broken", reason: "failed", error: "http", status: 502 },
    { name: "fetch_page", reason: "failed", error: "invalid-response" },
  ]);
  expect(session.calls).toEqual([
    { name: "search", arguments: {}, result: { structuredContent: {} } },
  ]);
  expect(methods).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
    "broken",
    "fetch_page",
    "search",
  ]);
});

test("fetchMcpSession fails like fetchMcpToolList when the list can't be read", async () => {
  const url = await serve((_message, _request, response) => void response.writeHead(401).end());
  await expect(fetchMcpSession(url, { calls: [{ name: "search" }] })).rejects.toMatchObject({
    reason: "http",
    status: 401,
  });
  await expect(fetchMcpSession("ftp://example.test", { calls: [] })).rejects.toMatchObject({
    reason: "invalid-url",
  });
});

test("fetchMcpSession does not dispatch later calls after exhausting the response budget", async () => {
  const called: string[] = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    const respond = (result: unknown) => Response.json({ jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") return respond(initialize);
    if (message.method === "tools/list") return respond({ tools: sampleTools });
    called.push(message.params.name);
    return respond({
      content: [{ type: "text", text: message.params.name === "search" ? "x".repeat(4096) : "ok" }],
    });
  };
  const { refused } = await fetchMcpSession("https://example.test/mcp", {
    fetch,
    maxBytes: 2048,
    calls: [{ name: "search" }, { name: "fetch_page" }],
  });
  expect(called).toEqual(["search"]);
  expect(refused).toEqual([
    { name: "search", reason: "failed", error: "too-large" },
    { name: "fetch_page", reason: "budget-exhausted" },
  ]);
});

test("replaces default Accept and Content-Type headers case-insensitively", async () => {
  const seen: Array<{ accept: string | null; contentType: string | null }> = [];
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const headers = new Headers(init?.headers);
    seen.push({ accept: headers.get("accept"), contentType: headers.get("content-type") });
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    return Response.json({
      jsonrpc: "2.0",
      id: message.id,
      result: message.method === "initialize" ? initialize : { tools: [] },
    });
  };
  await fetchMcpToolList("https://example.test/mcp", {
    fetch,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
  expect(seen[0]).toEqual({
    accept: "application/json",
    contentType: "application/json; charset=utf-8",
  });
});

test("aborts a stalled response stream at timeout even when custom fetch ignores signal", async () => {
  let canceled = false;
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (message.method === "initialize")
      return Response.json({ jsonrpc: "2.0", id: message.id, result: initialize });
    return new Response(
      new ReadableStream({
        start() {},
        cancel() {
          canceled = true;
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  await expect(
    fetchMcpToolList("https://example.test/mcp", { fetch, timeout: 40, deadline: 500 }),
  ).rejects.toThrow("tools/list got no complete response within 40 ms.");
  expect(canceled).toBe(true);
}, 1_000);

test("handles cancellation that errors the response before the first read", async () => {
  const controller = new AbortController();
  const reason = new Error("cancelled");
  const fetch: typeof globalThis.fetch = async () => {
    const body = new ReadableStream({
      start(stream) {
        controller.abort(reason);
        stream.error(controller.signal.reason);
      },
    });
    return new Response(body);
  };
  await expect(
    fetchMcpToolList("https://example.test/mcp", { fetch, signal: controller.signal }),
  ).rejects.toBe(reason);
});

test("reuses connections when a server ends each stream after its message", async () => {
  let previous: ServerResponse | undefined;
  const url = await serve((message, _request, response) => {
    const answer = () => {
      if (message.id === undefined) {
        response.writeHead(202, { "content-type": "application/json" });
        response.write("null");
      } else {
        const result =
          message.method === "initialize"
            ? initialize
            : message.method === "tools/list"
              ? { tools: [{ name: "search", annotations: { readOnlyHint: true } }] }
              : { content: [] };
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n\n`);
      }
      previous = response;
    };
    // The end of one stream always reaches the client between its message and the next answer.
    if (!previous) return answer();
    previous.end();
    setTimeout(answer, 40);
  });
  let connections = 0;
  servers.at(-1)!.on("connection", () => connections++);

  const { session } = await fetchMcpSession(url, {
    calls: Array.from({ length: 6 }, () => ({ name: "search" })),
  });

  expect(session.calls).toHaveLength(6);
  expect(connections).toBe(2);
});

test.each([
  ["JSON", json],
  ["SSE", sse],
])("sends every request of a read on one connection (%s)", async (_, answer) => {
  const url = await serve((message, _request, response) => {
    if (message.id === undefined) return void response.writeHead(202).end();
    if (message.method === "initialize") return answer(response, message.id, initialize);
    if (message.method === "tools/list")
      return answer(response, message.id, {
        tools: [{ name: "search", annotations: { readOnlyHint: true } }],
      });
    // A failed call must not cost the next one a connection either.
    response.writeHead(500).end();
  });
  let connections = 0;
  servers.at(-1)!.on("connection", () => connections++);

  const { refused } = await fetchMcpSession(url, {
    calls: Array.from({ length: 6 }, () => ({ name: "search" })),
  });

  expect(refused).toHaveLength(6);
  expect(connections).toBe(1);
});

test("sends nothing more when the caller aborts as an answer ends", async () => {
  const reason = new Error("cancelled");
  const controller = new AbortController();
  const methods: string[] = [];
  const url = await serve((message, _request, response) => {
    methods.push(message.method);
    json(response, message.id, initialize);
  });
  const fetch: typeof globalThis.fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    const response = await globalThis.fetch(input, init);
    const body = await response.text();
    queueMicrotask(() => setImmediate(() => controller.abort(reason)));
    return new Response(body, response);
  };

  await expect(fetchMcpToolList(url, { fetch, signal: controller.signal })).rejects.toBe(reason);
  expect(methods).toEqual(["initialize"]);
});

/** A server whose streams go on after their message as `pull` says. `open` holds the ones not cancelled. */
function openStreams(pull?: (controller: ReadableStreamDefaultController<Uint8Array>) => void) {
  const open = new Set<number>();
  let most = 0;
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    const message = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 });
    const result =
      message.method === "initialize" ? initialize : { tools: [], nextCursor: String(message.id) };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        open.add(message.id);
        most = Math.max(most, open.size);
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n\n`,
          ),
        );
      },
      pull,
      cancel: () => void open.delete(message.id),
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  return { fetch, open, most: () => most };
}

const endpoint = new URL("https://example.test/mcp");
const macrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("holds one stream that never ends at a time, and none after the read", async () => {
  const { fetch, open, most } = openStreams();
  await expect(fetchMcpToolList(endpoint, { fetch, maxPages: 12 })).rejects.toMatchObject({
    reason: "too-many-pages",
  });
  expect(open.size).toBe(0);
  // The one read on, and the one whose message is being read.
  expect(most()).toBe(2);
});

test("cancels a stream that never ends when no other answer follows it", async () => {
  const { fetch, open } = openStreams();
  await createRequester(endpoint, { fetch }).request("ping", undefined, () => {});
  expect(open.size).toBe(1);
  await expect.poll(() => open.size, { timeout: 2_000 }).toBe(0);
});

test("cancels the stream it reads on when the caller aborts", async () => {
  const { fetch, open } = openStreams();
  const controller = new AbortController();
  const requester = createRequester(endpoint, { fetch, signal: controller.signal });
  await requester.request("ping", undefined, () => {});
  expect(open.size).toBe(1);
  controller.abort(new Error("cancelled"));
  await macrotask();
  expect(open.size).toBe(0);
});

test("stops reading on after 16 KiB, outside the caller's byte budget", async () => {
  let sent = 0;
  const { fetch, open } = openStreams((controller) => {
    sent++;
    controller.enqueue(new Uint8Array(1024));
  });
  const requester = createRequester(endpoint, { fetch, maxBytes: 4096 });
  await requester.request("ping", undefined, () => {});
  await expect.poll(() => open.size, { timeout: 2_000 }).toBe(0);
  expect(sent).toBeLessThan(20);
  expect(requester.hasBudget()).toBe(true);
});

test("ignores a stream that fails after its message", async () => {
  const { fetch } = openStreams((controller) => controller.error(new Error("reset")));
  await createRequester(endpoint, { fetch }).request("ping", undefined, () => {});
  // An unhandled rejection fails the run.
  await macrotask();
});
