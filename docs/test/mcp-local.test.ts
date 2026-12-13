// @vitest-environment happy-dom
import type { McpCheck } from "../app/lib/mcp.ts";
import { mcpReport, normalizeSession } from "is-mcp-ok";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { useMcpCheck, type McpCheckDeps } from "../app/utils/mcpCheck.ts";
import { previewMcp, sampleArguments, sampleMcp } from "../app/utils/mcpLocal.ts";
import * as signInModule from "../app/utils/mcpSignIn.ts";
import {
  answerMcpFixture,
  findMcpFixture,
  mcpAnswersFixture,
} from "../server/utils/mcp-fixtures.ts";

const FIXTURE = "https://ismcpok.dev/api/fixtures/mcp/answers";
const MCP = "https://mcp.example.com/mcp";
const ISSUER = "https://auth.example.com";
const PRM = "https://mcp.example.com/.well-known/oauth-protected-resource/mcp";
const TOKEN = "secret-access-token-0123456789";
const COMMAND = `npx is-mcp-ok@latest ${MCP} --login`;

// Not `instanceof`: under happy-dom, `is-mcp-ok` may hand over a URL from Node's realm.
const href = (input: RequestInfo | URL) =>
  typeof input === "object" && "url" in input ? input.url : String(input);

/** The served answers fixture, reached as the browser would, recording every tools/call name. */
function fixtureFetch(authorization?: string) {
  const called: string[] = [];
  const auths: (string | null)[] = [];
  const fixture = { ...mcpAnswersFixture, tools: [...mcpAnswersFixture.tools] };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(href(input), init);
    auths.push(request.headers.get("authorization"));
    if (authorization && request.headers.get("authorization") !== authorization)
      return new Response(null, {
        status: 401,
        headers: { "www-authenticate": `Bearer resource_metadata="${PRM}"` },
      });
    if (request.method === "POST") {
      const message = (await request.clone().json()) as {
        method?: string;
        params?: { name?: string };
      };
      if (message.method === "tools/call") called.push(message.params?.name ?? "");
    }
    return answerMcpFixture(fixture, request);
  };
  return { fetch, called, auths, fixture };
}

