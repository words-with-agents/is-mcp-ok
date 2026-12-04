import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  claudeTokens,
  MCP_CHARS_PER_TOKEN,
  mcpBudget,
  mcpBudgetCost,
  mcpBudgetDiff,
  mcpReport,
} from "../src/index.ts";
import { mcpSessionFixtures } from "./support/session-fixtures.ts";
import type { McpTool } from "../src/types.ts";

const session = mcpSessionFixtures.orders;
const read = (fixture: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${fixture}.json`, import.meta.url), "utf8"));

test("counts each tool's description, input and output schema in Claude tokens at 2.4", () => {
  // search_orders: 312 characters without its output schema, 71 of description, 149 of input
  // schema and 113 of output schema; get_order: 181, 20 and 73; instructions: 52.
  expect(mcpBudget(session)).toEqual({
    ratio: 2.4,
    instructions: 22,
    tools: [
      { tool: "search_orders", description: 30, inputSchema: 62, outputSchema: 47, total: 130 },
      { tool: "get_order", description: 8, inputSchema: 30, outputSchema: 0, total: 75 },
    ],
    total: 205,
    outputSchemas: 47,
  });
  expect(mcpReport(session).budget).toEqual(mcpBudget(session));
});

test("leaves output schemas and instructions out of the total", () => {
  const { outputSchema: _, ...entry } = session.tools[0]!;
  const withoutOutput = mcpBudget({ tools: [entry] });
  const withOutput = mcpBudget({ tools: [session.tools[0]!] });
  expect(withOutput.total).toBe(withoutOutput.total);
  expect(withOutput.outputSchemas).toBe(47);
  expect(mcpBudget({ tools: session.tools }).total).toBe(mcpBudget(session).total);
});

test("takes another ratio, such as ÷ 4", () => {
  expect(mcpBudget(session, 4)).toMatchObject({ ratio: 4, instructions: 13, total: 123 });
});

test("matches the measured budgets of recorded servers at 2.4", () => {
  // Measured with Claude's token counter: Nuxt 8,656, DeepWiki 536. Context7's committed
  // snapshot is older than the recorded session.
  expect(mcpBudget(read("nuxt")).total).toBe(8746);
  expect(mcpBudget(read("deepwiki"))).toMatchObject({ total: 553, outputSchemas: 138 });
});

test("claudeTokens rounds characters over a ratio", () => {
  expect(MCP_CHARS_PER_TOKEN).toEqual({
    list: 2.4,
    answer: 2.2,
    dottedPrefix: 2,
    uuid: 1.5,
    indent: 3.4,
  });
  expect(claudeTokens(24)).toBe(10);
  expect(claudeTokens(23, MCP_CHARS_PER_TOKEN.answer)).toBe(10);
  expect(claudeTokens(0)).toBe(0);
});

describe("mcpBudgetDiff", () => {
  const before = mcpBudget(session);
  const search = session.tools[0] as McpTool;

  test("is empty against the same list", () => {
    expect(mcpBudgetDiff(before, mcpBudget(session))).toEqual({
      ratio: 2.4,
      before: 227,
      after: 227,
      delta: 0,
      share: 0,
      instructions: { before: 22, after: 22, delta: 0 },
      tools: [],
      unchanged: 2,
    });
    expect(mcpBudgetCost(before)).toBe(before.total + before.instructions);
  });

  test("names each tool added, removed or changed, the largest change first", () => {
    const after = mcpBudget({
      initialize: { ...session.initialize, instructions: "Orders." },
      tools: [
        { ...search, description: `${search.description} Use it before get_order.` },
        { name: "cancel_order", description: "Cancel an order.", inputSchema: { type: "object" } },
      ],
    });
    const diff = mcpBudgetDiff(before, after);
    expect(diff.tools).toEqual([
      { tool: "get_order", before: 75, after: null, delta: -75 },
      { tool: "cancel_order", before: null, after: 37, delta: 37 },
      { tool: "search_orders", before: 130, after: 140, delta: 10 },
    ]);
    expect(diff).toMatchObject({
      before: 227,
      after: mcpBudgetCost(after),
      instructions: { before: 22, after: 3, delta: -19 },
      unchanged: 0,
    });
    expect(diff.delta).toBe(diff.after - 227);
    expect(diff.share).toBeCloseTo(diff.delta / 227);
  });

  test("has no share when the baseline costs nothing", () => {
    expect(mcpBudgetDiff(mcpBudget({ tools: [] }), before)).toMatchObject({
      before: 0,
      after: 227,
      share: null,
    });
  });

  test("refuses budgets measured at two ratios", () => {
    expect(() => mcpBudgetDiff(mcpBudget(session, 4), before)).toThrow(RangeError);
  });
});
