import { mcpResultRules } from "./clients/result-rules.ts";
import { seedResultParsed } from "./clients/shared.ts";
import { filterRulesForClients, toFindings } from "./findings.ts";
import { normalizeToolResult } from "./input.ts";
import type { McpClient, McpFinding, McpResultContext, McpTool, McpToolResult } from "./types.ts";

export interface CheckMcpToolResultOptions {
  /** Clients to check against. Defaults to every client. */
  clients?: readonly McpClient[];
  /** The called tool's `tools/list` entry, for limits it declares in `_meta`. */
  tool?: McpTool;
}

/**
 * Checks one `tools/call` result against what each client does with large or structured
 * results. Accepts the result or the JSON-RPC response that carries it.
 */
export function checkMcpToolResult(
  input: unknown,
  options: CheckMcpToolResultOptions = {},
): McpFinding[] {
  return checkToolResult(normalizeToolResult(input), options);
}

/** Internal entry that accepts an already-normalized result and optional pre-parsed text items. */
export function checkToolResult(
  result: McpToolResult,
  options: CheckMcpToolResultOptions = {},
  parsedTexts?: unknown[],
): McpFinding[] {
  const context: McpResultContext = { tool: options.tool };
  if (parsedTexts) seedResultParsed(context, parsedTexts);
  const findings: McpFinding[] = [];
  for (const rule of filterRulesForClients(mcpResultRules, options.clients))
    if (rule.scope === "result")
      findings.push(...toFindings(rule, rule.check(result, context), options.tool?.name));
  return findings;
}
