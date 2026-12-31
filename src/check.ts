import { mcpClientRules } from "./clients/index.ts";
import { beginSchemaRunCache } from "./clients/shared.ts";
import { filterRulesForClients, toFindings } from "./findings.ts";
import { normalizeToolList } from "./input.ts";
import type { McpClient, McpFinding, McpListContext } from "./types.ts";

export interface CheckMcpClientLimitsOptions {
  /** Clients to check against. Defaults to every client. */
  clients?: readonly McpClient[];
  /** Treat standard-harness findings as applicable to the selected Copilot Studio target. */
  copilotStudioStandard?: boolean;
  /**
   * The name the user gives the server in the client's config, which clients prefix to tool
   * names. Not `serverInfo.name`. Without it, name-length checks assume a one-character name.
   */
  serverName?: string;
}

/**
 * Checks a server's `tools/list` result against each client's documented or source-confirmed
 * limits, one finding per client and location. `checkMcpToolList` groups these into coded
 * findings. Accepts a tools array, `{ tools }`, `{ initialize, tools }`, or a JSON-RPC response.
 */
export function checkMcpClientLimits(
  input: unknown,
  options: CheckMcpClientLimitsOptions = {},
): McpFinding[] {
  const list = normalizeToolList(input);
  const context: McpListContext = {
    serverName: options.serverName,
    initialize: list.initialize,
    tools: list.tools,
  };
  beginSchemaRunCache(context);
  const findings: McpFinding[] = [];
  for (const rule of filterRulesForClients(mcpClientRules, options.clients)) {
    if (rule.scope === "server") findings.push(...toFindings(rule, rule.check(list, context)));
    else if (rule.scope === "tool")
      for (const tool of list.tools)
        // Not a spread: a schema can give more findings than a call takes arguments.
        for (const finding of toFindings(
          rule,
          rule.check(tool, context),
          tool.name,
          options.copilotStudioStandard,
        ))
          findings.push(finding);
  }
  return findings;
}
