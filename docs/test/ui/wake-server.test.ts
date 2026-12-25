// @vitest-environment happy-dom
import * as vue from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import "../setup";
import Index from "../../app/pages/index.vue";

const SERVER = "https://mcp.example.com/mcp";

const request = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
const scan = vi.fn<(path: string, options: { body: unknown }) => Promise<never>>();
let unmount: (() => void) | undefined;

beforeEach(() => {
  request.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  scan.mockReset().mockReturnValue(new Promise<never>(() => {}));
});
afterEach(() => unmount?.());

/** The page itself, with what Nuxt auto-imports into it. */
async function open(url?: string) {
  const route = vue.reactive<{ query: Record<string, string> }>({ query: url ? { url } : {} });
  const { computed, onMounted, watch } = vue;
  for (const [name, value] of Object.entries({
    computed,
    onMounted,
    watch,
    onNuxtReady: () => {},
    useRoute: () => route,
    useRequestURL: () => new URL("https://ismcpok.dev/"),
    useHead: () => {},
    useSeoMeta: () => {},
    navigateTo: (to: { query: Record<string, string> }) => (route.query = to.query),
    $fetch: scan,
    fetch: request,
  }))
    vi.stubGlobal(name, value);
  const root = document.createElement("div");
  document.body.append(root);
  const app = vue.createApp(Index);
  app.mount(root);
  unmount = () => {
    app.unmount();
    root.remove();
  };
  await vue.nextTick();
  return root;
}

function type(root: HTMLElement, value: string) {
  const field = root.querySelector<HTMLInputElement>("#mcp-url")!;
  field.dispatchEvent(new Event("focusin", { bubbles: true }));
  for (let end = 1; end <= value.length; end++) {
    field.value = value.slice(0, end);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  return field;
}

it("wakes the server once, when the visitor reaches for the form", async () => {
  const root = await open();
  expect(request).not.toHaveBeenCalled();

  const field = type(root, SERVER);
  field.dispatchEvent(new Event("focusin", { bubbles: true }));
  root.querySelector(".mc-try button")!.dispatchEvent(new Event("pointerenter"));
  expect(request.mock.calls).toEqual([["/api/fixtures/mcp/control", { method: "OPTIONS" }]]);
});

it("wakes the server when the visitor points at an example", async () => {
  const root = await open();
  root.querySelector(".mc-try button")!.dispatchEvent(new Event("pointerenter"));
  expect(request).toHaveBeenCalledTimes(1);
});

it("wakes the server on typing when the field had focus before the page was ready", async () => {
  const root = await open();
  root.querySelector("#mcp-url")!.dispatchEvent(new Event("input", { bubbles: true }));
  expect(request).toHaveBeenCalledTimes(1);
});

it("sends only the check for a report link", async () => {
  await open(SERVER);
  expect(scan).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

it.each([
  ["fails", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["never answers", () => new Promise<Response>(() => {})],
])("checks as usual when the wake-up %s", async (_, answer) => {
  request.mockImplementation(answer);
  const unhandled = vi.fn<(reason: unknown) => void>();
  process.on("unhandledRejection", unhandled);
  const root = await open();
  type(root, SERVER).form!.requestSubmit();
  expect(scan).toHaveBeenCalledWith("/api/mcp", { method: "POST", body: { url: SERVER } });
  await new Promise((resolve) => setTimeout(resolve));
  process.off("unhandledRejection", unhandled);
  expect(request).toHaveBeenCalledTimes(1);
  expect(unhandled).not.toHaveBeenCalled();
});
