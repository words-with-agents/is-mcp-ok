// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import { createApp, h, nextTick, ref, type VNode } from "vue";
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
  it("shows all client findings, server first, then worst first", () => {
    const grid = mcpGrid(check);
    expect(grid.clients.map((c) => c.id)).toEqual(["claude-code", "vscode", "codex"]);
    expect(grid.rows.map((r) => r.tool)).toEqual([undefined, "run_query", "summarize", "get-page"]);
    expect(grid.unlisted).toBe(1);
  });

  it("only opens a finding when picked and closes it on a second click", async () => {
    const went: string[] = [];
    const root = mount((anchor) => went.push(anchor));
    expect(root.querySelector(".mc-gd")).toBeNull();
    const cell = root.querySelector<HTMLButtonElement>(
      '[aria-label="Warning: summarize in VS Code (cut)"]',
    )!;
    cell.click();
    await nextTick();
    expect(cell.getAttribute("aria-expanded")).toBe("true");
    const detail = root.querySelector(".mc-gd")!;
    expect(detail.closest("tbody")?.querySelector("th")?.textContent).toBe("summarize");
    expect(detail.textContent).toContain("VS Code · Cut at 1,024.");
    const link = detail.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("#MCP0006-summarize");
    link.click();
    expect(went).toEqual(["MCP0006-summarize"]);
    cell.click();
    await nextTick();
    expect(cell.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector(".mc-gd")).toBeNull();
  });

  it("keeps a note in a client with no warnings or errors", async () => {
    const root = mount();
    root
      .querySelector<HTMLButtonElement>('[aria-label="Note: get-page in Codex (rewritten)"]')!
      .click();
    await nextTick();
    expect(root.querySelector(".mc-gd")?.textContent).toContain("Codex · Renamed.");
    expect(root.querySelector(".mc-gd a")?.getAttribute("href")).toBe("#MCP0007-get-page");
  });

  it("distinguishes a checked tool from one that might not load", () => {
    const root = mount();
    expect(root.querySelectorAll("tbody td.ok button")).toHaveLength(0);
    expect(root.querySelector("tbody")!.textContent).toContain("No problem with this row");
    // Claude Code leaves run_query out, which can take the whole list with it, so its other rows get a dot.
    const claude = [...root.querySelectorAll("tbody tr:first-child")].map(
      (tr) => tr.children[1]!.className,
    );
    expect(claude).toEqual(["", "s-error", "s-warn", ""]);
    expect(root.querySelector("tbody")!.textContent).toContain("No finding for this row");
    expect(
      [...root.querySelectorAll("tbody tr:first-child")].map(
        (tr) => tr.lastElementChild!.className,
      ),
    ).toEqual(["ok", "ok", "ok", "s-info"]);
    expect(root.textContent).toContain("1 other tool has no tool-specific findings");
  });

  it("names the clients when there are no findings", () => {
    const root = mount(undefined, { ...check, diagnostics: [], matrix: { server: {}, tools: [] } });
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelectorAll(".mc-keyline li")).toHaveLength(3);
    expect(root.querySelector<HTMLDetailsElement>(".mc-keyline details")?.open).toBe(true);
  });

  it("does not claim the other tool works when Claude Code rejects the whole list", async () => {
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
    root.querySelector<HTMLButtonElement>("td.s-error button")!.click();
    await nextTick();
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
    expect(root.querySelectorAll("tbody tr:first-child")).toHaveLength(5);
    root.querySelector<HTMLButtonElement>("td.s-error button")!.click();
    await nextTick();
    more.focus();
    more.click();
    await nextTick();
    expect(root.querySelectorAll("tbody tr:first-child")).toHaveLength(9);
    expect(document.activeElement).toBe(
      root.querySelector('[aria-label="Error: tool_5 in Claude Code (left out)"]'),
    );
    expect(root.querySelector('[aria-expanded="true"]')?.getAttribute("aria-label")).toBe(
      "Error: tool_0 in Claude Code (left out)",
    );
  });

  it("previews only the affected inputs and keeps the session fragment through navigation", async () => {
    const result = mcpReport({
      tools: ["team id", "project key", "valid"].map((key, i) => ({
        name: `lookup_${i}`,
        inputSchema: { type: "object", properties: { [key]: { type: "string" } } },
      })),
    });
    history.replaceState(null, "", "/session#s=example");
    const root = mountReport(() => h(Mcp, { result, session: true, url: "Example" }));
    const click = async (selector: string) => {
      root.querySelector<HTMLButtonElement>(selector)!.click();
      await nextTick();
    };
    expect(root.querySelector(".mc-impact h2")?.textContent).toBe("Claude Code skips 2 tools");
    expect(root.querySelector(".mc-patch")?.textContent).toContain("team_id");
    await click('[aria-label="Next tool"]');
    expect(root.querySelector(".mc-patch")?.textContent).toContain("project_key");
    await click('[role="switch"]');
    expect(root.querySelector(".mc-range:last-child b")?.textContent).toBe("3 tools");
    await click("aside button[aria-pressed=false]");
    expect(root.querySelector('[role="switch"]')).toBeNull();
    const picker = root.querySelector<HTMLSelectElement>(".mc-picker")!;
    picker.value = "MCP0005";
    picker.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("false");
    await click(".mc-tabs button:nth-child(2)");
    await click('[aria-label="Error: lookup_1 in Claude Code (left out)"]');
    await click(".mc-gd a");
    expect(root.querySelector(".mc-patch")?.textContent).toContain("project_key");
    expect(location.hash).toBe("#s=example");
    expect(root.querySelector(".mc-tabs button[aria-pressed=true]")?.textContent).toContain(
      "Fixes",
    );
  });

  it("explains the warning when an informational rewrite is listed first", () => {
    const result = mcpReport({
      tools: [
        {
          name: "get-page",
          annotations: { title: "Get page", readOnlyHint: true, openWorldHint: false },
          inputSchema: { type: "object" },
        },
      ],
    });
    const root = mountReport(() => h(Mcp, { result }));
    expect(root.querySelector(".mc-signal")?.textContent).toContain("MCP0007");
    expect(root.querySelector(".mc-impact > p")?.textContent).toContain(
      "VS Code gives get-page the description <empty>",
    );
  });

  it("does not preview renames that would merge inputs on the same tool", () => {
    const result = mcpReport(
      {
        tools: [
          {
            name: "lookup",
            inputSchema: {
              type: "object",
              properties: { "a _b": { type: "string" }, "a_ b": { type: "number" } },
            },
          },
        ],
      },
      { clients: ["claude-code"] },
    );
    const root = mountReport(() => h(Mcp, { result }));
    expect(root.querySelector('[role="switch"]')).toBeNull();
    expect(root.querySelector(".mc-range:last-child b")?.textContent).toBe("0 tools");
  });

  it("counts a tool only once when two inputs fail and uses a bar for large lists", () => {
    const result = mcpReport(
      {
        tools: Array.from({ length: 50 }, (_, i) => ({
          name: `lookup_${i}`,
          inputSchema: {
            type: "object",
            properties:
              i === 0 ? { "team id": { type: "string" }, "bad/key": { type: "string" } } : {},
          },
        })),
      },
      { clients: ["claude-code"] },
    );
    const root = mountReport(() => h(Mcp, { result }));
    expect(root.querySelector(".mc-range:last-child b")?.textContent).toBe("49 tools");
    expect(root.querySelector("rect.affected")?.getAttribute("width")).toBe("1");
    expect(root.querySelector('[role="switch"]')).toBeNull();
    expect(root.querySelector(".mc-split aside")).toBeNull();
  });

  it("does not project availability for mixed exclusions", () => {
    const result = mcpReport({
      tools: [
        {
          name: "lookup",
          inputSchema: { type: "object", properties: { "bad id": { type: "string" } } },
        },
        { name: "browse", inputSchema: { anyOf: [{ type: "object" }] } },
      ],
    });
    const root = mountReport(() => h(Mcp, { result }));
    expect(root.querySelector(".mc-availability")).toBeNull();
    expect(root.querySelector('[role="switch"]')).toBeNull();
  });

  it("shows a clean result without a picker or an empty cost tab", () => {
    const result = { ...check, diagnostics: [], matrix: { server: {}, tools: [] } };
    const root = mountReport(() => h(Mcp, { result }));
    expect(root.querySelector('[aria-label="Fixes"]')?.textContent).toContain(
      "No errors or warnings",
    );
    expect(root.querySelector(".mc-picker")).toBeNull();
    expect(root.querySelector(".mc-tabs")?.textContent).not.toContain("Token cost");
  });

  it("reveals a shared note once the sample step closes", async () => {
    history.replaceState(null, "", "/#MCP0007-get-page");
    const step = ref<"reading" | undefined>("reading");
    const root = mountReport(() =>
      h(Mcp, { url: "https://example.com", result: check, step: step.value }),
    );
    expect(root.querySelector(".mc-checks")).toBeNull();
    step.value = undefined;
    await nextTick();
    await nextTick();
    expect(root.querySelector<HTMLElement>(".mc-checks")?.style.display).not.toBe("none");
    expect(root.querySelector<HTMLDetailsElement>(".mc-prob[data-on] details")?.open).toBe(true);
    expect(root.querySelector(".mc-prob li[data-on]")?.id).toBe("MCP0007-get-page");
  });

  it.each(["run_query", undefined])(
    "opens and focuses the linked fix on every jump for %s",
    async (tool) => {
      const result = {
        ...check,
        diagnostics: [diag("MCP0005", tool, check.diagnostics[1]!.findings)],
      };
      const root = mountReport(() => h(Mcp, { result }));
      root.querySelector<HTMLButtonElement>(".mc-tabs button:nth-child(2)")!.click();
      await nextTick();
      root.querySelector<HTMLButtonElement>("td.s-error button")!.click();
      await nextTick();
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
