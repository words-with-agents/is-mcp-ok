import { H3 } from "nitro/h3";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { beginSignIn, finishSignIn, probeSignIn, signedInHeaders } from "../app/utils/mcpSignIn";
import { takeSignIn } from "../app/utils/mcpSignInStore";
import login from "../server/api/mcp/login.post";

vi.mock("vite-hub/rate-limit", () => ({ requireRateLimit: async () => {} }));
vi.mock("vite-hub/database", () => ({ useDatabase: vi.fn() }));

const origin = "https://ismcpok.dev";
const host = "https://mcp.example.com";
const url = `${host}/mcp`;
const issuer = `${host}/api/auth`;
const api = new H3().post("/api/mcp/login", login);
const token = "test-only-access-token";

afterEach(() => vi.restoreAllMocks());

function world() {
  return worldWithChallenge();
}

function worldWithChallenge(challengeMetadata?: string, challengeOnList = false) {
  const requests: string[] = [];
  const server = {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = new Request(input, init);
    expect(req.redirect).toBe("manual");
    requests.push(req.url);
    if (req.url === url && !req.headers.has("authorization")) {
      if (challengeOnList && req.method === "DELETE") {
        expect(req.headers.get("mcp-session-id")).toBe("anonymous-session");
        requests.push("DELETE");
        return new Response(null, { status: 204 });
      }
      expect(req.method).toBe("POST");
      const { method, id } = await req.json();
      if (challengeOnList) {
        requests.push(method);
        if (method === "initialize")
          return Response.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                protocolVersion: "2025-11-25",
                capabilities: { tools: {} },
                serverInfo: { name: "Example", version: "1" },
              },
            },
            { headers: { "mcp-session-id": "anonymous-session" } },
          );
        expect(req.headers.get("mcp-session-id")).toBe("anonymous-session");
        if (method === "notifications/initialized") return new Response(null, { status: 202 });
      }
      expect(method).toBe(challengeOnList ? "tools/list" : "initialize");
      return new Response(null, {
        status: 401,
        headers: {
          "www-authenticate": challengeMetadata
            ? `Bearer resource_metadata="${challengeMetadata}", scope="tools:read"`
            : "Bearer",
        },
      });
    }
    if (req.url === `${host}/.well-known/oauth-protected-resource/mcp`)
      return challengeMetadata
        ? new Response(null, { status: 404 })
        : Response.json({ resource: url, authorization_servers: [issuer] });
    if (req.url === `${host}/.well-known/oauth-protected-resource`)
      return new Response(null, { status: 404 });
    if (req.url === `${host}/resource-metadata`)
      return Response.json({
        resource: url,
        authorization_servers: [issuer],
        scopes_supported: ["tools:read", "tools:write"],
      });
    if (req.url === `${host}/.well-known/oauth-authorization-server/api/auth`)
      return Response.json(server);
    if (req.url === `${issuer}/token`) {
      expect(new URLSearchParams(await req.text()).get("client_id")).toBe(
        `${origin}/oauth/web-client.json`,
      );
      return Response.json({ access_token: token, token_type: "Bearer" });
    }
    expect(req.url).toBe(url);
    expect(req.headers.get("authorization")).toBe(`Bearer ${token}`);
    const { method, id } = await req.json();
    requests.push(method);
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    const result =
      method === "initialize"
        ? {
            protocolVersion: "2025-11-25",
            capabilities: { tools: {} },
            serverInfo: { name: "Example", version: "1" },
          }
        : {
            tools: [
              {
                name: "lookup",
                inputSchema: { type: "object" },
                annotations: { readOnlyHint: true },
              },
            ],
          };
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (input !== "/api/mcp/login") throw new TypeError("Failed to fetch");
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    const response = await api.fetch(new Request(new URL(input, origin), { ...init, headers }));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.clone().text()).not.toContain(token);
    return response;
  };
  return { env: { origin, fetch, storage }, requests, server, items };
}

async function start() {
  const net = world();
  const probe = await probeSignIn(url, net.env);
  if (probe.state !== "ready") throw new Error("expected hosted sign-in");
  expect(probe.discovery.hosted).toBe(true);
  expect(net.items.size).toBe(0);
  expect(net.requests).toEqual([
    url,
    `${host}/.well-known/oauth-protected-resource/mcp`,
    `${host}/.well-known/oauth-authorization-server/api/auth`,
  ]);
  const started = await beginSignIn(url, "command", probe.discovery, net.env);
  if (started.state !== "redirect") throw new Error("expected a redirect");
  const auth = new URL(started.url);
  expect(auth.origin + auth.pathname).toBe(`${issuer}/authorize`);
  expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
  const state = auth.searchParams.get("state")!;
  const stored = takeSignIn(net.env.storage, state)!;
  return { ...net, stored, params: new URLSearchParams({ state, iss: issuer, code: "one-use" }) };
}

test("a server without browser access can sign in online for one tools list", async () => {
  const { env, stored, params, requests, items } = await start();
  expect(await finishSignIn(stored, params, env)).toMatchObject({
    state: "done",
    report: { signedIn: "hosted", toolCount: 1 },
  });
  expect(requests.slice(-6)).toEqual([
    url,
    "initialize",
    url,
    "notifications/initialized",
    url,
    "tools/list",
  ]);
  expect(items.size).toBe(0);
  expect(signedInHeaders(url)).toBeUndefined();
});

