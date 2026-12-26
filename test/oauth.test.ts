import { expect, test } from "vite-plus/test";
import {
  beginMcpAuthorization,
  discoverMcpAuthorization,
  finishMcpAuthorization,
  McpAuthError,
  parseWwwAuthenticate,
  type McpAuthDiscovery,
  type McpPendingAuthorization,
} from "../src/index.ts";

const MCP = "https://mcp.example.com/mcp";
const ISSUER = "https://auth.example.com";
const TOKEN = "secret-access-token-0123456789";
const PRM_PATH = "https://mcp.example.com/.well-known/oauth-protected-resource/mcp";
const PRM_ROOT = "https://mcp.example.com/.well-known/oauth-protected-resource";

const resourceMetadata = {
  resource: MCP,
  authorization_servers: [ISSUER],
  scopes_supported: ["read", "write"],
};
const serverMetadata = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  registration_endpoint: `${ISSUER}/register`,
  code_challenge_methods_supported: ["S256"],
  authorization_response_iss_parameter_supported: true,
};

interface Seen {
  url: string;
  method: string;
  body?: string;
}

/** A fake PRM + AS: each route answers its JSON or calls its function; an unknown URL answers 404. */
function fakeFetch(routes: Record<string, unknown>) {
  const seen: Seen[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
    seen.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    const route = routes[url];
    if (route === undefined) return new Response("not found", { status: 404 });
    if (typeof route === "function") return (route as (init?: RequestInit) => Response)(init);
    return Response.json(route);
  };
  return { fetch, seen };
}

const world = (overrides: Record<string, unknown> = {}) =>
  fakeFetch({
    [PRM_PATH]: resourceMetadata,
    [`${ISSUER}/.well-known/oauth-authorization-server`]: serverMetadata,
    [`${ISSUER}/register`]: () => Response.json({ client_id: "dcr-client" }, { status: 201 }),
    [`${ISSUER}/token`]: () =>
      Response.json({ access_token: TOKEN, token_type: "bearer", expires_in: 3600, scope: "read" }),
    ...overrides,
  });

async function refusal(promise: Promise<unknown>): Promise<McpAuthError> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(McpAuthError);
  expect((error as Error).message).not.toContain(TOKEN);
  return error as McpAuthError;
}

async function sha256(text: string) {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  return btoa(String.fromCharCode(...digest))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

test("parses the Bearer challenge among other schemes", () => {
  expect(
    parseWwwAuthenticate(
      'Basic realm="x", Bearer error="invalid_token", resource_metadata="https://mcp.example.com/prm", scope="read write"',
    ),
  ).toEqual({
    scheme: "Bearer",
    params: {
      error: "invalid_token",
      resource_metadata: "https://mcp.example.com/prm",
      scope: "read write",
    },
  });
  expect(parseWwwAuthenticate("bearer realm=api")).toEqual({
    scheme: "bearer",
    params: { realm: "api" },
  });
  expect(parseWwwAuthenticate('Basic realm="x"')).toBeUndefined();
});

test("discovers from the header's resource_metadata and takes its scope", async () => {
  const { fetch, seen } = world({ "https://mcp.example.com/prm": resourceMetadata });
  const discovery = await discoverMcpAuthorization(MCP, {
    fetch,
    wwwAuthenticate: 'Bearer resource_metadata="https://mcp.example.com/prm", scope="files:read"',
  });
  expect(discovery).toEqual({
    metadataCandidates: { resource: 0, server: 0 },
    resource: MCP,
    resourceMetadata,
    authorizationServer: serverMetadata,
    scopes: ["files:read"],
  });
  expect(seen.map((request) => request.url)).toEqual([
    "https://mcp.example.com/prm",
    `${ISSUER}/.well-known/oauth-authorization-server`,
  ]);
});

test("rejects a metadata position outside the current candidates before fetching", async () => {
  const { fetch, seen } = world({});
  await expect(
    discoverMcpAuthorization(MCP, { fetch, metadataCandidates: { resource: 2, server: 0 } }),
  ).rejects.toMatchObject({ code: "invalid-metadata" });
  expect(seen).toEqual([]);
});

test("falls back to the path-suffixed well-known URL, then the root one", async () => {
  const { fetch, seen } = world({
    [PRM_PATH]: undefined,
    [PRM_ROOT]: { ...resourceMetadata, resource: "https://mcp.example.com/" },
  });
  const discovery = await discoverMcpAuthorization(MCP, { fetch });
  expect(discovery.resource).toBe("https://mcp.example.com/");
  expect(discovery.scopes).toEqual(["read", "write"]);
  expect(seen.map((request) => request.url).slice(0, 2)).toEqual([PRM_PATH, PRM_ROOT]);
});

test("falls back to OpenID discovery in both forms for an issuer with a path", async () => {
  const issuer = "https://auth.example.com/tenant";
  const metadata = { ...serverMetadata, issuer };
  const { fetch, seen } = world({
    [PRM_PATH]: { ...resourceMetadata, authorization_servers: [issuer] },
    "https://auth.example.com/tenant/.well-known/openid-configuration": metadata,
  });
  const discovery = await discoverMcpAuthorization(MCP, { fetch });
  expect(discovery.authorizationServer.issuer).toBe(issuer);
  expect(seen.map((request) => request.url).slice(1)).toEqual([
    "https://auth.example.com/.well-known/oauth-authorization-server/tenant",
    "https://auth.example.com/.well-known/openid-configuration/tenant",
    "https://auth.example.com/tenant/.well-known/openid-configuration",
  ]);
});

test("falls back to OpenID discovery for an issuer at the root", async () => {
  const { fetch } = world({
    [`${ISSUER}/.well-known/oauth-authorization-server`]: undefined,
    [`${ISSUER}/.well-known/openid-configuration`]: serverMetadata,
  });
  expect((await discoverMcpAuthorization(MCP, { fetch })).authorizationServer).toEqual(
    serverMetadata,
  );
});

test("refuses resource metadata for another resource", async () => {
  for (const resource of ["https://evil.example.com/mcp", "https://mcp.example.com/other"]) {
    const { fetch } = world({ [PRM_PATH]: { ...resourceMetadata, resource } });
    expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
      code: "invalid-metadata",
    });
  }
});

