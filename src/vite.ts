// DevTools augments Vite's plugin type only when installed. Keep this entry usable without the kit.
export interface McpInspectorContext {
  mode: "dev" | "build";
  viteConfig: { base: string; plugins: readonly { name: string }[] };
  viteServer?: {
    middlewares: {
      use(
        path: string,
        handler: (
          request: unknown,
          response: {
            setHeader(name: string, value: string): void;
            end(body: string): void;
          },
        ) => void,
      ): void;
    };
  };
  views: { hostStatic(base: string, directory: string): void };
  docks: {
    views: { has(id: string): boolean };
    register(entry: { id: string; type: "iframe"; url: string; title: string; icon: string }): void;
  };
}

/** Inspect the app's same-origin Streamable HTTP endpoint in the Vite DevTools dock. */
export function mcpInspector({ endpoint }: { endpoint: string }) {
  if (!endpoint.startsWith("/") || endpoint.startsWith("//") || /[\\?#\s]/.test(endpoint)) {
    throw new TypeError("Use a same-origin MCP path such as /mcp without a query or fragment.");
  }
  return {
    name: "is-mcp-ok:inspector",
    apply: "serve" as const,
    devtools: {
      setup({ mode, viteServer, viteConfig, docks, views }: McpInspectorContext) {
        const id = "is-mcp-ok";
        if (mode !== "dev" || !viteServer || docks.views.has(id)) return;
        const { base } = viteConfig;
        const url = `${base}__mcp-client/`;
        // An iframe URL must not decide where the inspector sends credentials.
        viteServer.middlewares.use(`${url}config.json`, (_, response) => {
          response.setHeader("Content-Type", "application/json");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify({ base, endpoint }));
        });
        views.hostStatic(url, `${import.meta.dirname}/panel`);
        docks.register({ id, title: "MCP client", icon: `${url}logo.svg`, type: "iframe", url });
      },
    },
  };
}
