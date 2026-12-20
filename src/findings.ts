import { observedBy } from "./observations.ts";
import type { McpClient, McpClientRule, McpFinding, McpRuleHits } from "./types.ts";

const VALID_CLIENTS: readonly McpClient[] = [
  "claude-code",
  "claude",
  "claude-directory",
  "chatgpt",
  "codex",
  "cursor",
  "vscode",
  "gemini-cli",
  "copilot-studio",
];

const CLIENT_SET = new Set<string>(VALID_CLIENTS);

export function filterRulesForClients<Rule extends McpClientRule>(
  rules: readonly Rule[],
  clients: readonly McpClient[] | undefined,
): readonly Rule[] {
  if (!clients) return rules;
  const unknown = clients.filter((client) => !CLIENT_SET.has(client));
  if (unknown.length)
    throw new TypeError(
      `Unknown MCP client ${unknown.map((client) => JSON.stringify(client)).join(", ")}; expected one of ${VALID_CLIENTS.join(", ")}.`,
    );
  return rules.filter((rule) => clients.includes(rule.client));
}

export function toFindings(
  rule: McpClientRule,
  hits: McpRuleHits,
  tool?: string,
  copilotStudioStandard = false,
): McpFinding[] {
  if (!hits) return [];
  const observation = observedBy(rule);
  const observed = observation && {
    version: observation.version,
    date: observation.date,
    ...(observation.variant ? { variant: observation.variant } : {}),
  };
  return (Array.isArray(hits) ? hits : [hits]).map((hit) => ({
    client: rule.client,
    rule: rule.rule,
    ...(rule.variant ? { variant: rule.variant } : {}),
    effect: rule.effect,
    severity:
      rule.variant === "standard-harness" && !copilotStudioStandard && rule.severity === "error"
        ? "warn"
        : rule.severity,
    ...(rule.variant === "standard-harness" ? { standardHarnessSeverity: rule.severity } : {}),
    confidence: hit.confidence ?? rule.confidence,
    ...(tool === undefined ? {} : { tool }),
    ...(hit.pointer ? { pointer: hit.pointer } : {}),
    ...(hit.affectedPointers ? { affectedPointers: hit.affectedPointers } : {}),
    message: hit.message,
    fix: hit.fix,
    source: rule.source,
    ...(hit.measured ? { measured: hit.measured } : {}),
    evidence: observed ? "observed" : "documented",
    ...(observed ? { observed } : {}),
  }));
}
