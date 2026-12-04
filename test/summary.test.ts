import type { DiagnosticRecord } from "readerly";
import { describe, expect, it } from "vite-plus/test";
import { summaryMarkdown } from "../src/cli/summary.ts";
import { mcpBudget, mcpBudgetDiff } from "../src/index.ts";

/** How many rows a table keeps before it says how many it left out. */
const SUMMARY_ROWS = 50;
const list = {
  initialize: { instructions: "Search the orders, then read one." },
  tools: [
    {
      name: "search_orders",
      description: "Search orders by customer",
      inputSchema: { type: "object" },
    },
    { name: "get_order", description: "Read one order", inputSchema: { type: "object" } },
  ],
};
const budget = mcpBudget(list);
const record = (severity: DiagnosticRecord["severity"], code: string, message: string) =>
  ({
    severity,
    code,
    message,
    docs: `https://ismcpok.dev/docs/reference/mcp#${code.toLowerCase()}`,
  }) as DiagnosticRecord;

describe("summaryMarkdown", () => {
  it("heads with the verdict, lists the worst findings first, then the budget and its change", () => {
    const before = mcpBudget({ ...list, tools: list.tools.slice(1) });
    const markdown = summaryMarkdown({
      status: "failed",
      verdict: "for orders.json: 2 tools, 9 clients checked",
      records: [
        record("info", "MCP0010", "Lists 2 tools"),
        record("warn", "MCP0002", "get_order has no readOnlyHint"),
        record("error", "MCP0001", "search_orders | <b> breaks\nCodex"),
      ],
      budget,
      budgetDiff: mcpBudgetDiff(before, budget),
      baseline: "mcp-tools.json",
    });
    expect(markdown).toMatchInlineSnapshot(`
      "### ❌ is-mcp-ok failed

      1 error, 1 warning, 1 info for orders.json: 2 tools, 9 clients checked

      |  | Code | Finding |
      | --- | --- | --- |
      | error | [MCP0001](https://ismcpok.dev/docs/reference/mcp#mcp0001) | search_orders \\| &lt;b&gt; breaks Codex |
      | warn | [MCP0002](https://ismcpok.dev/docs/reference/mcp#mcp0002) | get_order has no readOnlyHint |
      | info | [MCP0010](https://ismcpok.dev/docs/reference/mcp#mcp0010) | Lists 2 tools |

      **Budget:** 89 Claude tokens before any call: 75 for the tools list, 14 for the instructions.

      **Budget vs \`mcp-tools.json\`:** 49 → 89, +40 Claude tokens (+81.6%)

      |  | Before | After | Change |
      | --- | --: | --: | --: |
      | search_orders (new) | – | 41 | +41 |

      1 tool unchanged.

      "
    `);
  });

  it("caps each table and says how many rows it left out", () => {
    const records = Array.from({ length: SUMMARY_ROWS + 3 }, (_, i) =>
      record("warn", "MCP0002", `tool_${i} has no readOnlyHint`),
    );
    const markdown = summaryMarkdown({ status: "ok", verdict: "for x", records, budget });
    expect(markdown.match(/^\| warn \|/gmu)).toHaveLength(SUMMARY_ROWS);
    expect(markdown).toContain("…and 3 findings more. Run is-mcp-ok locally to see them all.");
    expect(markdown).toMatch(/^### ✅ is-mcp-ok passed\n\n53 warnings for x\n/u);
  });

  it("bounds long fields before escaping without discarding the budget or splitting Unicode", () => {
    const huge = "🙂<&".repeat(270_000);
    const markdown = summaryMarkdown({
      status: "ok",
      verdict: huge,
      records: Array.from({ length: SUMMARY_ROWS }, () => record("warn", "MCP0002", huge)),
      budget,
    });
    expect(Buffer.byteLength(markdown, "utf8")).toBeLessThan(1024 * 1024);
    expect(markdown).toContain("…");
    expect(markdown).not.toContain("\uFFFD");
    expect(markdown.match(/^\| warn \|/gmu)).toHaveLength(SUMMARY_ROWS);
    expect(markdown).toContain("**Budget:**");
  });
});
