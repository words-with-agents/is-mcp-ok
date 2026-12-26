// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import Panel from "../../app/devtools/Panel.client.vue";

const live = { session: "session" };

function serve(locked = "/mcp", tools?: object[], held?: () => Promise<void>) {
  const calls: Request[] = [];
  vi.stubGlobal("location", new URL("http://localhost:5173"));
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit) => {
    if (input === "./config.json") return Response.json({ endpoint: "/mcp", base: "/" });
    const request = new Request(input, init);
    if (request.method === "GET") return Response.json({ mcp: { path: "__mcp" } });
    calls.push(request);
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    const path = new URL(request.url).pathname;
    if (path === locked && !request.headers.has("authorization"))
      return new Response(null, { status: 401 });
    const { method, id } = await request.json();
    if (method !== "initialize" && request.headers.get("mcp-session-id") !== live.session)
      return new Response(null, { status: 404 });
    if (method === "tools/call") return Response.json({ id, result: { content: [] } });
    if (method === "tools/list") await held?.();
    if (method === "tools/list") return Response.json({ id, result: { tools } });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    return Response.json(
      {
        id,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: tools ? { tools: {} } : {},
          serverInfo: { name: path === "/mcp" ? "Greeter" : "DevTools", version: "1.0" },
          instructions: "Local server details",
        },
      },
      { headers: { "mcp-session-id": live.session } },
    );
  });
  onTestFinished(() => vi.unstubAllGlobals());
  return calls;
}

function mount() {
  const root = document.createElement("div");
  const app = createApp(Panel, { endpoint: "/mcp", base: "/" });
  onTestFinished(() => app.unmount());
  app.mount(root);
  const server = () => root.querySelector('[aria-label="Server"]');
  const token = () => root.querySelector<HTMLInputElement>("input[type=password]")!;
  function submit(value: string) {
    const field = token();
    field.value = value;
    root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(field.value).toBe("");
  }
  async function click(selector: string) {
    root.querySelector<HTMLButtonElement>(selector)!.click();
    await nextTick();
  }
  return { root, server, token, submit, click };
}

it("keeps an unmarked tool inspectable and explains why Run is unavailable", async () => {
  serve("", [{ name: "write", description: "Update a record." }]);
  const { root, click } = mount();
  await vi.dynamicImportSettled();
  await vi.waitFor(() => expect(root.querySelector(".mc-entry")).toBeTruthy());
  await click(".mc-entry");
  expect(root.textContent).toContain("Update a record.");
  expect(root.textContent).toContain("Inspection only");
  expect(root.querySelector(".mc-run")).toBeNull();
});

it("offers no Run from an account's remembered tools until their refresh confirms them", async () => {
  let refresh = Promise.withResolvers<void>();
  refresh.resolve();
  const tools = [{ name: "look", annotations: { readOnlyHint: true } }];
  const calls = serve("", tools, () => refresh.promise);
  const { root, click } = mount();
  const run = () => root.querySelector(".mc-run");
  async function swap() {
    await click(".mc-accounts button");
    await click("aside button:not([aria-current])");
  }
  await vi.waitFor(() => expect(run()).toBeTruthy());
  await vi.waitFor(() => expect(calls).toHaveLength(5));
  await new Promise((resolve) => setTimeout(resolve));
  await swap();
  await vi.waitFor(() => expect(run()).toBeTruthy());
  refresh = Promise.withResolvers();
  await swap();
  expect(root.querySelector(".mc-entry")?.textContent).toContain("look");
  await vi.waitFor(() => expect(calls).toHaveLength(7));
  expect(run()).toBeNull();
  expect(root.textContent).toContain("once its list has refreshed");
  tools[0]!.annotations.readOnlyHint = false;
  refresh.resolve();
  await vi.waitFor(() => expect(root.querySelector(".mc-page[aria-busy=false]")).toBeTruthy());
  expect(run()).toBeNull();
});

it("keeps the inputs when the server's session ends, and sends the call on the next press", async () => {
  const calls = serve("", [
    {
      name: "look",
      annotations: { readOnlyHint: true },
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    },
  ]);
  const { root, click } = mount();
  await vi.waitFor(() => expect(root.querySelector(".mc-run")).toBeTruthy());
  await click(".mc-tool-tabs button:last-child");
  const field = root.querySelector<HTMLInputElement>(".mc-arguments input")!;
  field.value = "abc-123";
  field.dispatchEvent(new Event("input"));
  await nextTick();
  live.session = "restarted";
  onTestFinished(() => void (live.session = "session"));
  await click(".mc-run");
  await vi.waitFor(() =>
    expect(root.querySelector(".mc-results")?.textContent).toContain("probably did not run"),
  );
  expect(root.querySelector(".mc-arguments input")).toBe(field);
  expect(field.value).toBe("abc-123");
  const before = calls.length;
  await click(".mc-run");
  await vi.waitFor(() => expect(root.querySelector(".mc-results [role=alert]")).toBeNull());
  await vi.waitFor(() => expect(calls).toHaveLength(before + 1));
  expect(calls.at(-1)?.headers.get("mcp-session-id")).toBe("restarted");
});

it("retries a signed-out app and replaces the token form with its server information", async () => {
  serve();
  const { root, server, submit } = mount();
  await vi.waitFor(() => expect(server()?.textContent).toContain("Access token"));
  submit("example");
  await vi.waitFor(() => expect(server()?.textContent).toContain("Greeter"));
  expect(root.querySelector("form")).toBeNull();
});

it("reconnects a public app and isolates credentials when switching to a locked DevTools server", async () => {
  const calls = serve("/__devtools/__mcp");
  const { server, token, submit, click } = mount();
  await vi.waitFor(() => expect(server()?.textContent).toContain("Reconnect with a token"));
  await click(".mc-run");
  expect(server()?.textContent).toContain("Local server details");
  submit("app-token");
  await vi.waitFor(() => expect(server()?.textContent).toContain("Reconnect with a token"));
  await click(".mc-run");
  token().value = "unsent";
  await click(".mc-accounts button");
  await click("aside button:last-child");
  expect(server()?.textContent).toContain("http://localhost:5173/__devtools/__mcp");
  expect(token().value).toBe("");
  submit("dev-token");
  await vi.waitFor(() => expect(server()?.textContent).toContain("DevTools 1.0"));
  const credentials = calls.flatMap((request) => {
    const token = request.headers.get("authorization");
    return token ? [[new URL(request.url).pathname, token]] : [];
  });
  expect(credentials).toEqual([
    ["/mcp", "Bearer app-token"],
    ["/mcp", "Bearer app-token"],
    ["/__devtools/__mcp", "Bearer dev-token"],
    ["/__devtools/__mcp", "Bearer dev-token"],
  ]);
});

it("keeps a cached page alive and closes its sessions when the iframe leaves", async () => {
  const calls = serve();
  const root = document.createElement("div");
  root.id = "app";
  document.body.append(root);
  onTestFinished(() => root.remove());
  await import("../../app/devtools/main");
  await vi.waitFor(() => expect(calls).toHaveLength(3));
  window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  expect(root.querySelector(".mc-client")).toBeTruthy();
  expect(calls).toHaveLength(3);
  window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
  expect(root.querySelector(".mc-client")).toBeNull();
  expect(calls.at(-1)?.method).toBe("DELETE");
});
