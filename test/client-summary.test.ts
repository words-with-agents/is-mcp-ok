import { expect, test } from "vite-plus/test";
import { mcpClientSummary, mcpReport, normalizeSession } from "../src/index.ts";

const SENTINEL = "SECRET-SENTINEL-7731";
const hinted = { title: "T", readOnlyHint: true };
const session = normalizeSession({
  tools: [
    // Malformed annotations: MCP0010 has no client limit behind it, so the matrix stays "ok".
    {
      name: "broken",
      description: "d",
      inputSchema: { type: "object" },
      annotations: "not an object",
    },
    // A client limit: a name over 64 characters.
    {
      name: "n".repeat(70),
      description: "d",
      inputSchema: { type: "object" },
      annotations: hinted,
    },
    { name: "fine", description: "d", inputSchema: { type: "object" }, annotations: hinted },
  ],
  calls: [
    {
      name: "fine",
      arguments: { q: SENTINEL },
      result: { content: [{ type: "text", text: SENTINEL }] },
    },
  ],
});

test("the matrix alone reads ok for a tool whose annotations are malformed", () => {
  const report = mcpReport(session);
  expect(report.diagnostics.some((d) => d.code === "MCP0010" && d.clients.length === 0)).toBe(true);
  const row = report.matrix.tools[0]!;
  expect(Object.values(row.clients).every((cell) => cell.status === "ok")).toBe(true);
});

test("the summary keeps protocol-level findings apart from each client's own", () => {
  const summary = mcpClientSummary(mcpReport(session));
  expect(summary.protocol.codes).toContain("MCP0010");
  expect(summary.protocol.tools).toBeGreaterThanOrEqual(1);
  for (const client of summary.clients) {
    expect(client.codes).not.toContain("MCP0010");
  }
});

test("the summary counts sampled and untested tools", () => {
  const summary = mcpClientSummary(mcpReport(session));
  expect(summary.toolCount).toBe(3);
  expect(summary.calls).toEqual({ sampled: 1, untested: 2 });
  expect(mcpClientSummary(mcpReport({ tools: session.tools })).calls).toEqual({
    sampled: 0,
    untested: 3,
  });
});

test("duplicate names occupy one row in the summary and its call counts", () => {
  const tool = { name: "read" };
  const report = mcpReport({ tools: [tool, tool], calls: [{ name: "read", result: {} }] });
  expect(report.toolCount).toBe(2);
  expect(mcpClientSummary(report)).toMatchObject({
    toolCount: 1,
    calls: { sampled: 1, untested: 0 },
  });
});

test("an oversized answer raises the client status even with a clean tool list", () => {
  const result = { content: [{ type: "text", text: "x".repeat(150_001) }] };
  const report = mcpReport(
    { tools: [{ name: "read" }], calls: [{ name: "read", result }] },
    { clients: ["claude"] },
  );
  expect(report.matrix.tools[0]!.clients.claude!.status).toBe("ok");
  expect(mcpClientSummary(report).clients[0]).toMatchObject({
    status: "warn",
    answers: { error: 0, warn: 1, info: 0 },
  });
});

test("the summary names only the clients the report checked", () => {
  const summary = mcpClientSummary(mcpReport(session, { clients: ["codex"] }));
  expect(summary.clients.map((client) => client.id)).toEqual(["codex"]);
  // The protocol-level finding does not depend on the client filter.
  expect(summary.protocol.codes).toContain("MCP0010");
});

test("a client's counts and status come from the report's cells and answers", () => {
  const report = mcpReport(session);
  const summary = mcpClientSummary(report);
  for (const client of summary.clients) {
    const cells = report.matrix.tools.map((row) => row.clients[client.id]!.status);
    const counted = client.tools.error + client.tools.warn + client.tools.info;
    expect(counted).toBe(cells.filter((status) => status !== "ok").length);
  }
});

test("the summary carries no tool name, argument or answer value", () => {
  const summary = mcpClientSummary(mcpReport(session));
  const json = JSON.stringify(summary);
  expect(json).not.toContain(SENTINEL);
  expect(json).not.toContain("n".repeat(70));
  expect(json).not.toContain("fine");
  expect(json).not.toContain("broken");
});

test("clients rejecting the whole list lose the control tool too", () => {
  const report = mcpReport(
    { tools: [{ name: "broken" }, { name: "control", inputSchema: { type: "object" } }] },
    { clients: ["codex", "gemini-cli", "claude-code"] },
  );
  for (const client of mcpClientSummary(report).clients) {
    const rejectsList = client.id !== "claude-code";
    expect(report.matrix.server[client.id]?.status).toBe(rejectsList ? "error" : "ok");
    expect(client.tools.error).toBe(rejectsList ? 2 : 1);
  }
});
