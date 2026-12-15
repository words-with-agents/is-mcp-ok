// @vitest-environment happy-dom
import { createApp } from "vue";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import Panel from "../../app/devtools/Panel.vue";

it("retries a signed-out app and replaces the token form with its server information", async () => {
  vi.stubGlobal("location", new URL("http://localhost:5173"));
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    if (input.pathname !== "/mcp") return Response.json({});
    if (new Headers(init.headers).get("authorization") !== "Bearer example")
      return new Response(null, { status: 401 });
    const { method, id } = await new Request(input, init).json();
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    return Response.json({
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        serverInfo: { name: "Greeter", version: "1.0" },
      },
    });
  });
  const root = document.createElement("div");
  const app = createApp(Panel, { endpoint: "/mcp", base: "/" });
  onTestFinished(() => {
    app.unmount();
    vi.unstubAllGlobals();
  });
  app.mount(root);
  const server = () => root.querySelector('[aria-label="Server"]');
  await vi.waitFor(() => expect(server()?.textContent).toContain("Access token"));
  const token = root.querySelector<HTMLInputElement>("input[type=password]")!;
  token.value = "example";
  root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(token.value).toBe("");
  await vi.waitFor(() => expect(server()?.textContent).toContain("Greeter"));
  expect(root.querySelector("form")).toBeNull();
});
