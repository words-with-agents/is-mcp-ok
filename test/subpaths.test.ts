import { readdirSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vite-plus/test";
import * as answer from "../dist/answer.mjs";
import * as budget from "../dist/budget.mjs";
import * as fetchMod from "../dist/fetch.mjs";
import * as root from "../dist/index.mjs";

const readDist = (name: string) =>
  readFileSync(new URL(`../dist/${name}`, import.meta.url), "utf8");

describe("subpath entrypoints", () => {
  test("budget, fetch and answer subpaths exclude compiled Ajv meta-schema validators", () => {
    for (const file of ["budget.mjs", "fetch.mjs", "answer.mjs"]) {
      const code = readDist(file);
      expect(code).not.toContain("http://json-schema.org/draft-07/schema#");
      expect(code).not.toContain("https://json-schema.org/draft/2020-12/schema");
    }
  });

  test("CLI build imports shared library checks from dist/index.mjs instead of duplicating Ajv validators", () => {
    const cliChunks = readdirSync(new URL("../dist", import.meta.url)).filter(
      (file) => file.endsWith(".mjs") && file !== "index.mjs",
    );
    expect(cliChunks).toContain("cli.mjs");
    for (const file of cliChunks) {
      const code = readDist(file);
      expect(code, file).not.toContain("http://json-schema.org/draft-07/schema#");
      expect(code, file).not.toContain("https://json-schema.org/draft/2020-12/schema");
    }
    const importsIndex = cliChunks.some((file) => readDist(file).includes('from "./index.mjs"'));
    expect(importsIndex).toBe(true);
  });

  test("budget subpath matches root mcpBudget", () => {
    const list = {
      initialize: { instructions: "Use search first." },
      tools: [{ name: "search", description: "Search docs.", inputSchema: { type: "object" } }],
    };
    const sub = budget.mcpBudget(list);
    expect(sub).toEqual(root.mcpBudget(list));
    expect(budget.mcpBudgetCost(sub)).toBe(root.mcpBudgetCost(sub));
    expect(budget.mcpBudgetDiff(sub, sub)).toEqual(root.mcpBudgetDiff(sub, sub));
    expect(budget.claudeTokens(24, budget.MCP_CHARS_PER_TOKEN.list)).toBe(
      root.claudeTokens(24, root.MCP_CHARS_PER_TOKEN.list),
    );
  });

  test("fetch subpath exports fetchMcpToolList, fetchMcpSession and McpFetchError", async () => {
    await expect(fetchMod.fetchMcpToolList("not-a-url")).rejects.toBeInstanceOf(
      fetchMod.McpFetchError,
    );
    expect(typeof fetchMod.fetchMcpSession).toBe("function");
  });

  test("fetch errors match across standalone entries in both directions", async () => {
    await expect(fetchMod.fetchMcpToolList("not-a-url")).rejects.toBeInstanceOf(root.McpFetchError);
    await expect(root.fetchMcpToolList("not-a-url")).rejects.toBeInstanceOf(fetchMod.McpFetchError);
    class CustomError extends root.McpFetchError {}
    expect(new fetchMod.McpFetchError("bad URL", "invalid-url")).not.toBeInstanceOf(CustomError);
    expect(new Error()).not.toBeInstanceOf(root.McpFetchError);
  });

  test("recognizes branded fetch errors from another realm", () => {
    const foreign: Error = runInNewContext("new Error()");
    expect(foreign).not.toBeInstanceOf(root.McpFetchError);
    const local = new fetchMod.McpFetchError("bad URL", "invalid-url");
    Object.defineProperties(foreign, Object.getOwnPropertyDescriptors(local));
    expect(foreign).toBeInstanceOf(root.McpFetchError);
  });

  test("answer subpath matches root checkMcpAnswer and validates client names", () => {
    const call = {
      name: "search",
      result: {
        content: [{ type: "text" as const, text: "Summary." }],
        structuredContent: { items: [1, 2, 3] },
      },
    };
    expect(answer.checkMcpAnswer(call)).toEqual(root.checkMcpAnswer(call));
    expect(answer.checkMcpToolResult(call.result, { clients: ["chatgpt"] })).toEqual([]);
    expect(() => answer.checkMcpToolResult(call.result, { clients: ["unknown" as never] })).toThrow(
      TypeError,
    );
  });
});
