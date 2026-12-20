import { jsonSize } from "./json.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "./tokens.ts";
import type {
  McpBudget,
  McpBudgetDiff,
  McpBudgetDiffTool,
  McpBudgetTool,
  McpToolList,
} from "./types.ts";

export { claudeTokens, MCP_CHARS_PER_TOKEN };
export type { McpBudget, McpBudgetDiff, McpBudgetDiffTool, McpBudgetTool, McpToolList };

/** What a server's instructions and each tool cost in Claude tokens before any call. */
export function mcpBudget(list: McpToolList, ratio: number = MCP_CHARS_PER_TOKEN.list): McpBudget {
  let chars = 0;
  let outputChars = 0;
  const tools = list.tools.map((tool) => {
    const { outputSchema, ...entry } = tool;
    const entryChars = jsonSize(entry);
    const outputSchemaChars = jsonSize(outputSchema);
    chars += entryChars;
    outputChars += outputSchemaChars;
    return {
      tool: tool.name,
      description: claudeTokens(
        typeof tool.description === "string" ? tool.description.length : 0,
        ratio,
      ),
      inputSchema: claudeTokens(jsonSize(tool.inputSchema), ratio),
      outputSchema: claudeTokens(outputSchemaChars, ratio),
      total: claudeTokens(entryChars, ratio),
    };
  });
  const instructions = list.initialize?.instructions;
  return {
    ratio,
    instructions: claudeTokens(typeof instructions === "string" ? instructions.length : 0, ratio),
    tools,
    total: claudeTokens(chars, ratio),
    outputSchemas: claudeTokens(outputChars, ratio),
  };
}

/** What connecting costs: every tool entry and the instructions, without output schemas. */
export const mcpBudgetCost = (budget: McpBudget) => budget.total + budget.instructions;

/**
 * How the budget changed from `before`, a baseline, to `after`: the cost of connecting, the
 * instructions and each tool added, removed or changed. Both must be measured at one ratio.
 */
export function mcpBudgetDiff(before: McpBudget, after: McpBudget): McpBudgetDiff {
  if (before.ratio !== after.ratio)
    throw new RangeError(
      `Budgets at ${before.ratio} and ${after.ratio} characters a token don't compare`,
    );
  const totals = (budget: McpBudget) => {
    const byTool = new Map<string, number>();
    for (const tool of budget.tools)
      byTool.set(tool.tool, (byTool.get(tool.tool) ?? 0) + tool.total);
    return byTool;
  };
  const was = totals(before);
  const now = totals(after);
  const tools: McpBudgetDiffTool[] = [];
  let unchanged = 0;
  for (const name of new Set([...was.keys(), ...now.keys()])) {
    const from = was.get(name) ?? null;
    const to = now.get(name) ?? null;
    if (from === to) unchanged++;
    else tools.push({ tool: name, before: from, after: to, delta: (to ?? 0) - (from ?? 0) });
  }
  tools.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.tool.localeCompare(b.tool));
  const from = mcpBudgetCost(before);
  const to = mcpBudgetCost(after);
  return {
    ratio: after.ratio,
    before: from,
    after: to,
    delta: to - from,
    share: from ? (to - from) / from : null,
    instructions: {
      before: before.instructions,
      after: after.instructions,
      delta: after.instructions - before.instructions,
    },
    tools,
    unchanged,
  };
}
