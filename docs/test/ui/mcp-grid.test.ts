// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import { createApp, h, nextTick, type VNode } from "vue";
import { afterEach, describe, expect, it } from "vite-plus/test";
import Mcp from "../../app/components/Mcp.vue";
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
  budget: { ratio: 0, instructions: 0, tools: [], total: 0, outputSchemas: 0 },
  advice: [],
  answers: [],
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  history.replaceState(null, "", "/");
});

function mountReport(render: () => VNode) {
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp({ render });
  app.mount(root);
  cleanups.push(() => {
    app.unmount();
    root.remove();
  });
  return root;
}

function mount(onGo: (anchor: string) => void = () => {}, result = check) {
  return mountReport(() => h(McpGrid, { grid: mcpGrid(result), onGo }));
}

describe("the MCP check's grid", () => {
  it("gives each client a column and each tool a client with a problem touches a row, server first, then worst first", () => {
    const grid = mcpGrid(check);
    expect(grid.clients.map((c) => c.id)).toEqual(["claude-code", "vscode", "codex"]);
    expect(grid.fine.map((c) => c.id)).toEqual(["codex"]);
    expect(grid.rows.map((r) => r.tool)).toEqual([undefined, "run_query", "summarize"]);
    // get-page has a finding only in Codex, which has no column, so it counts as unlisted with search.
    expect(grid.unlisted).toBe(2);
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

  it("checks a cell with no problem, down the whole column of a client without one", () => {
    const root = mount();
    expect(root.querySelectorAll("tbody td.ok button")).toHaveLength(0);
    expect(root.querySelector("tbody")!.textContent).toContain("No problem with this row");
    // Claude Code leaves run_query out, which can take the whole list with it, so its other rows get a dot.
    const claude = [...root.querySelectorAll("tbody tr")].map((tr) => tr.children[1]!.className);
    expect(claude).toEqual(["", "s-error", "s-warn"]);
    expect(root.querySelector("tbody")!.textContent).toContain("No finding for this row");
    // Codex's column: the server, run_query and summarize, all kept.
    expect(
      [...root.querySelectorAll("tbody tr")].map((tr) => tr.lastElementChild!.className),
    ).toEqual(["ok", "ok", "ok"]);
    expect(root.textContent).toContain("2 other tools have no tool-specific findings");
    expect(root.querySelector(".mc-fine")).toBeNull();
  });

  it("names the clients as marks when no row has a problem", () => {
    const root = mount(undefined, { ...check, diagnostics: [], matrix: { server: {}, tools: [] } });
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelectorAll(".mc-fine li")).toHaveLength(3);
    expect(root.querySelector(".mc-fine")!.textContent).not.toContain("Fine in");
  });

  it("does not claim the other tool works when Claude Code rejects the whole list", () => {
    const report = mcpReport(
      {
        tools: [
          { name: "browse", inputSchema: { anyOf: [{ type: "object" }] } },
          { name: "search", inputSchema: { type: "object" } },
        ],
      },
      { clients: ["claude-code"] },
    );
    const root = mount(undefined, report);
    expect(root.textContent).toContain("none of them load");
    expect(root.textContent).not.toContain("works in these clients");
    expect(root.textContent).toContain("1 other tool has no tool-specific findings");
  });

  it("focuses the first newly revealed cell without changing the pick", async () => {
    const result = {
      ...check,
      toolCount: 9,
      diagnostics: Array.from({ length: 9 }, (_, i) =>
        diag("MCP0005", `tool_${i}`, check.diagnostics[1]!.findings),
      ),
    };
    const root = mount(undefined, result);
    const more = root.querySelector<HTMLButtonElement>(".mc-grid > button")!;
    expect(root.querySelectorAll("tbody tr")).toHaveLength(5);
    more.focus();
    more.click();
    await nextTick();
    expect(root.querySelectorAll("tbody tr")).toHaveLength(9);
    expect(document.activeElement).toBe(
      root.querySelector('[aria-label="left out: tool_5 in Claude Code"]'),
    );
    expect(root.querySelector('[aria-pressed="true"]')?.getAttribute("aria-label")).toBe(
      "left out: tool_0 in Claude Code",
    );
  });

  it.each(["run_query", undefined])(
    "opens and focuses the linked fix on every jump for %s",
    async (tool) => {
      const result = {
        ...check,
        diagnostics: [diag("MCP0005", tool, check.diagnostics[1]!.findings)],
      };
      const root = mountReport(() => h(Mcp, { result }));
      const link = root.querySelector<HTMLAnchorElement>(".mc-gd a")!;
      link.focus();
      link.click();
      await nextTick();
      await nextTick();
      expect(location.hash).toBe(tool ? "#MCP0005-run_query" : "#MCP0005");
      expect(document.activeElement).toBe(
        root.querySelector(tool ? ".mc-prob li[data-on]" : ".mc-prob[data-on]"),
      );

      const problem = root.querySelector<HTMLDetailsElement>(".mc-prob[data-on] > details")!;
      problem.open = false;
      problem.dispatchEvent(new Event("toggle"));
      await nextTick();
      expect(problem.open).toBe(false);

      link.focus();
      link.click();
      await nextTick();
      await nextTick();
      expect(problem.open).toBe(true);
      expect(document.activeElement).toBe(
        root.querySelector(tool ? ".mc-prob li[data-on]" : ".mc-prob[data-on]"),
      );
    },
  );
});
