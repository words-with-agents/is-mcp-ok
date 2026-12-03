// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { describe, expect, it } from "vite-plus/test";
import McpGrid from "../../app/components/McpGrid.vue";
import { type McpCheck, type McpCheckDiagnostic, mcpGrid } from "../../app/lib/mcp";

const ok = { status: "ok" as const };
const diag = (
  code: string,
  tool: string | undefined,
  findings: McpCheckDiagnostic["findings"],
): McpCheckDiagnostic => ({
  code,
  severity: findings[0]!.severity,
  ...(tool ? { tool } : {}),
  clients: findings.map((f) => f.client),
  fix: "Fix it.",
  findings,
});

// Claude Code leaves run_query out and cuts summarize; VS Code cuts summarize too; Codex only renames get-page.
const check: McpCheck = {
  toolCount: 4,
  clients: [
    { id: "claude-code", label: "Claude Code" },
    { id: "vscode", label: "VS Code" },
    { id: "codex", label: "Codex" },
  ],
  diagnostics: [
    diag("MCP0006", "summarize", [
      { client: "claude-code", severity: "warn", effect: "truncated", message: "Cut at 2,048." },
      { client: "vscode", severity: "warn", effect: "truncated", message: "Cut at 1,024." },
    ]),
    diag("MCP0005", "run_query", [
      { client: "claude-code", severity: "error", effect: "excluded", message: "Left out." },
    ]),
    diag("MCP0007", "get-page", [
      { client: "codex", severity: "info", effect: "rewritten", message: "Renamed." },
    ]),
    diag("MCP0011", undefined, [
      { client: "vscode", severity: "info", effect: "context", message: "Too many tools." },
    ]),
  ],
  matrix: {
    server: { "claude-code": ok, vscode: { status: "info" }, codex: ok },
    tools: [
      { tool: "search", clients: { "claude-code": ok, vscode: ok, codex: ok } },
      { tool: "get-page", clients: { "claude-code": ok, vscode: ok, codex: { status: "info" } } },
      {
        tool: "run_query",
        clients: { "claude-code": { status: "error" }, vscode: ok, codex: ok },
      },
      {
        tool: "summarize",
        clients: { "claude-code": { status: "warn" }, vscode: { status: "warn" }, codex: ok },
      },
    ],
  },
};

function mount(onGo: (anchor: string) => void = () => {}) {
  const root = document.createElement("div");
  document.body.append(root);
  createApp({ render: () => h(McpGrid, { grid: mcpGrid(check), onGo }) }).mount(root);
  return root;
}

describe("the MCP check's grid", () => {
  it("gives each client with a problem a column and each tool it touches a row, server first, then worst first", () => {
    const grid = mcpGrid(check);
    expect(grid.clients.map((c) => c.id)).toEqual(["claude-code", "vscode"]);
    expect(grid.fine.map((c) => c.id)).toEqual(["codex"]);
    expect(grid.rows.map((r) => r.tool)).toEqual([undefined, "run_query", "summarize"]);
    // get-page has a finding only in Codex, which has no column, so it counts as kept with search.
    expect(grid.kept).toBe(2);
  });

  it("starts on the worst cell, and a picked cell says why with a link to its fix", async () => {
    const went: string[] = [];
    const root = mount((anchor) => went.push(anchor));
    const pressed = () =>
      [...root.querySelectorAll('[aria-pressed="true"]')].map((b) => b.getAttribute("aria-label"));
    expect(pressed()).toEqual(["left out: run_query in Claude Code"]);
    expect(root.querySelector(".mc-gd")!.textContent).toContain("Claude Code · run_query");

    root.querySelector<HTMLButtonElement>('[aria-label="cut: summarize in VS Code"]')!.click();
    await nextTick();
    expect(pressed()).toEqual(["cut: summarize in VS Code"]);
    const detail = root.querySelector(".mc-gd")!;
    expect(detail.textContent).toContain("VS Code · summarize");
    expect(detail.textContent).toContain("cut. Cut at 1,024.");
    const link = detail.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("#MCP0006-summarize");
    link.click();
    expect(went).toEqual(["MCP0006-summarize"]);
  });

  it("marks a cell a client keeps, and names the fine clients", () => {
    const root = mount();
    expect(root.querySelectorAll("tbody td:not([class]) button")).toHaveLength(0);
    expect(root.querySelector("tbody")!.textContent).toContain("kept");
    expect(root.textContent).toContain("2 other tools work in these clients.");
    expect(root.textContent).toContain("Fine in Codex.");
  });
});
