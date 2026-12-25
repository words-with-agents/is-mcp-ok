import { readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { defineNuxtModule } from "nuxt/kit";

// Every docs page's Markdown copy at /raw is a static file, which Cloudflare serves without starting the Worker.
export default defineNuxtModule((_options, nuxt) => {
  // nuxt-agent-discovery takes the `/**` middleware of @vite-hub/docs for a /raw handler of the site's own, and then
  // prerenders no copy. The site has no such handler. @vite-hub/docs 0.14 registers that middleware without a route.
  nuxt.hook("build:before", () => {
    nuxt.options.runtimeConfig.agentDiscovery.ownRawRoutes = [];
  });

  nuxt.hook("nitro:init", (nitro) => {
    nitro.hooks.hook("prerender:done", ({ prerenderedRoutes }) => {
      const written = new Set(prerenderedRoutes.map(({ route }) => route));
      const missing = readdirSync(join(nuxt.options.rootDir, "content"), { recursive: true })
        .map(String)
        .filter((file) => file.endsWith(".md"))
        .map(
          (file) =>
            `/raw/${file
              .split(sep)
              .join("/")
              .replace(/\/index\.md$/, ".md")}`,
        )
        .filter((route) => !written.has(route));
      if (missing.length > 0) {
        throw new Error(`The build wrote no Markdown copy for ${missing.join(", ")}`);
      }
    });
  });
});
