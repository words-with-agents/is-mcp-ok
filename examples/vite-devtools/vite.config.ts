import { DevTools } from "@vitejs/devtools";
import { mcpInspector } from "is-mcp-ok/vite";
import { defineConfig } from "vite";
import { exampleServer } from "./server.ts";

export default defineConfig({
  plugins: [DevTools(), exampleServer, mcpInspector({ endpoint: "/mcp" })],
});
