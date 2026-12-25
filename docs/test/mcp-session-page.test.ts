// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick, onMounted, ref } from "vue";
import { expect, test, vi } from "vite-plus/test";

// The config's ViteHub module is only a name in `modules` here; loading it would set up the whole build.
vi.mock("vite-hub/nuxt", () => ({ default: "vite-hub/nuxt" }));
vi.mock("~/components/Mcp.vue", () => ({ default: {} }));
vi.mock("~/components/SiteTop.vue", () => ({ default: { render: () => null } }));
vi.mock("~/components/CopyIcon.vue", () => ({ default: { render: () => null } }));
const openSessionLink = vi.fn(async (_link: string) => ({ state: "invalid", errors: [] }));
vi.mock("~/utils/mcpSession", () => ({ openSessionLink }));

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

test("a link opens on the prerendered page, whose fragment is back only after hydration", async () => {
  let ready = () => {};
  vi.stubGlobal("ref", ref);
  vi.stubGlobal("onMounted", onMounted);
  vi.stubGlobal("onNuxtReady", (callback: () => void) => (ready = callback));
  vi.stubGlobal("useSeoMeta", () => {});
  const { default: page } = await import("../app/pages/session.vue");
  // A plain object: happy-dom fires `hashchange` on `replaceState`, which no browser does.
  const address = { href: "https://ismcpok.dev/session", hash: "" };
  vi.stubGlobal("location", address);
  const app = createApp(defineComponent({ render: () => h(page) }));
  app.mount(document.createElement("div"));
  await nextTick();

  // As Nuxt's router restores it: no `hashchange`.
  Object.assign(address, { href: "https://ismcpok.dev/session#s=code", hash: "#s=code" });
  ready();

  await vi.waitFor(() => expect(openSessionLink).toHaveBeenCalledWith(address.href));
  app.unmount();
});
