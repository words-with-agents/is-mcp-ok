import { McpClient, type McpClientAdapter } from "is-mcp-ok/console";
import "is-mcp-ok/console.css";
import { createApp } from "vue";

const client: McpClientAdapter = {
  connections: [
    {
      id: "demo",
      label: "Local example",
      url: "https://example.invalid/mcp",
      status: "connected",
      server: { name: "Greeter", version: "1.0", capabilities: { tools: true } },
    },
  ],
  async list() {
    return [
      {
        name: "greet",
        description: "Greet someone by name.",
        inputSchema: { type: "object", properties: { name: { type: "string" } } },
      },
    ];
  },
  async call({ arguments: args }) {
    const text = `Hello, ${args.name || "world"}!`;
    return { durationMs: 0, result: { content: [{ type: "text", text }] } };
  },
};

createApp(McpClient, { client, selected: "greet" }).mount("#app");
