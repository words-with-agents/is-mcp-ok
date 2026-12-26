import { defineNuxtConfig } from "nuxt/config";
import viteHubNuxt from "vite-hub/nuxt";

export default defineNuxtConfig({
  compatibilityDate: "2026-11-01",
  // Nuxt's template types and the app must use the same Vue when the package has its own peer.
  typescript: { tsConfig: { compilerOptions: { paths: { vue: ["../node_modules/vue"] } } } },
  modules: [
    "vite-doctor/nuxt",
    "@nuxt/ui",
    "@ui-sdk/vue/nuxt",
    "@vite-hub/kit/nuxt",
    viteHubNuxt,
    "vite-hub/docs/nuxt",
  ],
  vitehub: {
    name: "is-mcp-ok",
    host: "cloudflare",
    publicUrl: "https://ismcpok.dev",
    console: true,
    health: true,
    // server/databases/default.ts: the daily counts of checks and sign-ins.
    database: true,
    // /api/mcp takes a few checks a minute per address.
    rateLimit: true,
    // `vitehub deploy` requests these after an upload, with the health route.
    deploy: { check: ["/", "/docs"] },
  },
  nitro: {
    cloudflare: {
      wrangler: {
        // The older registry compiles every uploaded module before the first answer, imported or not. The new one is
        // the default from the compatibility date 2026-11-17, later than the one ViteHub writes.
        compatibility_flags: ["new_module_registry"],
        assets: { run_worker_first: ["/"] },
        observability: { enabled: true, redact_query_string: true },
      },
    },
  },
  hooks: {
    // @vite-hub/docs registers its routes to load with the Worker, so /api/mcp waited for Shiki and the Markdown parser.
    "nitro:init"(nitro) {
      const routes = nitro.options.handlers.filter(
        ({ middleware, handler }) => !middleware && handler.includes("/@vite-hub/docs/"),
      );
      if (routes.length === 0) throw new Error("Found no route of @vite-hub/docs to load lazily");
      for (const route of routes) route.lazy = true;
    },
  },
  // content/docs, served at /docs: the guide, and the reference of the CLI, the clients and every Diagnostic Code the
  // check links to.
  docs: {
    // The Gap grid mark, filled with the text color in light and dark.
    site: { name: "is-mcp-ok", url: "https://ismcpok.dev", logo: "/logo.svg" },
    // New readers open the guide first.
    start: { section: "guide" },
    github: { repo: "words-with-agents/is-mcp-ok", dir: "docs/content" },
    // The app's own page, next to every docs page.
    sitemap: ["/"],
    // At the foot of the docs sidebar, next to GitHub and the theme button.
    socials: [{ label: "@_onmax on X", to: "https://x.com/_onmax", icon: "i-simple-icons-x" }],
  },
  css: ["~/assets/css/main.css"],
  // Geist and Geist Mono, the variable fonts the page is drawn in, for every page and the docs' OG images. Left to its
  // provider, @nuxt/fonts would serve static cuts from Google and strip the stylesheet's own.
  fonts: {
    families: [
      { name: "Geist", src: "/fonts/geist.woff2", weight: "100 900", global: true },
      { name: "Geist Mono", src: "/fonts/geist-mono.woff2", weight: "100 900", global: true },
    ],
  },
  // The page and the kit read the theme from `data-theme` on <html>, and Nuxt UI from its class; one stored choice
  // sets both.
  colorMode: { storageKey: "theme", dataValue: "theme", disableTransition: true },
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
      // The SVG follows the system theme, the ICO is for browsers without SVG icons.
      link: [
        { rel: "icon", href: "/logo.svg", type: "image/svg+xml" },
        { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      ],
      // ui-sdk prepends its runtime `<style id="ui-sdk-…">` tags to <head>, which would declare the kit's layer before
      // Preflight's `base` and let `button { font: inherit; color: inherit }` beat its parts. It places them after a
      // style whose id starts with `ui-sdk-`, so this one goes first and fixes the order.
      style: [
        {
          id: "ui-sdk-layer-order",
          textContent: "@layer properties, theme, base, ui-sdk, comark, components, utilities;",
          tagPriority: "critical",
        },
      ],
    },
  },
  $development: {
    vitehub: { console: { auth: false } },
  },
  routeRules: {
    // The check's URL is in the query (`/?url=`), and a sign-in comes back with its code there (`/?code=…`): neither
    // leaves in a Referer.
    // Prerendered, so a visit is served as a static file and never waits for the Worker to start.
    "/": { prerender: true, headers: { "referrer-policy": "no-referrer" } },
    // A session's answers ride in the fragment, which no Referer carries; this keeps the page's own address out too.
    // It is the same page for everyone, so it is a file, with no Worker in front to add the link to its Markdown.
    "/session": {
      prerender: true,
      headers: {
        link: '</session.md>; rel="alternate"; type="text/markdown"',
        "referrer-policy": "no-referrer",
      },
    },
    // The hosted instructions an agent reads: Markdown, served as text so any fetcher shows it.
    "/mcp-session.md": { headers: { "content-type": "text/markdown; charset=utf-8" } },
    // The docs pages' Markdown copies are static files, with the headers the Worker gives the ones it renders.
    "/raw/**": {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
    },
  },
});