test("refuses server metadata for another issuer", async () => {
  const { fetch } = world({
    [`${ISSUER}/.well-known/oauth-authorization-server`]: {
      ...serverMetadata,
      issuer: "https://evil.example.com",
    },
  });
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "issuer-mismatch",
  });
});

test("refuses a server without PKCE S256, listed or not", async () => {
  for (const methods of [["plain"], undefined]) {
    const { fetch } = world({
      [`${ISSUER}/.well-known/oauth-authorization-server`]: {
        ...serverMetadata,
        code_challenge_methods_supported: methods,
      },
    });
    expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
      code: "no-s256",
    });
  }
});

test("refuses http authorization server endpoints", async () => {
  const { fetch } = world({
    [`${ISSUER}/.well-known/oauth-authorization-server`]: {
      ...serverMetadata,
      token_endpoint: "http://auth.example.com/token",
    },
  });
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "invalid-metadata",
  });
});

test("says no-oauth when no resource metadata exists", async () => {
  const { fetch } = fakeFetch({});
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "no-oauth",
  });
});

test.each([{ body: null }, { body: "metadata" }])(
  "reads resource metadata that isn't a JSON object or array as no metadata ($body)",
  async ({ body }) => {
    const { fetch } = fakeFetch({ [PRM_PATH]: body, [PRM_ROOT]: body });
    expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
      code: "no-oauth",
    });
  },
);

test("refuses resource metadata that is a JSON array", async () => {
  const { fetch } = fakeFetch({ [PRM_PATH]: [], [PRM_ROOT]: [] });
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "invalid-metadata",
  });
});

test("stops at authorization server metadata that is a JSON array", async () => {
  const { fetch } = world({
    [`${ISSUER}/.well-known/oauth-authorization-server`]: [],
    [`${ISSUER}/.well-known/openid-configuration`]: serverMetadata,
  });
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "invalid-metadata",
  });
});

test("maps a fetch TypeError, as a CORS block throws, to network", async () => {
  const fetch: typeof globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch }))).toMatchObject({
    code: "network",
  });
  const pending = await signIn();
  expect(
    await refusal(
      finishMcpAuthorization(pending, { code: "c", state: pending.state, iss: ISSUER }, { fetch }),
    ),
  ).toMatchObject({ code: "network" });
});

