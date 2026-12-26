import { expect, test, vi } from "vite-plus/test";

// The config's ViteHub module is only a name in `modules` here; loading it would set up the whole build.
vi.mock("vite-hub/nuxt", () => ({ default: "vite-hub/nuxt" }));
const { default: config } = await import("../nuxt.config.ts");

test.each(["?url=https%3A%2F%2Fmcp.example.com%2Fmcp%3Fprivate%3D1", "?code=secret&state=pending"])(
  "the check page's HTML response suppresses referrers for %s",
  (query) => {
    const { pathname } = new URL(`https://ismcpok.dev/${query}`);
    expect(config.routeRules?.[pathname]?.headers?.["referrer-policy"]).toBe("no-referrer");
  },
);

// A Worker that has to start first takes a second or more to answer.
test("the check page is built as a static file", () => {
  expect(config.routeRules?.["/"]?.prerender).toBe(true);
});

// Report links carry a server's URL and a sign-in's code, which the Worker's request logs would otherwise keep.
test("the Worker runs first on `/`, and its logs drop query strings", () => {
  const wrangler = config.nitro?.cloudflare?.wrangler;
  expect(wrangler?.assets?.run_worker_first).toEqual(["/"]);
  expect(wrangler?.observability?.redact_query_string).toBe(true);
});

test("the docs' routes load on their first request, not with the Worker", () => {
  const docs = "/node_modules/@vite-hub/docs/dist/runtime/server";
  const handlers: { route: string; handler: string; middleware?: boolean; lazy?: boolean }[] = [
    { route: "/mcp", handler: `${docs}/mcp.js` },
    { route: "/**", handler: `${docs}/markdown.js`, middleware: true },
    { route: "/api/_nuxt_icon/:collection", handler: "/node_modules/@nuxt/icon/dist/api" },
  ];
  const init = (list: typeof handlers) =>
    config.hooks?.["nitro:init"]?.({ options: { handlers: list } } as never);
  init(handlers);
  expect(handlers.map(({ lazy }) => lazy)).toEqual([true, undefined, undefined]);
  expect(() => init(handlers.slice(2))).toThrow("Found no route of @vite-hub/docs");
});

test("the Worker compiles a module when it is first imported", () => {
  expect(config.nitro?.cloudflare?.wrangler?.compatibility_flags).toEqual(["new_module_registry"]);
});
