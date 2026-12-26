import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import {
  answerChars,
  checkMcpToolList,
  checkMcpToolResult,
  claudeTokens,
  listAdvice,
  MCP_CHARS_PER_TOKEN,
  MCP_CLIENTS,
  mcpBudget,
  mcpDocsUrl,
  mcpReport,
  normalizeToolList,
} from "../src/index.ts";
import { mcpSessionFixtures } from "./support/session-fixtures.ts";

const list = normalizeToolList(
  JSON.parse(readFileSync(new URL("./fixtures/nuxt.json", import.meta.url), "utf8")),
);

test("the public client list used by default reports is frozen", () => {
  expect(Object.isFrozen(MCP_CLIENTS)).toBe(true);
  expect(mcpReport(list).clients.map(({ id }) => id)).toEqual(MCP_CLIENTS);
});

test("mcpReport holds checkMcpToolList's diagnostics and a cell per client and tool", () => {
  const report = mcpReport(list);
  expect(report.diagnostics).toEqual(checkMcpToolList(list));
  expect(report.toolCount).toBe(list.tools.length);
  expect(report.matrix.tools.map((row) => row.tool)).toEqual(list.tools.map((tool) => tool.name));
  for (const diagnostic of report.diagnostics) {
    if (diagnostic.tool === undefined) continue;
    const row = report.matrix.tools.find((r) => r.tool === diagnostic.tool)!;
    const clients = diagnostic.findings.length
      ? diagnostic.findings.map((f) => f.client)
      : diagnostic.clients;
    for (const client of clients) expect(row.clients[client]!.codes).toContain(diagnostic.code);
  }
});

test("mcpReport checks prefixes using the configured server alias", () => {
  const item = { tools: [{ name: "a".repeat(100) }] };
  const names = (serverName: string) =>
    mcpReport(item, { serverName }).diagnostics.flatMap((d) => d.findings.map((f) => f.rule));
  expect(names("s".repeat(21))).not.toContain("codex/name-length");
  expect(names("s".repeat(22))).toContain("codex/name-length");
});

test("mcpReport checks only the clients it is given", () => {
  const report = mcpReport(list, { clients: ["codex"] });
  expect(report.clients).toEqual([{ id: "codex", label: "Codex" }]);
  expect(Object.keys(report.matrix.server)).toEqual(["codex"]);
  expect(report.diagnostics).toEqual(checkMcpToolList(list, { clients: ["codex"] }));
});

test.each([{ type: "integer", exclusiveMinimum: 0 }, { $ref: "#/$defs/value" }])(
  "scopes Copilot Studio breaks to the standard harness: %j",
  (property) => {
    const list = {
      tools: [
        {
          name: "search",
          inputSchema: {
            type: "object",
            properties: { value: property },
            $defs: { value: { type: "integer" } },
          },
        },
      ],
    };
    const unscoped = mcpReport(list, { clients: ["copilot-studio"] });
    expect(unscoped.copilotStudioStandardBreaks).toBe(true);
    expect(unscoped.matrix.tools[0]?.clients["copilot-studio"]?.status).toBe("warn");
    expect(unscoped.diagnostics).toMatchObject([
      { code: "MCP0005", severity: "warn", findings: [{ standardHarnessSeverity: "error" }] },
    ]);
    const standard = mcpReport(list, { clients: ["copilot-studio"], copilotStudioStandard: true });
    expect(standard.copilotStudioStandardBreaks).toBeUndefined();
    expect(standard.copilotStudioHarness).toBe("standard");
    expect(standard.matrix.tools[0]?.clients["copilot-studio"]?.status).toBe("error");
    expect(standard.diagnostics).toMatchObject([{ code: "MCP0005", severity: "error" }]);
  },
);

test("mcpReport combines the Directory warning and ChatGPT info in MCP0002", () => {
  const report = mcpReport(
    { tools: [{ name: "search" }] },
    {
      clients: ["claude-directory", "chatgpt"],
    },
  );
  expect(report.diagnostics.filter(({ code }) => code === "MCP0002")).toMatchObject([
    { severity: "warn", clients: ["claude-directory", "chatgpt"] },
  ]);
  expect(report.matrix.tools[0]?.clients.chatgpt).toEqual({ status: "info", codes: ["MCP0002"] });
});

test("mcpDocsUrl points at the code's anchor on ismcpok.dev", () => {
  expect(mcpDocsUrl("MCP0005")).toBe("https://ismcpok.dev/docs/reference/mcp#mcp0005");
});

const session = mcpSessionFixtures.orders;

test("mcpReport adds the budget, list advice and answers after the sections it had", () => {
  const report = mcpReport(list);
  expect(Object.keys(report)).toEqual([
    "server",
    "toolCount",
    "clients",
    "diagnostics",
    "matrix",
    "budget",
    "advice",
    "answers",
  ]);
  expect(report.budget).toEqual(mcpBudget(list));
  expect(report.advice).toEqual(listAdvice(list));
  expect(report.answers).toEqual([]);
});

test("mcpReport checks one answer per call, with what each client does to it", () => {
  const report = mcpReport(session);
  expect(report.toolCount).toBe(2);
  expect(report.answers.map(({ tool, call, isError }) => ({ tool, call, isError }))).toEqual([
    { tool: "search_orders", call: 0, isError: false },
    { tool: "get_order", call: 1, isError: true },
    { tool: "get_order", call: 2, isError: false },
    { tool: "unlisted_tool", call: 3, isError: false },
  ]);
  session.calls.forEach((call, index) => {
    const answer = report.answers[index]!;
    const chars = answerChars(call.result);
    expect(answer.chars).toBe(chars);
    expect(answer.tokens).toBe(claudeTokens(chars, MCP_CHARS_PER_TOKEN.answer));
    expect(answer.clientFindings).toEqual(
      checkMcpToolResult(call.result, {
        tool: session.tools.find((tool) => tool.name === call.name),
      }),
    );
  });
  // Text when there is some, else the structured content.
  expect(report.answers[0]!.chars).toBe(session.calls[0]!.result.content![0]!.text!.length);
  expect(report.answers[3]!.chars).toBe(
    JSON.stringify(session.calls[3]!.result.structuredContent).length,
  );
});

test("mcpReport passes its clients to each answer's client findings", () => {
  const big = { content: [{ type: "text", text: "x".repeat(150_001) }] };
  const report = mcpReport(
    { tools: [{ name: "read" }], calls: [{ name: "read", result: big }] },
    { clients: ["claude"] },
  );
  expect(report.answers[0]!.clientFindings.map((finding) => finding.rule)).toEqual([
    "claude/result-size",
  ]);
  expect(report.answers[0]!.removable).toEqual({ chars: 0, tokens: 0, share: 0 });
});

test("mcpReport reads the schemas for an id once for all its answers, and only for a JSON answer", () => {
  const reads = (texts: string[]) => {
    let count = 0;
    const inputSchema = {
      type: "object",
      get properties() {
        count++;
        return { note: { type: "string" } };
      },
    };
    const calls = texts.map((text) => ({
      name: "called",
      result: { content: [{ type: "text", text }] },
    }));
    mcpReport({ tools: [{ name: "called" }, { name: "other", inputSchema }], calls });
    return count;
  };
  const json = '{"ref":"0b0e7a52-5d3c-4c8e-9a53-0f5f3c1c2b11"}';
  expect(reads(["prose", "more prose"])).toBe(reads([]));
  expect(reads([json])).toBeGreaterThan(reads([]));
  expect(reads(Array.from({ length: 20 }, () => json))).toBe(reads([json]));
});
