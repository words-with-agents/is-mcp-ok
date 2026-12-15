import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Plugin } from "vite";
import { z } from "zod";

// The inspector only needs an HTTP path. This app supplies its own MCP server at /mcp.
function greeter() {
  const server = new McpServer({ name: "Greeter", version: "1.0.0" });
  server.registerTool(
    "greet",
    {
      description: "Greet someone by name.",
      inputSchema: { name: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ name }) => ({ content: [{ type: "text", text: `Hello, ${name}!` }] }),
  );
  server.registerPrompt("welcome", { argsSchema: { name: z.string() } }, ({ name }) => ({
    messages: [
      { role: "user", content: { type: "text", text: `Write a welcome message for ${name}.` } },
    ],
  }));
  server.registerResource("Style guide", "greeter://style", {}, (uri) => ({
    contents: [{ uri: uri.href, text: "Use short sentences and address people by name." }],
  }));
  server.registerResource("Welcome guests", "skill://welcome/SKILL.md", {}, (uri) => ({
    contents: [{ uri: uri.href, text: "Ask for the guest's name, then call greet." }],
  }));
  return server;
}

export const exampleServer: Plugin = {
  name: "example-greeter",
  apply: "serve",
  configureServer(vite) {
    vite.middlewares.use("/mcp", async (request, response, next) => {
      const server = greeter();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      response.on("close", () => void server.close());
      try {
        await server.connect(transport);
        await transport.handleRequest(request, response);
      } catch (error) {
        next(error);
      }
    });
  },
};
