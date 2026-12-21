import type { McpClient } from "./types.ts";

/** Every client the rules cover, in canonical display order. */
export const MCP_CLIENTS: readonly McpClient[] = Object.freeze([
  "claude-code",
  "claude",
  "claude-directory",
  "chatgpt",
  "codex",
  "cursor",
  "vscode",
  "gemini-cli",
  "copilot-studio",
]);

const MCP_CLIENT_SET = new Set<string>(MCP_CLIENTS);

export function isMcpClient(id: string): id is McpClient {
  return MCP_CLIENT_SET.has(id);
}
