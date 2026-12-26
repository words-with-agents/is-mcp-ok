// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the inspector runs without Nuxt
import { reactive, shallowRef } from "vue";
import {
  createRequester,
  McpFetchError,
  McpRpcError,
  readBody,
  toolReadOnlyHints,
} from "../../../src/fetch";
import { isRecord, parseJson } from "../../../src/json";
import { isLoopback } from "../../../src/oauth";
import type { McpClientAdapter, McpConnection, McpOutcome } from "./client";
import type { McpItem } from "./items";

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
  const hints = shallowRef<Map<string, boolean>>();
  let revision = 0;
  let failed = false;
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
      // Servers without resource templates answer that the method is unknown.
      failed ||= !(error instanceof McpRpcError && error.code === -32601);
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
    /** Whether a request got no usable answer, which can mean that the server lost the session. */
    get failed() {
      return failed;
    },
    canCall: (name: string) => connection.status === "connected" && hints.value?.get(name) === true,
    async listTools(signal: AbortSignal, onPage?: (items: McpItem[]) => void) {
      const current = ++revision;
      hints.value = undefined;
      const tools = await run(
        (client) => client.list("tools/list", "tools", (items) => items.map(item), onPage),
        signal,
      );
      signal.throwIfAborted();
      if (current === revision) hints.value = toolReadOnlyHints(tools);
      return tools;
    },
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

  return {
    ...adapter(connections, sessions),
    retry,
    canAuthenticate,
    dispose() {
      discovery.abort();
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
  };
}

function adapter(
  connections: McpConnection[],
  sessions: Map<string, ReturnType<typeof openSession>>,
) {
  async function execute(
    id: string,
    method: string,
    params: { name: string; arguments: Record<string, unknown> } | { uri: string },
    signal: AbortSignal,
  ): Promise<McpOutcome> {
    const start = performance.now();
    const result = await sessions
      .get(id)!
      .run((client) => client.request(method, params, item), signal);
    return { result, durationMs: Math.round(performance.now() - start) };
  }

  function callRestriction(id: string, tool: string) {
    if (!sessions.get(id)?.canCall(tool))
      return "Inspection only. The server must mark every entry for this tool as read-only.";
  }

  const client: McpClientAdapter = {
    callRestriction,
    connections,
    async list({ id, kind }, signal, onPage) {
      if (kind === "tools") return sessions.get(id)!.listTools(signal, onPage);
      const templates = kind === "resource-templates";
      const method = templates ? "resources/templates/list" : `${kind}/list`;
      const key = templates ? "resourceTemplates" : kind;
      try {
        return await sessions
          .get(id)!
          .run((client) => client.list(method, key, (items) => items.map(item)), signal);
      } catch (error) {
        // Servers can expose fixed resources without implementing resource templates.
        if (templates && error instanceof McpRpcError && error.code === -32601) return [];
        throw error;
      }
    },
    async call({ id, tool: name, arguments: args }, signal) {
      const restriction = callRestriction(id, name);
      if (restriction) throw new Error(restriction);
      return execute(id, "tools/call", { name, arguments: args }, signal);
    },
    prompt: ({ id, name, arguments: args }, signal) =>
      execute(id, "prompts/get", { name, arguments: args }, signal),
    read: ({ id, uri }, signal) => execute(id, "resources/read", { uri }, signal),
  };
  return client;
}

/** Public servers run in an isolated browser session without the DevTools discovery or credentials. */
export function openCatalog(endpoint: string) {
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new TypeError("Expected a public HTTPS server.");
  const connection = reactive<McpConnection>({
    id: "public",
    label: url.host,
    url: url.href,
    status: "authorizing",
  });
  const session = openSession(connection);
  const client = adapter([connection], new Map([[connection.id, session]]));
  if (!url.search && !url.hash) {
    try {
      client.drafts = window.localStorage;
    } catch {
      // Storage can be disabled. Inputs still work for this visit.
    }
  }
  return {
    client,
    get failed() {
      return session.failed;
    },
    initialize: () => session.initialize(),
    dispose: () => session.close(),
  };
}
