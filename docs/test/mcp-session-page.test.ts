// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick, onMounted, ref, shallowRef } from "vue";
import { expect, test, vi } from "vite-plus/test";
import type { McpCheck } from "../app/lib/mcp.ts";
import type { McpSessionOutcome } from "../app/utils/mcpSession.ts";

// The config's ViteHub module is only a name in `modules` here; loading it would set up the whole build.
vi.mock("vite-hub/nuxt", () => ({ default: "vite-hub/nuxt" }));
const shown = vi.fn();
vi.mock("~/components/Mcp.vue", () => ({
  default: { props: ["result"], render: (page: { result: unknown }) => shown(page.result) },
}));
vi.mock("~/components/SiteTop.vue", () => ({ default: { render: () => null } }));
vi.mock("~/components/CopyIcon.vue", () => ({ default: { render: () => null } }));
const openSessionLink = vi.fn(async (_link: string): Promise<McpSessionOutcome> => ({
  state: "invalid",
  errors: [],
}));
vi.mock("~/utils/mcpSession", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app/utils/mcpSession.ts")>()),
  openSessionLink,
}));

// A cold Worker made this page, the same for everyone, wait to be rendered.
test("the session page is prerendered and keeps its headers", async () => {
  const { default: config } = await import("../nuxt.config.ts");
  expect(config.routeRules?.["/session"]).toEqual({
    prerender: true,
    headers: {
      link: '</session.md>; rel="alternate"; type="text/markdown"',
      "referrer-policy": "no-referrer",
    },
  });
});

async function mount() {
  let ready = () => {};
  vi.stubGlobal("nextTick", nextTick);
  vi.stubGlobal("ref", ref);
  vi.stubGlobal("shallowRef", shallowRef);
  vi.stubGlobal("onMounted", onMounted);
  vi.stubGlobal("onNuxtReady", (callback: () => void) => (ready = callback));
  vi.stubGlobal("useSeoMeta", () => {});
  const { default: page } = await import("../app/pages/session.vue");
  // A plain object: happy-dom fires `hashchange` on `replaceState`, which no browser does.
  const address = {
    href: "https://ismcpok.dev/session",
    pathname: "/session",
    search: "",
    hash: "",
  };
  vi.stubGlobal("location", address);
  const app = createApp(defineComponent({ render: () => h(page) }));
  const root = document.createElement("div");
  app.mount(root);
  await nextTick();

  // As Nuxt's router restores it: no `hashchange`.
  Object.assign(address, { href: "https://ismcpok.dev/session#s=code", hash: "#s=code" });
  ready();
  return { address, app, root };
}

test("a link opens on the prerendered page, whose fragment is back only after hydration", async () => {
  const { address, app } = await mount();
  await vi.waitFor(() => expect(openSessionLink).toHaveBeenCalledWith(address.href));
  app.unmount();
});

test("a session's report reaches the view as it was built, since a deep proxy slows every read", async () => {
  const report = { toolCount: 0 } as McpCheck;
  openSessionLink.mockResolvedValueOnce({ state: "done", report });
  const { app } = await mount();
  await vi.waitFor(() => expect(shown).toHaveBeenCalled());
  expect(shown.mock.lastCall?.[0]).toBe(report);
  app.unmount();
});

test("a file replaces a broken link and describes errors on the picker without exposing input", async () => {
  const { app, root } = await mount();
  const replace = vi.spyOn(history, "replaceState");
  try {
    await vi.waitFor(() => expect(root.textContent).toContain("Get a new link"));
    const input = root.querySelector("input")!;
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    Object.defineProperty(input, "files", {
      value: [new File(["private-sentinel"], "example.json")],
    });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(root.textContent).toContain("invalid JSON"));
    expect(replace).toHaveBeenCalledWith(history.state, "", "/session");
    const retry = root.querySelector("input")!;
    expect(retry.getAttribute("aria-invalid")).toBe("true");
    expect(retry.getAttribute("aria-describedby")).toBe(root.querySelector("[role=alert]")!.id);
    expect(root.textContent).not.toContain("private-sentinel");
    expect(root.textContent).not.toContain("Get a new link");
  } finally {
    replace.mockRestore();
    app.unmount();
  }
});
