import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { describe, expect, it } from "vite-plus/test";
import { mcpReport } from "is-mcp-ok";
// The session fixtures are the library's test data, not part of its published entries.
import {
  MCP_SESSION_SENTINEL,
  mcpSessionFixtures,
} from "../../../test/support/session-fixtures.ts";
import Mcp from "../../app/components/Mcp.vue";
import Overlays from "../../app/components/Overlays.vue";
import {
  type McpCheck,
  type McpCheckBudget,
  adviceGroups,
  adviceWhere,
  percent,
  refusalText,
} from "../../app/lib/mcp";

const URL = "https://mcp.example.com/mcp";

async function render(props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => [h(Mcp, { url: URL, ...props }), h(Overlays)] });
  return renderToString(app);
}

const report = (name: keyof typeof mcpSessionFixtures): McpCheck =>
  mcpReport(mcpSessionFixtures[name]);
/** The rendered text of one section, from its heading to the next one, tags and comments stripped. */
function section(html: string, heading: string) {
  const start = html.indexOf(heading === "mc-answers" ? 'id="mc-answers"' : heading);
  expect(start, heading).toBeGreaterThan(-1);
  const end = html.indexOf("<h3", start + 1);
  return html
    .slice(start, end === -1 ? undefined : end)
    .replace(/<!--[^]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

describe("the MCP check page's own advice", () => {
  it("offers diagnostic copy controls only for shareable session reports", async () => {
    const result = report("orders");
    expect(await render({ result, session: true, sessionLink: "/session#s=sample" })).toContain(
      'aria-label="Copy a link to',
    );
    expect(await render({ result, session: true })).not.toContain('aria-label="Copy a link to');
  });

  it("shows the tools list's advice, its tokens, and each answer under the problems", async () => {
    const html = await render({ result: report("orders") });
    const order = ["mc-answers", "Tokens before any call", "Advice on the tools list"];
    const at = order.map((h) => html.indexOf(h));
    expect(at.every((i) => i > html.indexOf("mc-main"))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // No sample calls without a flag or a refused list.
    expect(html).not.toContain("Sample calls");
  });

  it("groups advice by rule, with each tool, its message and its fix", async () => {
    const text = section(await render({ result: report("orders") }), "Advice on the tools list");
    expect(text).toContain("Output objects with no shape list/output-open-object");
    expect(text).toContain("The output schema has an object with no properties");
    expect(text).toContain("List the object's properties");
    expect(text).toContain("search_orders");
    expect(text).toContain("Descriptions don't say when to use the tool list/description-no-when");
    expect(text).toContain("get_order");
  });

  it("budgets each tool in Claude tokens, the instructions separate and output schemas apart", async () => {
    const html = await render({ result: report("orders") });
    const text = section(html, "Tokens before any call");
    expect(text).toContain("Estimated Claude tokens for 2 tools before any call.");
    expect(text).toContain("Output schemas excluded.");
    expect(text).toContain("Instructions add ~22 tokens.");
    expect(text).toContain(
      "search_orders 130 Description 30 · Input schema 62 · Output schema 47 (excluded)",
    );
    expect(text).toContain("get_order 75 Description 8 · Input schema 30");
    expect(html).toContain("~205 tokens");
    expect(html).not.toContain("<table");
  });

  it("lists each answer with its removable share first, then each cause on its own, never stacked", async () => {
    const text = section(await render({ result: report("orders") }), "mc-answers");
    expect(text).toContain("Removable tokens / total");
    // 92 of search_orders' 281 tokens go with every cause together; each cause shows its own share.
    expect(text).toMatch(
      /search_orders 92 of 281 Call 1 · 33% removable. Causes can overlap. Indentation 30 places · 61 tokens \(22%\)/,
    );
    expect(text).toMatch(
      /Empty values note · 16 tokens \(6%\) Same value in every row status · 15 tokens \(5%\)/,
    );
    expect(text).toContain("Text and structuredContent disagree");
    expect(text).toMatch(/cursor hasMore/);
    expect(text).toContain("Codex When Codex calls MCP tools directly");
    // The error answer: its chip and its status, never the server's text.
    expect(text).toMatch(/get_order error 0 of 37/);
    expect(text).toContain("A raw HTTP error");
    expect(text).toContain("HTTP 404");
    expect(text).not.toContain("api.example.com");
    expect(text).toContain("Cursor Cursor can deliver this result to the model as empty");
  });

  it("names how many places a cause sits when it has no reportable key names", async () => {
    const result = report("orders");
    const answer = result.answers![0]!;
    result.answers = [
      { ...answer, causes: [{ cause: "null", tokens: 9, share: 0.031, count: 4 }], advice: [] },
    ];
    const text = section(await render({ result }), "mc-answers");
    expect(text).toContain("Empty values 4 places · 9 tokens (3%)");
  });

  it("puts no value from a session's calls on the page", async () => {
    for (const name of Object.keys(mcpSessionFixtures) as (keyof typeof mcpSessionFixtures)[]) {
      const html = await render({
        result: report(name),
        canSample: true,
        refused: [{ name: "delete_order", reason: "not-read-only" }],
      });
      expect(html, name).not.toContain(MCP_SESSION_SENTINEL);
    }
  });

  it("stays on costs when the browser cannot prepare calls and keeps the tool budget available", async () => {
    const html = await render({
      result: { ...report("orders"), answers: [] },
      canSample: true,
      sampleFailed: { reason: "network" },
    });
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*Token cost/);
    expect(html).toContain("No tools were called.");
    expect(html).toContain("~205 tokens");
    expect(html).toContain("Copy prompt for your agent");
  });

  it("keeps the call picker available when an approved sample cannot start", async () => {
    const html = await render({
      result: { ...report("orders"), answers: [] },
      canSample: true,
      samplePreview: [{ name: "search_orders", arguments: {} }],
      sampleFailed: { reason: "network" },
    });
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*Token cost/);
    expect(html).toContain("No tools were called.");
    expect(html).toContain("Pick tools to call");
  });

  it("shows the sample calls when the host can call or has tried: called, and refused with the reason", async () => {
    const result = report("orders");
    const html = await render({
      result,
      canSample: true,
      refused: [
        { name: "delete_order", reason: "not-read-only" },
        { name: "nope", reason: "not-listed" },
        { name: "search_orders", reason: "failed", error: "http-error", status: 502 },
      ],
    });
    expect(html).toMatch(/aria-pressed="true"[^>]*>\s*Token cost/);
    expect(html).toContain("4 answers · ~352 tokens");
    const text = section(html, "Sample calls");
    expect(text).not.toContain("Copy prompt for your agent");
    expect(text).toMatch(/Called search_orders get_order unlisted_tool Not called/);
    expect(text).toContain("delete_order Not marked read-only, so never called");
    expect(text).toContain("nope Not in tools/list");
    expect(text).toContain("Failed calls search_orders The call failed with HTTP 502");

    const fresh = section(
      await render({ result: { ...result, answers: [] }, canSample: true }),
      "Sample calls",
    );
    expect(fresh).toContain("Pick tools to call");
    expect(fresh).not.toContain("Called");
    expect(
      section(await render({ result, sampling: true, canSample: true }), "Sample calls"),
    ).toContain("Calling from this tab…");
  });
});

describe("the MCP check's reading of its own advice", () => {
  it("shows a share as a whole percent, and a sliver as under one", () => {
    expect(percent(0.3274)).toBe("33%");
    expect(percent(0.001)).toBe("<1%");
    expect(percent(0)).toBe("0%");
  });

  it("groups advice by rule, biggest first, sharing a message and fix when every item has them", () => {
    const a = { rule: "list/a", message: "M.", fix: "F." };
    const groups = adviceGroups([
      { ...a, rule: "list/b", tool: "x" },
      { ...a, tool: "y" },
      { ...a, tool: "z", fix: "G." },
    ]);
    expect(groups.map((g) => [g.rule, g.items.length, g.fix, g.message, g.plain])).toEqual([
      ["list/a", 2, undefined, "M.", true],
      ["list/b", 1, "F.", "M.", true],
    ]);
    expect(adviceGroups([{ ...a, keys: ["k"] }])[0]!.plain).toBe(false);
    expect(adviceWhere({ ...a, status: 404 })).toBe("HTTP 404");
    expect(adviceWhere({ ...a, count: 3 })).toBe("3 places");
    expect(adviceWhere({ ...a, count: 3, keys: ["k"] })).toBe("");
  });

  it("words a refusal without the server's text", () => {
    expect(refusalText({ name: "t", reason: "failed", error: "timeout" })).toBe(
      "The call failed (timeout)",
    );
    expect(refusalText({ name: "t", reason: "failed" })).toBe("The call failed");
    expect(refusalText({ name: "t", reason: "arguments-too-large" })).toBe(
      "Arguments over 16 KB, so never called",
    );
  });
});

/** A budget of `n` tools, the heaviest first. */
export const budgetOf = (n: number): McpCheckBudget => ({
  ratio: 2.4,
  instructions: 0,
  tools: Array.from({ length: n }, (_, i) => ({
    tool: `tool_${i}`,
    description: 10,
    inputSchema: 20,
    outputSchema: 0,
    total: 100 - i,
  })),
  total: Array.from({ length: n }, (_, i) => 100 - i).reduce((a, b) => a + b, 0),
  outputSchemas: 0,
});

describe("the budget past five tools", () => {
  it("shows the top five, then one row for the rest", async () => {
    const result = { ...report("orders"), budget: budgetOf(7) };
    const text = section(await render({ result }), "Tokens before any call");
    expect(text).toContain("tool_4");
    expect(text).not.toContain("tool_5");
    expect(text).toContain("Show 2 more");
    expect(text).not.toContain("Instructions");
  });
});