async function discover(metadata: Record<string, unknown> = {}): Promise<McpAuthDiscovery> {
  const { fetch } = world({
    [`${ISSUER}/.well-known/oauth-authorization-server`]: { ...serverMetadata, ...metadata },
  });
  return discoverMcpAuthorization(MCP, { fetch });
}

const begin = { redirectUri: "https://ismcpok.dev/mcp", clientName: "loadsheet" };

test("uses the client metadata URL when the server supports CIMD", async () => {
  const discovery = await discover({ client_id_metadata_document_supported: true });
  const { fetch, seen } = world();
  const clientMetadataUrl = "https://ismcpok.dev/oauth/web-client.json";
  const { url, pending } = await beginMcpAuthorization(discovery, {
    ...begin,
    clientMetadataUrl,
    fetch,
  });
  expect(seen).toEqual([]);
  expect(pending.clientId).toBe(clientMetadataUrl);
  expect(new URL(url).searchParams.get("client_id")).toBe(clientMetadataUrl);
});

test("registers dynamically otherwise", async () => {
  const clientMetadataUrl = "https://ismcpok.dev/oauth/web-client.json";
  const cases = [
    // A metadata URL the server doesn't take, then a server that takes one but none given.
    { discovery: await discover(), clientMetadataUrl },
    { discovery: await discover({ client_id_metadata_document_supported: true }) },
  ];
  for (const { discovery, clientMetadataUrl } of cases) {
    const { fetch, seen } = world();
    const { pending } = await beginMcpAuthorization(discovery, {
      ...begin,
      clientMetadataUrl,
      fetch,
    });
    expect(pending.clientId).toBe("dcr-client");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: `${ISSUER}/register`, method: "POST" });
    expect(JSON.parse(seen[0]!.body!)).toEqual({
      client_name: "loadsheet",
      redirect_uris: ["https://ismcpok.dev/mcp"],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
  }
});

test("registers a loopback redirect as a native app", async () => {
  // better-auth refuses an http redirect from a "web" client, even on 127.0.0.1.
  const { fetch, seen } = world();
  await beginMcpAuthorization(await discover(), {
    redirectUri: "http://127.0.0.1:33418/callback",
    clientName: "loadsheet CLI",
    fetch,
  });
  expect(JSON.parse(seen[0]!.body!)).toMatchObject({
    application_type: "native",
    redirect_uris: ["http://127.0.0.1:33418/callback"],
  });
});

test("says no-registration without CIMD or a registration endpoint", async () => {
  const discovery = await discover({ registration_endpoint: undefined });
  expect(
    await refusal(
      beginMcpAuthorization(discovery, {
        ...begin,
        clientMetadataUrl: "https://ismcpok.dev/oauth/web-client.json",
      }),
    ),
  ).toMatchObject({ code: "no-registration" });
});

test("builds the authorization URL with PKCE S256, state, resource and scope", async () => {
  const discovery = await discover();
  const { fetch } = world();
  const { url, pending } = await beginMcpAuthorization(discovery, { ...begin, fetch });
  const authorize = new URL(url);
  expect(authorize.origin + authorize.pathname).toBe(`${ISSUER}/authorize`);
  expect(Object.fromEntries(authorize.searchParams)).toEqual({
    response_type: "code",
    client_id: "dcr-client",
    redirect_uri: "https://ismcpok.dev/mcp",
    code_challenge: await sha256(pending.verifier),
    code_challenge_method: "S256",
    state: pending.state,
    resource: MCP,
    scope: "read write",
  });
  expect(pending.verifier).toMatch(/^[\w-]{43}$/);
  expect(pending.state).toMatch(/^[\w-]{43}$/);
  expect(JSON.parse(JSON.stringify(pending))).toEqual(pending);
  expect(pending).toMatchObject({
    redirectUri: "https://ismcpok.dev/mcp",
    tokenEndpoint: `${ISSUER}/token`,
    issuer: ISSUER,
    resource: MCP,
  });
});

test("accepts a loopback http redirect and refuses another http one", async () => {
  const discovery = await discover();
  const { fetch } = world();
  await beginMcpAuthorization(discovery, {
    ...begin,
    redirectUri: "http://127.0.0.1:4567/callback",
    fetch,
  });
  await expect(
    beginMcpAuthorization(discovery, { ...begin, redirectUri: "http://example.com/cb", fetch }),
  ).rejects.toThrow(TypeError);
});

