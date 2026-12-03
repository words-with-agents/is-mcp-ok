import { defineNuxtConfig } from "nuxt/config";
import viteHubNuxt from "vite-hub/nuxt";

export default defineNuxtConfig({
  compatibilityDate: "2026-11-01",
  modules: ["@nuxt/ui", "@ui-sdk/vue/nuxt", "@vite-hub/kit/nuxt", viteHubNuxt],
  vitehub: {
    name: "is-mcp-ok",
    host: "cloudflare",
    publicUrl: "https://ismcpok.dev",
    health: true,
    comments: false,
    // server/databases/default.ts: the daily counts of checks and sign-ins.
    database: true,
    // /api/mcp takes a few checks a minute per address.
    rateLimit: true,
    // `vitehub deploy` requests these after an upload, with the health route.
    deploy: { check: ["/"] },
  },
  css: ["~/assets/css/main.css"],
  // Geist and Geist Mono, the variable fonts the page is drawn in. Left to its provider, @nuxt/fonts would serve
  // static cuts from Google and strip the stylesheet's own.
  fonts: {
    families: [
      { name: "Geist", src: "/fonts/geist.woff2", weight: "100 900", global: true },
      { name: "Geist Mono", src: "/fonts/geist-mono.woff2", weight: "100 900", global: true },
    ],
  },
  // The page and the kit read the theme from `data-theme` on <html>, and Nuxt UI from its class; one stored choice
  // sets both.
  colorMode: { storageKey: "theme", dataValue: "theme" },
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      title: "is-mcp-ok",
      meta: [
        {
          name: "description",
          content:
            "Paste an MCP server's URL and see what Claude, ChatGPT, Cursor and 6 other clients do with its tools, worst problem first.",
        },
      ],
      // ui-sdk prepends its runtime `<style id="ui-sdk-…">` tags to <head>, which would declare the kit's layer before
      // Preflight's `base` and let `button { font: inherit; color: inherit }` beat its parts. It places them after a
      // style whose id starts with `ui-sdk-`, so this one goes first and fixes the order.
      style: [
        {
          id: "ui-sdk-layer-order",
          textContent: "@layer properties, theme, base, ui-sdk, components, utilities;",
          tagPriority: "critical",
        },
      ],
    },
  },
  routeRules: {
    // The check's URL is in the query (`/?url=`), and a sign-in comes back with its code there (`/?code=…`): neither
    // leaves in a Referer.
    "/": { headers: { "referrer-policy": "no-referrer" } },
  },
});
