// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the inspector runs without Nuxt
import { reactive } from "vue";
import { createRequester, McpFetchError, McpRpcError, readBody } from "../../../src/fetch";
import { isRecord, parseJson } from "../../../src/json";
import { isLoopback } from "../../../src/oauth";
import type { McpClientAdapter, McpConnection, McpOutcome } from "./client";

const lists = {
  tools: ["tools/list", "tools"],
  prompts: ["prompts/list", "prompts"],
  resources: ["resources/list", "resources"],
  "resource-templates": ["resources/templates/list", "resourceTemplates"],
} as const;

// Vite's hub advertises its own HTTP service relative to its connection descriptor.
// An optional sidecar can change the port on loopback, never the host.
async function discover(base: string, signal: AbortSignal) {
  const hub = new URL(base + "__devtools/", location.origin);
  if (hub.origin !== location.origin) return;
  const response = await fetch(new URL("__connection.json", hub), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) return;
  const meta = parseJson(await readBody(response.body, { left: 1024 * 1024 }));
  if (!isRecord(meta) || !isRecord(meta.mcp)) return;
  const { path, port } = meta.mcp;
  if (typeof path !== "string" || !path || /[?#\\]/.test(path)) return;
  const route = new URL(path, hub);
  if (route.origin !== hub.origin || route.username || route.password) return;
  if (port !== undefined) {
    if (
      !isLoopback(hub) ||
      typeof port !== "number" ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    )
      return;
    route.port = String(port);
  }
  if (route.origin === hub.origin && !route.pathname.startsWith(hub.pathname)) return;
  return route;
}

function openSession(connection: McpConnection, bearer?: string) {
  const controller = new AbortController();
  const state = { id: 0 };
  const url = new URL(connection.url);
  function requester(signal?: AbortSignal) {
    return createRequester(
      url,
      {
        signal,
        headers: bearer ? { authorization: `Bearer ${bearer}` } : undefined,
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            credentials: connection.id === "app" ? "same-origin" : "omit",
            keepalive: init?.method === "DELETE",
          }),
      },
      state,
    );
  }

  async function run<T>(
    task: (request: ReturnType<typeof createRequester>) => Promise<T>,
    signal?: AbortSignal,
  ) {
    const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    active.throwIfAborted();
    try {
      return await task(requester(active));
    } catch (error) {
      if (active.aborted) throw active.reason;
      const status = error instanceof McpFetchError && error.status;
      if (status === 401 || status === 403) {
        connection.status = "signed-out";
        connection.secondary =
          status === 401 ? "Sign in to this server." : "This server denied access.";
      } else if (status === 404 || connection.status === "authorizing") {
        connection.status = "failed";
        connection.secondary =
          status === 404 ? "Server or session not found." : "Could not connect to this server.";
      }
      throw error;
    }
  }

  return {
    run,
    async initialize() {
      const result = await run((client) => client.initialize());
      controller.signal.throwIfAborted();
      const { protocolVersion, serverInfo, instructions } = result;
      const capabilities = isRecord(result.capabilities) ? result.capabilities : {};
      connection.server = {
        name: serverInfo?.name ?? connection.label,
        title: serverInfo?.title,
        description:
          typeof serverInfo?.description === "string" ? serverInfo.description : undefined,
        version: serverInfo?.version,
        protocolVersion,
        instructions,
        capabilities: {
          tools: isRecord(capabilities.tools),
          prompts: isRecord(capabilities.prompts),
          resources: isRecord(capabilities.resources),
        },
      };
      connection.status = "connected";
    },
    close() {
      controller.abort();
      void requester().close();
    },
  };
}

function item(result: unknown) {
  if (!isRecord(result)) throw new TypeError("Expected an MCP object.");
  return result;
}

export function createInspectorClient(endpoint: string, base: string) {
  const url = new URL(endpoint, location.origin);
  if (url.origin !== location.origin || url.username || url.password)
    throw new TypeError("Expected an MCP endpoint on this origin.");
  // Discovery only admits this origin or the same loopback host on another port.
  const canAuthenticate = url.protocol === "https:" || isLoopback(url);
  const discovery = new AbortController();
  const connections = reactive<McpConnection[]>([]);
  const sessions = new Map<string, ReturnType<typeof openSession>>();

  async function retry(id: string, token?: string) {
    const connection = connections.find((entry) => entry.id === id);
    if (!connection || discovery.signal.aborted) return;
    sessions.get(id)?.close();
    connection.status = "authorizing";
    connection.secondary = undefined;
    connection.server = undefined;
    const session = openSession(connection, canAuthenticate ? token?.trim() : undefined);
    sessions.set(id, session);
    try {
      await session.initialize();
    } catch {
      // The connection exposes a safe retry state. Other servers can still be used.
    }
  }

  function add(id: string, label: string, service: URL) {
    connections.push({ id, label, url: service.href, status: "authorizing" });
    void retry(id);
  }
  add("app", "Your app", url);
  void discover(base, discovery.signal)
    .then((service) => {
      if (service && service.href !== url.href && !discovery.signal.aborted)
        add("devtools", "Vite DevTools", service);
    })
    .catch(() => {
      // The hub may be disabled or unreachable. Only the configured server is required.
    });

  async function execute(
    id: string,
    method: string,
    params: object,
    signal: AbortSignal,
  ): Promise<McpOutcome> {
    const start = performance.now();
    const result = await sessions
      .get(id)!
      .run((client) => client.request(method, params, item), signal);
    return { result, durationMs: Math.round(performance.now() - start) };
  }

  const client: McpClientAdapter = {
    connections,
    async list({ id, kind }, signal) {
      const [method, key] = lists[kind];
      try {
        return await sessions
          .get(id)!
          .run((client) => client.list(method, key, (items) => items.map(item)), signal);
      } catch (error) {
        // Servers can expose fixed resources without implementing resource templates.
        if (kind === "resource-templates" && error instanceof McpRpcError && error.code === -32601)
          return [];
        throw error;
      }
    },
    call: ({ id, tool: name, arguments: args }, signal) =>
      execute(id, "tools/call", { name, arguments: args }, signal),
    prompt: ({ id, name, arguments: args }, signal) =>
      execute(id, "prompts/get", { name, arguments: args }, signal),
    read: ({ id, uri }, signal) => execute(id, "resources/read", { uri }, signal),
  };
  return {
    ...client,
    retry,
    canAuthenticate,
    dispose() {
      discovery.abort();
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
  };
}