async function signIn(metadata: Record<string, unknown> = {}): Promise<McpPendingAuthorization> {
  const { fetch } = world();
  return (await beginMcpAuthorization(await discover(metadata), { ...begin, fetch })).pending;
}

test("exchanges the code with the verifier and resource", async () => {
  const pending = await signIn();
  const { fetch, seen } = world();
  const token = await finishMcpAuthorization(
    pending,
    new URLSearchParams({ code: "auth-code", state: pending.state, iss: ISSUER }),
    { fetch },
  );
  expect(token).toEqual({
    accessToken: TOKEN,
    tokenType: "Bearer",
    expiresIn: 3600,
    scope: "read",
  });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ url: `${ISSUER}/token`, method: "POST" });
  expect(Object.fromEntries(new URLSearchParams(seen[0]!.body))).toEqual({
    grant_type: "authorization_code",
    code: "auth-code",
    redirect_uri: "https://ismcpok.dev/mcp",
    client_id: "dcr-client",
    code_verifier: pending.verifier,
    resource: MCP,
  });
});

test("refuses a callback with another state", async () => {
  const pending = await signIn();
  expect(
    await refusal(finishMcpAuthorization(pending, { code: "c", state: "other" }, world())),
  ).toMatchObject({ code: "state-mismatch" });
});

test("requires a matching iss for a shared redirect even when not advertised", async () => {
  const discovery = await discover({
    authorization_response_iss_parameter_supported: undefined,
    registration_endpoint: undefined,
    client_id_metadata_document_supported: true,
  });
  const { pending } = await beginMcpAuthorization(discovery, {
    ...begin,
    clientMetadataUrl: "https://ismcpok.dev/oauth/web-client.json",
  });
  const net = world();
  expect(
    await refusal(
      finishMcpAuthorization(
        pending,
        { code: "c", state: pending.state, iss: "https://evil.example.com" },
        net,
      ),
    ),
  ).toMatchObject({ code: "issuer-mismatch" });
  expect(
    await refusal(finishMcpAuthorization(pending, { code: "c", state: pending.state }, net)),
  ).toMatchObject({ code: "issuer-mismatch" });
  expect(net.seen).toEqual([]);
  await expect(
    finishMcpAuthorization(pending, { code: "c", state: pending.state, iss: ISSUER }, net),
  ).resolves.toMatchObject({ accessToken: TOKEN });
});

test("refuses a dynamically registered callback without issuer proof before exchange", async () => {
  const discovery = await discover({ authorization_response_iss_parameter_supported: undefined });
  const net = world();
  const { url, pending } = await beginMcpAuthorization(discovery, { ...begin, fetch: net.fetch });
  const callbackUrl = new URL(url).searchParams.get("redirect_uri")!;
  expect(callbackUrl).toBe(begin.redirectUri);
  expect(JSON.parse(net.seen[0]!.body!).redirect_uris).toEqual([callbackUrl]);
  const params = { code: "c", state: pending.state };
  for (const values of [[], [ISSUER, ISSUER]]) {
    const returned = new URLSearchParams(params);
    for (const issuer of values) returned.append("iss", issuer);
    expect(await refusal(finishMcpAuthorization(pending, returned, net))).toMatchObject({
      code: "issuer-mismatch",
    });
  }
  expect(net.seen).toHaveLength(1);
  await expect(
    finishMcpAuthorization(pending, { ...params, iss: ISSUER }, net),
  ).resolves.toMatchObject({
    accessToken: TOKEN,
  });
});

test("refuses a non-loopback HTTP MCP target before discovery", async () => {
  const net = world();
  expect(await refusal(discoverMcpAuthorization("http://mcp.example.com/mcp", net))).toMatchObject({
    code: "invalid-metadata",
    message: expect.stringContaining("HTTPS"),
  });
  expect(net.seen).toEqual([]);
});

test("reports access_denied as denied with the OAuth error", async () => {
  const pending = await signIn();
  const error = await refusal(
    finishMcpAuthorization(
      pending,
      { error: "access_denied", error_description: "The user said no", state: pending.state },
      world(),
    ),
  );
  expect(error).toMatchObject({
    code: "denied",
    oauthError: "access_denied",
    oauthErrorDescription: "The user said no",
  });
  expect(
    await refusal(
      finishMcpAuthorization(pending, { error: "server_error", state: pending.state }, world()),
    ),
  ).toMatchObject({ code: "failed", oauthError: "server_error" });
});

