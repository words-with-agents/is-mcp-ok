import { afterEach, expect, test, vi } from "vite-plus/test";
import { createInspectorClient, openCatalog } from "../app/lib/inspector.ts";

const origin = "http://127.0.0.1:5173";
const descriptor = "/app/__devtools/__connection.json";
const signal = new AbortController().signal;
function readOnly(name: string) {
  return { name, annotations: { readOnlyHint: true } };
}
const initialize = {
  serverInfo: { name: "Greeter", version: "2.0", description: "Local example" },
  capabilities: { tools: {}, prompts: {}, resources: {} },
  protocolVersion: "2025-06-18",
  instructions: "Greet by name.",
};

interface RequestDetails {
  request: Request;
  method: string;
  params: Record<string, unknown>;
  id: number;
}

function serve(
  mcp?: unknown,
  reply?: (details: RequestDetails) => Response | Promise<Response> | undefined,
) {
  const calls: RequestDetails[] = [];
  vi.stubGlobal("location", new URL(origin));
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const request = new Request(input, init);
    const message =
      typeof init.body === "string" ? JSON.parse(init.body) : { method: request.method };
    const details = { request, ...message };
    calls.push(details);
    if (request.method === "GET") return Response.json({ mcp });
    const answer = reply?.(details);
    if (answer) return answer;
    if (message.method === "initialize")
      return Response.json(
        { id: message.id, result: initialize },
        { headers: { "mcp-session-id": "session" } },
      );
    if (message.id) return Response.json({ id: message.id, result: {} });
    return new Response(null, { status: 202 });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a persistent client negotiates once, pages through mixed JSON and SSE and calls only on request", async () => {
  const calls = serve(undefined, ({ id, method, params }) => {
    if (method === "tools/list")
      return params.cursor
        ? new Response(
            `data: ${JSON.stringify({ id, result: { tools: [{ name: "second" }] } })}\n\n`,
            { headers: { "content-type": "text/event-stream" } },
          )
        : Response.json({ id, result: { tools: [readOnly("first")], nextCursor: "page2" } });
    if (method === "resources/list")
      return Response.json({ id, result: { resources: [{ uri: "skill://local/README.md" }] } });
    if (method === "resources/templates/list")
      return Response.json({
        id,
        result: { resourceTemplates: [{ uriTemplate: "file:///{name}" }] },
      });
    if (method === "prompts/list")
      return Response.json({ id, result: { prompts: [{ name: "welcome" }] } });
    if (method === "tools/call")
      return Response.json({ id, result: { content: [{ type: "text", text: "Hello" }] } });
  });
  const client = createInspectorClient("/project/mcp", "/app/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  expect(client.connections[0]?.server).toMatchObject({
    ...initialize.serverInfo,
    protocolVersion: initialize.protocolVersion,
    instructions: initialize.instructions,
    capabilities: { tools: true, prompts: true, resources: true },
  });
  expect(calls.map((c) => c.method)).toEqual(["initialize", "GET", "notifications/initialized"]);
  const id = "app";
  expect(await client.list({ id, kind: "tools" }, signal)).toEqual([
    readOnly("first"),
    { name: "second" },
  ]);
  expect(await client.list({ id, kind: "resources" }, signal)).toEqual([
    { uri: "skill://local/README.md" },
  ]);
  expect(await client.list({ id, kind: "resource-templates" }, signal)).toEqual([
    { uriTemplate: "file:///{name}" },
  ]);
  expect(await client.list({ id, kind: "prompts" }, signal)).toEqual([{ name: "welcome" }]);
  expect(
    (await client.call!({ id, tool: "first", arguments: { name: "Vite" } }, signal)).result,
  ).toEqual({ content: [{ type: "text", text: "Hello" }] });
  await client.prompt!({ id, name: "welcome", arguments: { name: "Vite" } }, signal);
  await client.read!({ id, uri: "skill://local/README.md" }, signal);
  expect(calls.slice(-3).map(({ method, params }) => [method, params])).toEqual([
    ["tools/call", { name: "first", arguments: { name: "Vite" } }],
    ["prompts/get", { name: "welcome", arguments: { name: "Vite" } }],
    ["resources/read", { uri: "skill://local/README.md" }],
  ]);
  client.dispose();
  expect(calls.at(-1)?.method).toBe("DELETE");
  expect(calls.at(-1)?.request.keepalive).toBe(true);
  expect(calls[0]?.request.keepalive).toBe(false);
  for (const { request } of calls.slice(2)) {
    expect(request.url).toBe(origin + "/project/mcp");
    expect(request.headers.get("mcp-session-id")).toBe("session");
    expect(request.headers.get("mcp-protocol-version")).toBe(initialize.protocolVersion);
    expect(request.redirect).toBe("manual");
    expect(request.credentials).toBe("same-origin");
  }
  expect(calls.filter((c) => c.id).map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("only calls tools marked read-only across the complete current session list", async () => {
  const calls = serve(undefined, ({ id, method, params }) => {
    if (method === "tools/list")
      return Response.json({
        id,
        result: params.cursor
          ? { tools: [{ name: "duplicate" }, readOnly("safe")] }
          : {
              tools: [
                { name: "unmarked" },
                { name: "write", annotations: { readOnlyHint: false } },
                readOnly("duplicate"),
              ],
              nextCursor: "next",
            },
      });
  });
  const client = createInspectorClient("/mcp", "/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  const call = (tool: string) => client.call!({ id: "app", tool, arguments: {} }, signal);
  expect(await client.list({ id: "app", kind: "tools" }, signal)).toHaveLength(5);
  for (const name of ["unknown", "unmarked", "write", "duplicate"])
    await expect(call(name)).rejects.toThrow("read-only");
  await call("safe");
  await client.retry("app");
  await expect(call("safe")).rejects.toThrow("read-only");
  expect(
    calls.filter(({ method }) => method === "tools/call").map(({ params }) => params.name),
  ).toEqual(["safe"]);
  client.dispose();
});

test("reports each page before the last and permits no call until the list is complete", async () => {
  let broken = false;
  const calls = serve(undefined, ({ id, method, params }) => {
    if (method !== "tools/list") return;
    if (broken && params.cursor) return new Response(null, { status: 500 });
    const page = Number(params.cursor ?? 0);
    const tools = [[readOnly("safe"), readOnly("twice")], [readOnly("more")], [{ name: "twice" }]];
    return Response.json({
      id,
      result: { tools: tools[page], ...(page < 2 && { nextCursor: String(page + 1) }) },
    });
  });
  const client = createInspectorClient("/mcp", "/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  const input = { id: "app", kind: "tools" } as const;
  const call = (tool: string) => client.call!({ id: "app", tool, arguments: {} }, signal);
  const pages: unknown[][] = [];
  const refused: Promise<void>[] = [];
  const onPage = (items: unknown[]) => {
    pages.push(items);
    for (const name of ["safe", "twice"])
      refused.push(expect(call(name)).rejects.toThrow("read-only"));
  };
  const list = await client.list(input, signal, onPage);
  await Promise.all(refused);
  expect(refused).toHaveLength(4);
  expect(pages.map((items) => items.length)).toEqual([2, 3]);
  // The open tool is kept by identity.
  for (const [index, entry] of pages[1]!.entries()) expect(list[index]).toBe(entry);
  await call("safe");
  await expect(call("twice")).rejects.toThrow("read-only");

  broken = true;
  await expect(client.list(input, signal, () => {})).rejects.toThrow("HTTP 500");
  await expect(call("safe")).rejects.toThrow("read-only");

  broken = false;
  const stop = new AbortController();
  const before = calls.length;
  await expect(client.list(input, stop.signal, () => stop.abort())).rejects.toThrow(
    expect.objectContaining({ name: "AbortError" }),
  );
  expect(calls.slice(before).map(({ method }) => method)).not.toContain("tools/call");
  await expect(call("safe")).rejects.toThrow("read-only");
  await client.list(input, signal);
  await call("safe");
  client.dispose();
});

test("DevTools discovery is independent and never receives app credentials, even when the app needs a new session", async () => {
  const calls = serve({ path: "__mcp" }, ({ request, method, id }) => {
    if (request.url !== origin + "/mcp") return;
    if (!request.headers.get("authorization")) return new Response(null, { status: 401 });
    if (method === "tools/list")
      return Response.json({ id, result: { tools: [readOnly("once")] } });
    if (method === "tools/call") return new Response(null, { status: 403 });
  });
  const client = createInspectorClient("/mcp", "/app/");
  await vi.waitFor(() =>
    expect(client.connections.map((c) => c.status)).toEqual(["signed-out", "connected"]),
  );
  expect(client.connections[1]?.url).toBe(origin + "/app/__devtools/__mcp");
  expect(calls.find((c) => c.method === "GET")?.request.url).toBe(origin + descriptor);
  await client.retry("app", "temporary-token");
  expect(client.connections[0]?.status).toBe("connected");
  await client.list({ id: "app", kind: "tools" }, signal);
  await expect(
    client.call!({ id: "app", tool: "once", arguments: {} }, signal),
  ).rejects.toMatchObject({ status: 403 });
  expect(client.connections[0]?.status).toBe("signed-out");
  await client.retry("app", "different-token");
  await client.retry("devtools");
  client.dispose();
  expect(calls.filter((c) => c.method === "tools/call")).toHaveLength(1);
  expect(JSON.stringify(client.connections)).not.toContain("token");
  for (const { request } of calls.filter((c) => c.request.url !== origin + "/mcp")) {
    expect(request.headers.has("authorization")).toBe(false);
    expect(request.credentials).toBe("omit");
  }
});

test.each([
  undefined,
  { path: "//example.com/mcp" },
  { path: "../mcp" },
  { path: "/unexpected", port: 5173 },
  { path: "/app/__devtools/__mcp", port: 65536 },
  { path: "__mcp" },
])("ignores absent, untrusted or duplicate MCP descriptors %j", async (mcp) => {
  const calls = serve(mcp);
  const client = createInspectorClient("/app/__devtools/__mcp", "/app/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  expect(client.connections).toHaveLength(1);
  expect(calls.filter((c) => c.method === "initialize")).toHaveLength(1);
  client.dispose();
});

test("an advertised loopback sidecar uses its own port", async () => {
  serve({ path: "/__mcp", port: 9833 });
  const client = createInspectorClient("/mcp", "/app/");
  await vi.waitFor(() => expect(client.connections[1]?.status).toBe("connected"));
  expect(client.connections[1]?.url).toBe("http://127.0.0.1:9833/__mcp");
  client.dispose();
});

test("refuses off-origin apps and does not send bearer credentials over insecure HTTP", async () => {
  const calls = serve({ path: "__mcp" });
  expect(() => createInspectorClient("https://external.test/mcp", "/")).toThrow("origin");
  vi.stubGlobal("location", new URL("http://dev.test"));
  const client = createInspectorClient("/mcp", "/app/");
  expect(client.canAuthenticate).toBe(false);
  await vi.waitFor(() => expect(client.connections[1]?.status).toBe("connected"));
  await client.retry("app", "ignored-token");
  await client.retry("devtools", "ignored-token");
  expect(calls.every(({ request }) => !request.headers.has("authorization"))).toBe(true);
  client.dispose();
});

test("an unsupported templates method does not hide resources or mask other failures", async () => {
  serve(undefined, ({ id, method }) => {
    if (method.endsWith("/list"))
      return Response.json({ id, error: { code: -32601, message: "private text" } });
  });
  const client = createInspectorClient("/mcp", "/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  await expect(client.list({ id: "app", kind: "resource-templates" }, signal)).resolves.toEqual([]);
  await expect(client.list({ id: "app", kind: "tools" }, signal)).rejects.toThrow(
    "tools/list returned JSON-RPC error -32601.",
  );
  client.dispose();
});

test("an interrupted call stops immediately and leaves the connection usable", async () => {
  const calls = serve(undefined, ({ request, method, id }) => {
    if (method === "tools/list")
      return Response.json({ id, result: { tools: [readOnly("wait")] } });
    if (method === "tools/call")
      return new Promise<Response>((_, reject) => {
        request.signal.addEventListener("abort", () => reject(request.signal.reason));
      });
  });
  const client = createInspectorClient("/mcp", "/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("connected"));
  await client.list({ id: "app", kind: "tools" }, signal);
  const action = new AbortController();
  const result = client.call!({ id: "app", tool: "wait", arguments: {} }, action.signal);
  action.abort();
  await expect(result).rejects.toBe(action.signal.reason);
  expect(client.connections[0]?.status).toBe("connected");
  expect(calls.filter(({ method }) => method === "tools/call")).toHaveLength(1);
  client.dispose();
});

test("a missing endpoint is retryable without recreating the inspector", async () => {
  let online = false;
  serve(undefined, () => (online ? undefined : new Response(null, { status: 404 })));
  const client = createInspectorClient("/mcp", "/");
  await vi.waitFor(() => expect(client.connections[0]?.status).toBe("failed"));
  online = true;
  await client.retry("app");
  expect(client.connections[0]?.status).toBe("connected");
  expect(client.connections[0]?.secondary).toBeUndefined();
  client.dispose();
});

test("the public catalog omits credentials, skips discovery and refuses unmarked calls", async () => {
  const calls = serve(undefined, ({ id, method }) =>
    method === "tools/list"
      ? Response.json({ id, result: { tools: [{ name: "write" }] } })
      : undefined,
  );
  const session = openCatalog("https://example.org/mcp?key=private");
  await session.initialize();
  const { client } = session;
  expect(client.drafts).toBeUndefined();
  await client.list({ id: "public", kind: "tools" }, signal);
  await expect(
    client.call!({ id: "public", tool: "write", arguments: {} }, signal),
  ).rejects.toThrow("read-only");
  expect(calls.map((c) => c.method)).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
  ]);
  expect(calls.every((c) => c.request.credentials === "omit")).toBe(true);
  session.dispose();
});

test("the public catalog reports a request the server failed, not one the visitor canceled", async () => {
  serve(undefined, ({ id, method }) => {
    if (method === "tools/list") return new Response(null, { status: 500 });
    if (method === "resources/templates/list")
      return Response.json({ id, error: { code: -32601, message: "Method not found" } });
  });
  const session = openCatalog("https://example.org/mcp");
  await session.initialize();
  await session.client.list({ id: "public", kind: "resource-templates" }, signal);
  const list = (signal: AbortSignal) =>
    session.client.list({ id: "public", kind: "tools" }, signal);
  await expect(list(AbortSignal.abort())).rejects.toThrow();
  expect(session.failed).toBe(false);
  await expect(list(signal)).rejects.toThrow();
  expect(session.failed).toBe(true);
  session.dispose();
});