/** A recorded session of the answers fixture: its tools and one `search_orders` call. */
const session = () =>
  normalizeSession({
    initialize: mcpAnswersFixture.initialize,
    tools: mcpAnswersFixture.tools,
    calls: [
      {
        name: "search_orders",
        arguments: { query: "demo" },
        result: mcpAnswersFixture.answers!.search_orders,
      },
    ],
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sample calls from the tab", () => {
  const tool = (inputSchema: Record<string, unknown>, name = "search_orders") => ({
    name,
    annotations: { readOnlyHint: true },
    inputSchema,
  });
  const withRequired = (query: Record<string, unknown>) => ({
    type: "object",
    required: ["query"],
    properties: { query },
  });
  const listed = (tools: ReturnType<typeof tool>[]) => {
    const called: unknown[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(href(input), init);
      if (request.method === "POST") {
        const message = (await request.clone().json()) as { method: string; params: unknown };
        if (message.method === "tools/call") called.push(message.params);
      }
      return answerMcpFixture({ ...mcpAnswersFixture, tools }, request);
    };
    return { called, fetch };
  };

  test.each([
    "http://json-schema.org/draft-07/schema#",
    "https://json-schema.org/draft/2020-12/schema",
  ])("drafts and dispatches the same arguments with root dialect %s", async ($schema) => {
    const net = listed([tool({ $schema, ...withRequired({ type: "string" }) })]);
    const preview = await previewMcp(FIXTURE, net);
    if (preview.state !== "ready") throw new Error("expected preview");
    expect(preview.calls).toEqual([
      { name: "search_orders", arguments: { query: "" }, complete: true },
    ]);
    expect(await sampleMcp(FIXTURE, preview.calls, net)).toMatchObject({ state: "done" });
    expect(net.called).toEqual([{ name: "search_orders", arguments: { query: "" } }]);
  });

  test("marks a schema example that can violate an assertion for review", async () => {
    const net = listed([tool(withRequired({ type: "integer", minimum: 1, examples: [0, 10] }))]);
    const preview = await previewMcp(FIXTURE, net);
    expect(preview).toMatchObject({
      state: "ready",
      calls: [{ name: "search_orders", arguments: { query: 0 }, review: true }],
    });
  });

  test("dispatches the arguments as the visitor edited them", async () => {
    const net = listed([tool(withRequired({ type: "string" }))]);
    const edited = [{ name: "search_orders", arguments: { query: "blue mug", limit: 5 } }];
    expect(await sampleMcp(FIXTURE, edited, net)).toMatchObject({ state: "done" });
    expect(net.called).toEqual(edited);
  });

  test("rejects unknown dialects, unsupported assertions and references crossing a nested resource", () => {
    expect(
      sampleArguments(tool({ $schema: "https://example.com/schema", type: "object" })),
    ).toBeUndefined();
    expect(
      sampleArguments(
        tool({
          $schema: "https://json-schema.org/draft/2020-12/schema",
          ...withRequired({ type: "string", pattern: "^yes$" }),
        }),
      ),
    ).toBeUndefined();
    expect(
      sampleArguments(
        tool({
          ...withRequired({ $ref: "#/$defs/resource/$defs/query" }),
          $defs: {
            resource: {
              $id: "other",
              $defs: { query: { $ref: "#/$defs/value" }, value: { const: "nested" } },
            },
            value: { const: "wrong root" },
          },
        }),
      ),
    ).toBeUndefined();
  });

  test("leaves an oversized value for the visitor, and never sends oversized arguments", async () => {
    const repeated = withRequired({
      type: "array",
      items: { const: "a".repeat(8192) },
      minItems: 128,
    });
    const net = listed([tool(repeated)]);
    expect(await previewMcp(FIXTURE, net)).toEqual({
      state: "ready",
      calls: [{ name: "search_orders", arguments: { query: null }, complete: false }],
      refused: [],
    });
    const huge = [{ name: "search_orders", arguments: { query: "a".repeat(20_000) } }];
    expect(await sampleMcp(FIXTURE, huge, net)).toEqual({ state: "failed", reason: "no-calls" });
    expect(net.called).toEqual([]);
  });

  test("tries later anyOf branches after an oversized branch", async () => {
    const oversized = { type: "array", items: { const: "a".repeat(8192) }, minItems: 128 };
    const net = listed([
      tool(withRequired({ anyOf: [oversized, { type: "null" }] })),
      tool(withRequired({ anyOf: [oversized, { type: "string", pattern: "^yes$" }] }), "no_fit"),
    ]);
    expect(await previewMcp(FIXTURE, net)).toEqual({
      state: "ready",
      calls: [
        { name: "search_orders", arguments: { query: null }, complete: true },
        { name: "no_fit", arguments: { query: null }, complete: false },
      ],
      refused: [],
    });
    expect(net.called).toEqual([]);
  });

  test("bounds the combined encoded arguments of one batch", async () => {
    const query = "é".repeat(4000);
    const names = Array.from({ length: 10 }, (_, index) => `tool_${index}`);
    const net = listed(names.map((name) => tool(withRequired({ enum: [query] }), name)));
    const approved = names.map((name) => ({ name, arguments: { query } }));
    const preview = await previewMcp(FIXTURE, net);
    if (preview.state !== "ready") throw new Error("expected preview");
    expect(preview.calls).toEqual(approved.map((call) => ({ ...call, complete: true })));
    expect(await sampleMcp(FIXTURE, approved, net)).toMatchObject({
      state: "done",
      refused: names.slice(8).map((name) => ({ name, reason: "arguments-too-large" })),
    });
    expect(net.called).toEqual(approved.slice(0, 8));
  });

  test("call search_orders on the served fixture and refuse cancel_order by name", async () => {
    const net = fixtureFetch();
    const preview = await previewMcp(FIXTURE, { fetch: net.fetch });
    if (preview.state !== "ready") throw new Error("expected preview");
    expect(net.called).toEqual([]);
    const outcome = await sampleMcp(FIXTURE, preview.calls, { fetch: net.fetch });
    if (outcome.state !== "done") throw new Error(`expected done, got ${outcome.state}`);
    expect(net.called).toEqual(["search_orders"]);
    expect(outcome.report.answers.map((a) => a.tool)).toEqual(["search_orders"]);
    expect(outcome.report.answers[0]?.causes.length).toBeGreaterThan(0);
    expect(preview.refused).toEqual([{ name: "cancel_order", reason: "not-read-only" }]);
  });

  test("fill a required value from the schema's examples or default before its least value", () => {
    const tool = (query: Record<string, unknown>) => ({
      name: "t",
      inputSchema: { type: "object", properties: { query }, required: ["query"] },
    });
    expect(sampleArguments(tool({ type: "string", examples: ["blue mug", "red"] }))).toEqual({
      query: "blue mug",
    });
    expect(sampleArguments(tool({ type: "integer", default: 20, minimum: 1 }))).toEqual({
      query: 20,
    });
    expect(sampleArguments(tool({ enum: ["open", "closed"], default: "closed" }))).toEqual({
      query: "closed",
    });
  });

  test("draft a read-only tool whose required arguments can't be made up, for the visitor to fill in", async () => {
    const tool = (inputSchema: Record<string, unknown>) => ({ name: "t", inputSchema });
    expect(
      sampleArguments(tool({ type: "object", properties: { q: { type: "string" } } })),
    ).toEqual({});
    expect(
      sampleArguments(
        tool({
          type: "object",
          properties: {
            q: { type: "string", minLength: 2 },
            limit: { type: "integer", minimum: 1, maximum: 50 },
            sort: { enum: ["asc", "desc"] },
            ids: { type: "array", items: { type: "integer" }, minItems: 1 },
            when: { type: "string", format: "date" },
            filter: { $ref: "#/$defs/filter" },
            exact: { type: ["boolean", "null"] },
          },
          required: ["q", "limit", "sort", "ids", "when", "filter", "exact"],
          $defs: {
            filter: {
              type: "object",
              properties: { status: { const: "open" } },
              required: ["status"],
            },
          },
        }),
      ),
    ).toEqual({
      q: "aa",
      limit: 1,
      sort: "asc",
      ids: [0],
      when: "2025-01-01",
      filter: { status: "open" },
      exact: false,
    });
    const patterned = tool({
      type: "object",
      properties: { sku: { type: "string", pattern: "^[A-Z]{3}$" } },
      required: ["sku"],
    });
    expect(sampleArguments(patterned)).toBeUndefined();
    expect(sampleArguments(tool({ type: "object", required: ["missing"] }))).toBeUndefined();
    // A server asking for a huge value would otherwise fill the tab's memory.
    const huge = (q: Record<string, unknown>) =>
      sampleArguments(tool({ type: "object", properties: { q }, required: ["q"] }));
    expect(huge({ type: "string", minLength: 4e8 })).toBeUndefined();
    expect(huge({ type: "array", items: { type: "integer" }, minItems: 1e9 })).toBeUndefined();
    expect(
      huge({ type: "array", items: { enum: ["a", "b"] }, minItems: 2, uniqueItems: true }),
    ).toBeUndefined();
    expect(huge({ type: "string", minLength: 2, maxLength: 1 })).toBeUndefined();

    const fixture = findMcpFixture("answers")!;
    const withPattern = {
      ...fixture,
      tools: [
        ...fixture.tools,
        {
          name: "find_sku",
          annotations: { readOnlyHint: true },
          inputSchema: patterned.inputSchema,
        },
      ],
    };
    const bodies: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return answerMcpFixture(withPattern, new Request(href(input), init));
    };
    const preview = await previewMcp(FIXTURE, { fetch });
    if (preview.state !== "ready") throw new Error("expected preview");
    expect(preview.refused).toEqual([{ name: "cancel_order", reason: "not-read-only" }]);
    expect(preview.calls.find((call) => call.name === "find_sku")).toEqual({
      name: "find_sku",
      arguments: { sku: null },
      complete: false,
    });
    expect(bodies.filter((body) => body.includes('"tools/call"'))).toHaveLength(0);
    const complete = preview.calls.filter((call) => call.complete);
    const outcome = await sampleMcp(FIXTURE, complete, { fetch });
    if (outcome.state !== "done") throw new Error(`expected done, got ${outcome.state}`);
    expect(bodies.filter((body) => body.includes('"tools/call"'))).toHaveLength(1);
    expect(outcome.report.answers.map((a) => a.tool)).toEqual(["search_orders"]);
  });

  test("never call a name also listed without readOnlyHint, and call each name once", async () => {
    const fixture = findMcpFixture("answers")!;
    const twice = {
      ...fixture,
      tools: [
        ...fixture.tools,
        { name: "cancel_order", annotations: { readOnlyHint: true } },
        fixture.tools.find((tool) => tool.name === "search_orders")!,
      ],
    };
    const bodies: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return answerMcpFixture(twice, new Request(href(input), init));
    };
    const preview = await previewMcp(FIXTURE, { fetch });
    if (preview.state !== "ready") throw new Error("expected preview");
    const outcome = await sampleMcp(FIXTURE, preview.calls, { fetch });
    if (outcome.state !== "done") throw new Error(`expected done, got ${outcome.state}`);
    expect(preview.refused).toEqual([{ name: "cancel_order", reason: "not-read-only" }]);
    const calls = bodies.filter((body) => body.includes('"tools/call"'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('"search_orders"');
  });

  test("say why when the tab can't reach the server", async () => {
    const outcome = await previewMcp(FIXTURE, {
      fetch: async () => Promise.reject(new TypeError("Failed to fetch")),
    });
    expect(outcome).toEqual({ state: "failed", reason: "network" });
  });

  test("never calls a tool that stopped being read-only after the visitor picked it", async () => {
    const fixture = findMcpFixture("answers")!;
    const called: string[] = [];
    const network =
      (readOnlyHint: boolean): typeof globalThis.fetch =>
      async (input, init) => {
        const request = new Request(href(input), init);
        if (request.method === "POST") {
          const message = (await request.clone().json()) as { method: string };
          if (message.method === "tools/call") called.push(String(readOnlyHint));
        }
        return answerMcpFixture(
          {
            ...fixture,
            tools: [
              {
                name: "search_orders",
                annotations: { readOnlyHint },
                inputSchema: {
                  type: "object",
                  required: ["query"],
                  properties: { query: { type: "string" } },
                },
              },
            ],
          },
          request,
        );
      };
    const preview = await previewMcp(FIXTURE, { fetch: network(true) });
    if (preview.state !== "ready") throw new Error("expected preview");
    const outcome = await sampleMcp(FIXTURE, preview.calls, { fetch: network(false) });
    expect(outcome).toMatchObject({
      state: "done",
      refused: [{ name: "search_orders", reason: "not-read-only" }],
    });
    expect(called).toEqual([]);
  });

  test("opens a report without connecting from the tab until the visitor asks for samples", async () => {
    const net = fixtureFetch();
    const fetch = vi.fn(net.fetch);
    vi.stubGlobal("fetch", fetch);
    const scan = vi.fn(async () => ({ ...mcpReport(session()), ci: "npx is-mcp-ok@latest x" }));
    const check = useMcpCheck(
      {
        scan: scan as McpCheckDeps["scan"],
        load: vi.fn(),
        local: () => import("../app/utils/mcpLocal.ts"),
        env: () => ({ origin: "https://ismcpok.dev", storage: sessionStorage }),
        replaceQuery: () => {},
        assign: () => {},
      },
      "",
    );
    await check.scan(FIXTURE);
    expect(check.step.value).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    check.reopenStep();
    expect(check.result.value?.ci).toBe("npx is-mcp-ok@latest x");
    await vi.waitFor(() => expect(check.step.value).toBe("open"));
    expect(check.samplePreview.value?.map(({ name }) => name)).toEqual(["search_orders"]);
    expect(net.called).toEqual([]);
    check.skipStep();
    expect(check.step.value).toBeUndefined();
    check.reopenStep();
    expect(check.step.value).toBe("open");
    await check.sample([{ name: "search_orders", arguments: { query: "blue mug" } }]);
    expect(net.called).toEqual(["search_orders"]);
    expect(check.step.value).toBeUndefined();
    expect(check.result.value?.ci).toBe("npx is-mcp-ok@latest x");
    expect(check.refused.value).toEqual([{ name: "cancel_order", reason: "not-read-only" }]);
  });

  test("reopens a skipped pending preview without rescanning or calling tools", async () => {
    const net = fixtureFetch();
    const local = () => import("../app/utils/mcpLocal.ts");
    const first = Promise.withResolvers<Awaited<ReturnType<typeof local>>>();
    const scan = vi.fn(async () => ({ ...mcpReport(session()), ci: "npx is-mcp-ok@latest x" }));
    vi.stubGlobal("fetch", net.fetch);
    const check = useMcpCheck(
      {
        scan: scan as McpCheckDeps["scan"],
        load: vi.fn(),
        local: vi.fn(local).mockReturnValueOnce(first.promise),
        env: () => ({ origin: "https://ismcpok.dev", storage: sessionStorage }),
        replaceQuery: () => {},
        assign: () => {},
      },
      "",
    );
    await check.scan(FIXTURE);
    expect(check.step.value).toBeUndefined();
    check.reopenStep();
    expect(check.step.value).toBe("reading");
    check.skipStep();
    expect(check.step.value).toBeUndefined();
    expect(check.result.value?.ci).toBe("npx is-mcp-ok@latest x");
    check.reopenStep();
    expect(check.step.value).toBe("reading");
    first.resolve(await local());
    await vi.waitFor(() => expect(check.step.value).toBe("open"));
    expect(scan).toHaveBeenCalledOnce();
    expect(net.called).toEqual([]);
  });

  test("goes straight to the report, with the reason, when the tab can't read the tools", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    const check = useMcpCheck(
      {
        scan: (async () => mcpReport(session())) as McpCheckDeps["scan"],
        load: vi.fn(),
        local: () => import("../app/utils/mcpLocal.ts"),
        env: () => ({ origin: "https://ismcpok.dev", storage: sessionStorage }),
        replaceQuery: () => {},
        assign: () => {},
      },
      "",
    );
    await check.scan(FIXTURE);
    expect(check.step.value).toBeUndefined();
    check.reopenStep();
    await vi.waitFor(() => expect(check.sampleFailed.value).toEqual({ reason: "network" }));
    expect(check.step.value).toBeUndefined();
  });
});