test("checks the state before an error, so a forged callback can't decline the sign-in", async () => {
  const pending = await signIn();
  for (const params of [
    { error: "access_denied", state: "forged" } as Record<string, string>,
    { error: "access_denied" },
    { error: "server_error", error_description: "boom" },
  ]) {
    const error = await refusal(finishMcpAuthorization(pending, params, world()));
    expect(error).toMatchObject({ code: "state-mismatch", oauthError: undefined });
  }
});

test("gives up on a token endpoint that stalls, within the request timeout", async () => {
  const pending = await signIn();
  const stalled: typeof globalThis.fetch = () => new Promise<Response>(() => {});
  const started = Date.now();
  expect(
    await refusal(
      finishMcpAuthorization(
        pending,
        { code: "c", state: pending.state, iss: ISSUER },
        { fetch: stalled, timeout: 50 },
      ),
    ),
  ).toMatchObject({ code: "timeout" });
  expect(Date.now() - started).toBeLessThan(2_000);

  // Headers arrive, then the body never ends.
  const trickle: typeof globalThis.fetch = async () =>
    new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode("{")) }));
  expect(
    await refusal(
      finishMcpAuthorization(
        pending,
        { code: "c", state: pending.state, iss: ISSUER },
        { fetch: trickle, timeout: 50 },
      ),
    ),
  ).toMatchObject({ code: "timeout" });
});

test("stops on the caller's signal and on discovery that stalls", async () => {
  const stalled: typeof globalThis.fetch = () => new Promise<Response>(() => {});
  const controller = new AbortController();
  const reason = new Error("stopped");
  const discovering = discoverMcpAuthorization(MCP, { fetch: stalled, signal: controller.signal });
  controller.abort(reason);
  await expect(discovering).rejects.toBe(reason);
  expect(
    await refusal(discoverMcpAuthorization(MCP, { fetch: stalled, timeout: 50 })),
  ).toMatchObject({ code: "timeout" });
});

test("refuses a response body past 256 KiB", async () => {
  const pending = await signIn();
  const huge = JSON.stringify({ access_token: "x".repeat(300 * 1024), token_type: "Bearer" });
  const { fetch } = world({ [`${ISSUER}/token`]: () => new Response(huge) });
  expect(
    await refusal(
      finishMcpAuthorization(pending, { code: "c", state: pending.state, iss: ISSUER }, { fetch }),
    ),
  ).toMatchObject({ code: "failed", message: expect.stringContaining("256 KiB") });
  const big = world({ [PRM_PATH]: () => new Response(huge) });
  expect(await refusal(discoverMcpAuthorization(MCP, { fetch: big.fetch }))).toMatchObject({
    code: "failed",
  });
});

test("refuses an expired sign-in", async () => {
  const pending = { ...(await signIn()), createdAt: Date.now() - 601_000 };
  expect(
    await refusal(
      finishMcpAuthorization(pending, { code: "c", state: pending.state, iss: ISSUER }, world()),
    ),
  ).toMatchObject({ code: "expired" });
});

test("refuses a token that isn't Bearer and keeps every secret out of messages", async () => {
  const pending = await signIn();
  const errors = [
    await refusal(
      finishMcpAuthorization(
        pending,
        { code: "auth-code", state: pending.state, iss: ISSUER },
        world({
          [`${ISSUER}/token`]: () => Response.json({ access_token: TOKEN, token_type: "mac" }),
        }),
      ),
    ),
    await refusal(
      finishMcpAuthorization(
        pending,
        { code: "auth-code", state: pending.state, iss: ISSUER },
        world({
          [`${ISSUER}/token`]: () =>
            Response.json(
              {
                error: "invalid_grant",
                error_description: `bad code auth-code ${pending.verifier}`,
              },
              { status: 400 },
            ),
        }),
      ),
    ),
  ];
  expect(errors.map((error) => error.code)).toEqual(["failed", "failed"]);
  expect(errors[1]).toMatchObject({ status: 400, oauthError: "invalid_grant" });
  for (const error of errors) {
    const { message, status, oauthError, oauthErrorDescription } = error;
    const text = JSON.stringify({ message, status, oauthError, oauthErrorDescription });
    for (const secret of [TOKEN, "auth-code", pending.verifier]) expect(text).not.toContain(secret);
  }
});

