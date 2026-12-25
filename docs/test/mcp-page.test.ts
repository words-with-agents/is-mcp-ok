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