describe("the sign-in's token", () => {
  test("stays in tab memory for sampling and never reaches storage, a cookie, IndexedDB or the URL", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const cookie = vi.spyOn(document, "cookie", "set");
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });

    const mcp = fixtureFetch(`Bearer ${TOKEN}`);
    const routes: Record<string, () => Response> = {
      [PRM]: () => Response.json({ resource: MCP, authorization_servers: [ISSUER] }),
      [`${ISSUER}/.well-known/oauth-authorization-server`]: () =>
        Response.json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          registration_endpoint: `${ISSUER}/register`,
          code_challenge_methods_supported: ["S256"],
          authorization_response_iss_parameter_supported: true,
        }),
      [`${ISSUER}/register`]: () => Response.json({ client_id: "dcr-client" }, { status: 201 }),
      [`${ISSUER}/token`]: () => Response.json({ access_token: TOKEN, token_type: "Bearer" }),
    };
    const seen: string[] = [];
    const counted: string[] = [];
    vi.stubGlobal("fetch", (async (input, init) => {
      const url = href(input);
      // The sign-in counter: its body is the event name and nothing else.
      if (url === "/api/mcp/event") {
        counted.push(typeof init?.body === "string" ? init.body : "");
        return new Response(null, { status: 204 });
      }
      seen.push(url);
      if (url === MCP) return mcp.fetch(input, init);
      const route = routes[url];
      return route ? route() : new Response("not found", { status: 404 });
    }) as typeof globalThis.fetch);

    const queries: Record<string, string>[] = [];
    const assigned: string[] = [];
    const deps: McpCheckDeps = {
      scan: async () =>
        Promise.reject({
          status: 401,
          data: { error: "auth-required", command: COMMAND, status: 401, oauth: true },
        }),
      load: async () => signInModule,
      local: () => import("../app/utils/mcpLocal.ts"),
      env: () => ({ origin: "http://localhost:4391", storage: sessionStorage }),
      replaceQuery: (query) => void queries.push(query),
      assign: (url) => void assigned.push(url),
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    const before = useMcpCheck(deps, "");
    await before.scan(MCP);
    await vi.waitFor(() => expect(before.signIn.value).toBe("ready"));
    await before.startSignIn();
    const authorize = new URL(assigned[0]!);

    // Back from the authorization server: a fresh page, as after the redirect.
    const after = useMcpCheck(deps, "");
    after.returned(
      new URLSearchParams({
        code: "the-code",
        state: authorize.searchParams.get("state")!,
        iss: ISSUER,
      }),
    );
    await vi.waitFor(() => expect(after.result.value?.signedIn).toBe("browser"));
    expect(after.canSample.value).toBe(true);
    expect(after.step.value).toBeUndefined();
    after.reopenStep();
    await vi.waitFor(() => expect(after.step.value).toBe("open"));
    expect(mcp.called).toEqual([]);
    const drafts = after.samplePreview.value!;
    expect(drafts.map(({ name }) => name)).toEqual(["search_orders"]);
    const picked = drafts.map(({ name, arguments: args }) => ({ name, arguments: args }));
    await after.sample(picked);
    await settle();

    expect(mcp.called).toEqual(["search_orders"]);
    expect(after.refused.value).toEqual([{ name: "cancel_order", reason: "not-read-only" }]);
    expect((after.result.value as McpCheck).signedIn).toBe("browser");
    mcp.fixture.tools = [
      { ...mcp.fixture.tools[0]!, name: "search_orders", annotations: { readOnlyHint: false } },
    ];
    after.reopenStep();
    expect(after.step.value).toBe("open");
    await after.sample(picked);
    expect(after.refused.value).toContainEqual({ name: "search_orders", reason: "not-read-only" });
    expect((after.result.value as McpCheck).signedIn).toBe("browser");
    expect(mcp.called).toEqual(["search_orders"]);
    // The sign-in read and the sampling session both carried the token from tab memory.
    expect(mcp.auths.filter((auth) => auth === `Bearer ${TOKEN}`).length).toBeGreaterThan(3);

    for (const [, value] of setItem.mock.calls) expect(value).not.toContain(TOKEN);
    expect(cookie).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
    expect(open).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(JSON.stringify(queries)).not.toContain(TOKEN);
    expect(location.href).not.toContain(TOKEN);
    expect(JSON.stringify(after.result.value)).not.toContain(TOKEN);
    expect(seen.some((url) => url.includes("/api/mcp") || url.includes("ismcpok.dev"))).toBe(false);
    expect(counted).toEqual([
      JSON.stringify({ event: "oauth-ready" }),
      JSON.stringify({ event: "oauth-done" }),
    ]);
  });
});