const AS_OAUTH = `${ISSUER}/.well-known/oauth-authorization-server`;
const AS_OPENID = `${ISSUER}/.well-known/openid-configuration`;
const TENANT = `${ISSUER}/tenant`;
const TENANT_URLS = [
  `${ISSUER}/.well-known/oauth-authorization-server/tenant`,
  `${ISSUER}/.well-known/openid-configuration/tenant`,
  `${ISSUER}/tenant/.well-known/openid-configuration`,
];
const tenantMetadata = { ...serverMetadata, issuer: TENANT };
const tenantResource = { ...resourceMetadata, authorization_servers: [TENANT] };
const rootResource = { ...resourceMetadata, resource: "https://mcp.example.com/" };

/**
 * Answers each URL after its own delay, or never. A silent URL loses its turn at 30% of `timeout`,
 * so 1,000 ms here stands for the default 10 s and 300 ms for its 3 s.
 */
function slowFetch(
  routes: Record<string, { after?: number; json?: unknown; error?: Error } | undefined>,
) {
  const seen: string[] = [];
  const aborted: string[] = [];
  let open = 0;
  let mostOpen = 0;
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const { after, json, error } = routes[url] ?? { after: 0 };
    seen.push(url);
    mostOpen = Math.max(mostOpen, ++open);
    return new Promise<Response>((resolve, reject) => {
      const timer =
        after === undefined
          ? undefined
          : setTimeout(() => {
              open--;
              if (error) reject(error);
              else resolve(json ? Response.json(json) : new Response(null, { status: 404 }));
              settled = true;
            }, after);
      let settled = false;
      init!.signal!.addEventListener("abort", () => {
        if (settled) return;
        clearTimeout(timer);
        aborted.push(url);
        reject(init!.signal!.reason);
      });
    });
  };
  return { seen, aborted, mostOpen: () => mostOpen, options: { fetch, timeout: 1_000 } };
}

test.each([
  {
    name: "path resource metadata",
    routes: { [PRM_PATH]: {}, [PRM_ROOT]: { after: 0, json: rootResource } },
    silent: [PRM_PATH],
    seen: [PRM_PATH, PRM_ROOT, AS_OAUTH],
  },
  {
    name: "OAuth server metadata",
    routes: { [AS_OAUTH]: {}, [AS_OPENID]: { after: 0, json: serverMetadata } },
    silent: [AS_OAUTH],
    seen: [PRM_PATH, AS_OAUTH, AS_OPENID],
  },
  {
    name: "the first of three server metadata URLs",
    routes: {
      [PRM_PATH]: { after: 0, json: tenantResource },
      [TENANT_URLS[0]!]: {},
      [TENANT_URLS[1]!]: { after: 0, json: tenantMetadata },
    },
    silent: [TENANT_URLS[0]],
    seen: [PRM_PATH, ...TENANT_URLS.slice(0, 2)],
  },
  {
    name: "the second of three server metadata URLs",
    routes: {
      [PRM_PATH]: { after: 0, json: tenantResource },
      [TENANT_URLS[1]!]: {},
      [TENANT_URLS[2]!]: { after: 0, json: tenantMetadata },
    },
    silent: [TENANT_URLS[1]],
    seen: [PRM_PATH, ...TENANT_URLS],
  },
  {
    name: "the first two of three server metadata URLs",
    routes: {
      [PRM_PATH]: { after: 0, json: tenantResource },
      [TENANT_URLS[0]!]: {},
      [TENANT_URLS[1]!]: {},
      [TENANT_URLS[2]!]: { after: 0, json: tenantMetadata },
    },
    silent: TENANT_URLS.slice(0, 2),
    seen: [PRM_PATH, ...TENANT_URLS],
  },
])("signs in past a silent URL and aborts it: $name", async ({ routes, silent, seen }) => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, json: resourceMetadata },
    [AS_OAUTH]: { after: 0, json: serverMetadata },
    ...routes,
  });
  await discoverMcpAuthorization(MCP, net.options);
  expect(net.seen).toEqual(seen);
  expect(net.aborted).toEqual(silent);
});