test.each([false, true])(
  "uses the Bearer challenge on discovery and return (list challenge: %s)",
  async (challengeOnList) => {
    const metadata = `${host}/resource-metadata`;
    const { env, requests } = worldWithChallenge(metadata, challengeOnList);
    const probe = await probeSignIn(url, env);
    if (probe.state !== "ready") throw new Error("expected hosted sign-in");
    const begun = await beginSignIn(url, "command", probe.discovery, env);
    if (begun.state !== "redirect") throw new Error("expected a redirect");
    const auth = new URL(begun.url);
    expect(auth.searchParams.get("scope")).toBe("tools:read");
    const state = auth.searchParams.get("state")!;
    const stored = takeSignIn(env.storage, state)!;
    const params = new URLSearchParams({ state, iss: issuer, code: "one-use" });
    expect(await finishSignIn(stored, params, env)).toMatchObject({ state: "done" });
    const probeRequests = challengeOnList
      ? [url, "initialize", url, "notifications/initialized", url, "tools/list", url, "DELETE"]
      : [url];
    const discovery = [
      ...probeRequests,
      metadata,
      `${host}/.well-known/oauth-authorization-server/api/auth`,
    ];
    const exchange = [...discovery, ...discovery, `${issuer}/token`];
    expect(requests.slice(0, exchange.length)).toEqual(exchange);
  },
);

test("never follows a third-party Bearer challenge metadata URL", async () => {
  const { env, requests } = worldWithChallenge("https://other.example.com/resource-metadata");
  expect(await probeSignIn(url, env)).toEqual({ state: "blocked" });
  expect(requests).toEqual([url]);
});

test("refuses a different issuer before exchanging the code", async () => {
  const { env, stored, params, requests } = await start();
  params.append("iss", "https://different.example.com");
  expect((await finishSignIn(stored, params, env)).state).toBe("manual-token");
  expect(requests).not.toContain(`${issuer}/token`);
});

test("a mismatched state never reaches the token endpoint", async () => {
  const { env, stored, params, requests } = await start();
  params.set("state", "unrelated");
  expect(await finishSignIn(stored, params, env)).toMatchObject({ state: "ready" });
  expect(requests).not.toContain(stored.pending.tokenEndpoint);
});

test("a changed token endpoint stops the exchange", async () => {
  const { env, stored, params, requests, server } = await start();
  server.token_endpoint = `${issuer}/changed`;
  expect((await finishSignIn(stored, params, env)).state).toBe("blocked");
  expect(requests).not.toContain(server.token_endpoint);
  expect(requests).not.toContain(stored.pending.tokenEndpoint);
});

test("declining the hosted sign-in keeps the token endpoint untouched", async () => {
  const { env, stored, params, requests } = await start();
  params.set("error", "access_denied");
  expect(await finishSignIn(stored, params, env)).toMatchObject({ state: "ready" });
  expect(requests).not.toContain(`${issuer}/token`);
});

test("never offers a hosted exchange at a third-party endpoint", async () => {
  const { env, server, requests } = world();
  server.token_endpoint = "https://other.example.com/token";
  expect(await probeSignIn(url, env)).toEqual({ state: "blocked" });
  expect(requests).not.toContain(server.token_endpoint);
});

test("the hosted check never tries dynamic registration", async () => {
  const { env, server } = world();
  server.client_id_metadata_document_supported = false;
  expect(await probeSignIn(url, env)).toEqual({ state: "blocked" });
});

test("another website cannot start a hosted check", async () => {
  const { requests } = world();
  const response = await api.fetch(
    new Request(`${origin}/api/mcp/login`, {
      method: "POST",
      headers: { origin: "https://other.example.com", "content-type": "application/json" },
      body: JSON.stringify({ url }),
    }),
  );
  expect(response.status).toBe(403);
  expect(requests).toEqual([]);
});

test.each([
  { url, callback: "state=incomplete" },
  { url, calls: [] },
  { url, token },
  { url: "http://localhost/mcp" },
  { url: "https://127.0.0.1/mcp" },
])("rejects unsupported input before fetching", async (body) => {
  const { env, requests } = world();
  const response = await env.fetch("/api/mcp/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(400);
  expect(requests).toEqual([]);
});

test("hosted sign-in rechecks the winning documents when earlier URLs warm up", async () => {
  const { env, requests } = world();
  const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
  const silent = [
    `${host}/.well-known/oauth-protected-resource/mcp`,
    `${host}/.well-known/oauth-authorization-server/api/auth`,
  ];
  const aborted: string[] = [];
  const retried: string[] = [];
  let warm = false;
  vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
    const target =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (warm && silent.includes(target)) retried.push(target);
    if (!warm && silent.includes(target))
      return new Promise((_, reject) => {
        init!.signal!.addEventListener("abort", () => {
          aborted.push(target);
          reject(init!.signal!.reason);
        });
      });
    if (target === `${host}/.well-known/oauth-protected-resource`)
      return Promise.resolve(Response.json({ resource: host, authorization_servers: [issuer] }));
    if (target === `${host}/.well-known/openid-configuration/api/auth`)
      return answer(silent[1]!, init);
    return answer(input, init);
  });
  const probe = await probeSignIn(url, env);
  expect(probe).toMatchObject({
    state: "ready",
    discovery: { hosted: true, authorizationServer: { issuer } },
  });
  expect(aborted).toEqual(silent);
  expect(requests).not.toContain(`${issuer}/token`);
  if (probe.state !== "ready") throw new Error("expected hosted sign-in");
  const started = await beginSignIn(url, "command", probe.discovery, env);
  if (started.state !== "redirect") throw new Error("expected a redirect");
  const state = new URL(started.url).searchParams.get("state")!;
  const stored = takeSignIn(env.storage, state)!;
  warm = true;
  const params = new URLSearchParams({ state, iss: issuer, code: "one-use" });
  expect(await finishSignIn(stored, params, env)).toMatchObject({ state: "done" });
  expect(retried).toEqual([]);
}, 15_000);
