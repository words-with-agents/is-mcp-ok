/// <reference types="@vitejs/devtools-kit" />
import { DevTools } from "@vitejs/devtools";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  plugins:
    command === "serve"
      ? [
          DevTools({ mcp: false }),
          {
            name: "is-mcp-ok",
            devtools: {
              setup(ctx) {
                ctx.views.hostStatic("/__mcp-client/", resolve(import.meta.dirname, "panel/dist"));
                ctx.docks.register({
                  id: "is-mcp-ok",
                  title: "MCP client",
                  icon: "ph:stethoscope",
                  type: "iframe",
                  url: "/__mcp-client/",
                });
              },
            },
          },
        ]
      : [],
}));
