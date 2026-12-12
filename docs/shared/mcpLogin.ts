import type { McpAuthDiscovery, McpAuthErrorCode, McpReport } from "is-mcp-ok";

export const SITE_ORIGIN = "https://ismcpok.dev";
export const WEB_CLIENT_URL = `${SITE_ORIGIN}/oauth/web-client.json`;

export type SignInDiscovery = McpAuthDiscovery & { hosted?: true };
export type LoginResponse =
  | { discovery: SignInDiscovery }
  | { report: McpReport }
  | { error: McpAuthErrorCode };