test("asks a slow server one URL at a time, in order", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 100 },
    [PRM_ROOT]: { after: 100, json: { ...tenantResource, resource: rootResource.resource } },
    [TENANT_URLS[0]!]: { after: 100 },
    [TENANT_URLS[1]!]: { after: 100, json: tenantMetadata },
  });
  await discoverMcpAuthorization(MCP, net.options);
  expect(net.seen).toEqual([PRM_PATH, PRM_ROOT, ...TENANT_URLS.slice(0, 2)]);
  expect(net.mostOpen()).toBe(1);
  expect(net.aborted).toEqual([]);
});

test.each([
  { name: "is slower still", root: { after: 600, json: rootResource } },
  {
    name: "names an insecure issuer",
    root: { after: 0, json: { ...rootResource, authorization_servers: ["http://issuer.example"] } },
  },
  { name: "is missing", root: { after: 0 } },
  { name: "drops the connection", root: { after: 0, error: new TypeError("fetch failed") } },
  {
    name: "is for another resource",
    root: { after: 0, json: { ...resourceMetadata, resource: "https://mcp.example.com/other" } },
  },
  { name: "never answers", root: {} },
])("still takes a very slow first URL when the next one $name", async ({ root }) => {
  const net = slowFetch({
    [PRM_PATH]: { after: 500, json: resourceMetadata },
    [PRM_ROOT]: root,
    [AS_OAUTH]: { after: 0, json: serverMetadata },
  });
  const discovery = await discoverMcpAuthorization(MCP, net.options);
  expect(discovery.resource).toBe(MCP);
  expect(net.seen).toEqual([PRM_PATH, PRM_ROOT, AS_OAUTH]);
});

test("keeps a later URL's refusal when the silent one turns out missing", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, json: resourceMetadata },
    [AS_OAUTH]: { after: 500 },
    [AS_OPENID]: { after: 0, json: { ...serverMetadata, issuer: "https://evil.example.com" } },
  });
  expect(await refusal(discoverMcpAuthorization(MCP, net.options))).toMatchObject({
    code: "issuer-mismatch",
  });
});

test("stops asking later URLs once an earlier hedged URL refuses", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, json: tenantResource },
    [TENANT_URLS[0]!]: { after: 750 },
    [TENANT_URLS[1]!]: {
      after: 0,
      json: { ...tenantMetadata, issuer: "https://evil.example.com" },
    },
    [TENANT_URLS[2]!]: { after: 0, json: tenantMetadata },
  });
  expect(await refusal(discoverMcpAuthorization(MCP, net.options))).toMatchObject({
    code: "issuer-mismatch",
  });
  expect(net.seen).toEqual([PRM_PATH, ...TENANT_URLS.slice(0, 2)]);
});

test("moves on at once from a dropped connection", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, error: new TypeError("fetch failed") },
    [PRM_ROOT]: { after: 0, json: rootResource },
    [AS_OAUTH]: { after: 0, json: serverMetadata },
  });
  expect((await discoverMcpAuthorization(MCP, net.options)).resource).toBe(rootResource.resource);
  expect(net.mostOpen()).toBe(1);
});

test("times out once when every URL is silent, and aborts them all", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, json: tenantResource },
    ...Object.fromEntries(TENANT_URLS.map((url) => [url, {}])),
  });
  const started = performance.now();
  expect(await refusal(discoverMcpAuthorization(MCP, net.options))).toMatchObject({
    code: "timeout",
    message: expect.stringContaining("within 1000 ms"),
  });
  // One timeout, not one per URL.
  expect(performance.now() - started).toBeLessThan(1_800);
  expect(net.aborted.sort()).toEqual([...TENANT_URLS].sort());
});

test("the caller's abort stops every open metadata request and starts no other", async () => {
  const net = slowFetch({
    [PRM_PATH]: { after: 0, json: tenantResource },
    [TENANT_URLS[0]!]: {},
    [TENANT_URLS[1]!]: {},
  });
  const controller = new AbortController();
  const reason = new Error("stopped");
  const discovering = discoverMcpAuthorization(MCP, { ...net.options, signal: controller.signal });
  setTimeout(() => controller.abort(reason), 450);
  await expect(discovering).rejects.toBe(reason);
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(net.seen).toEqual([PRM_PATH, ...TENANT_URLS.slice(0, 2)]);
  expect(net.aborted).toEqual(TENANT_URLS.slice(0, 2));
});
