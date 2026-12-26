import { addServerHandler, createResolver, defineNuxtModule } from "nuxt/kit";

// The handler must run after nuxt-agent-discovery's negotiation, or `/` with `Accept: text/markdown` gets the page.
// Files in server/middleware run before it, and it adds its own handler once every module is set up.
export default defineNuxtModule((_options, nuxt) => {
  nuxt.hook("modules:done", () => {
    addServerHandler({
      middleware: true,
      handler: createResolver(nuxt.options.rootDir).resolve("server/home"),
    });
  });
});
