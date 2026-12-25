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

// A cold Worker made this page, the same for everyone, wait to be rendered.
test("the session page is prerendered and keeps its headers", () => {
  expect(config.routeRules?.["/session"]).toEqual({
    prerender: true,
    headers: {
      link: '</session.md>; rel="alternate"; type="text/markdown"',
      "referrer-policy": "no-referrer",
    },
  });
});
