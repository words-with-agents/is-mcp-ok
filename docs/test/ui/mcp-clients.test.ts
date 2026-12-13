// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import { createApp, h, nextTick, ref, type VNode } from "vue";
import { afterEach, describe, expect, it } from "vite-plus/test";
import Mcp from "../../app/components/Mcp.vue";
import McpClients from "../../app/components/McpClients.vue";
import { type McpCheck, type McpCheckDiagnostic, mcpClients } from "../../app/lib/mcp";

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

describe("the MCP report's clients and fixes", () => {
  it("puts the worst findings first and keeps server and tool links with their client", () => {
    const { affected, clear } = mcpClients({ ...check, clients: [...check.clients].reverse() });
    expect(affected.map((c) => c.id)).toEqual(["claude-code", "vscode", "codex"]);
    expect(clear).toEqual([]);
    expect(affected.map((c) => c.findings.map((f) => f.anchor))).toEqual([
      ["MCP0005-run_query", "MCP0006-summarize"],
      ["MCP0006-summarize", "MCP0011"],
      ["MCP0007-get-page"],
    ]);
  });

  it("keeps client explanations separate and links notes to details", () => {
    let anchor = "";
    const root = mountReport(() =>
      h(McpClients, {
        report: check,
        onGo: (id) => {
          anchor = id;
        },
      }),
    );
    const rows = root.querySelectorAll("details");
    expect(rows).toHaveLength(3);
    expect(Array.from(rows, (row) => row.querySelector(".mc-amount")!.textContent)).toEqual([
      "error · 2 tools",
      "warning · Server + 1 tool",
      "note · 1 tool",
    ]);
    expect(rows[0]!.textContent).toContain("Cut at 2,048.");
    expect(rows[0]!.textContent).not.toContain("Cut at 1,024.");
    expect(rows[1]!.textContent).toContain("Server");
    const note = rows[2]!;
    expect(note.open).toBe(false);
    note.querySelector("summary")!.click();
    const link = note.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("#MCP0007-get-page");
    expect(link.textContent).toContain("Details");
    link.click();
    expect(anchor).toBe("MCP0007-get-page");
  });

  it("groups clients without findings without promising other tools load after an error", () => {
    const report = { ...check, diagnostics: [check.diagnostics[1]!] };
    const root = mountReport(() => h(McpClients, { report }));
    const rows = root.querySelectorAll("details");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector("summary")!.textContent).toContain("1 tool");
    expect(rows[0]!.textContent).toContain("run_query · error");
    expect(rows[0]!.textContent).not.toMatch(/search|works|no findings/i);
    expect(rows[1]!.textContent).toContain("2 clients with no findings");
    expect(rows[1]!.textContent).toContain("VS Code");
    expect(rows[1]!.textContent).toContain("Codex");
    expect(rows[1]!.open).toBe(false);
  });

  it("counts affected tools once and folds long lists without losing links", async () => {
    const diagnostics = Array.from({ length: 7 }, (_, i) =>
      diag("MCP0005", "tool_" + i, check.diagnostics[1]!.findings),
    );
    const report = {
      ...check,
      diagnostics: [...diagnostics, diag("MCP0006", "tool_0", check.diagnostics[0]!.findings)],
    };
    const root = mountReport(() => h(McpClients, { report }));
    const first = root.querySelector("details")!;
    first.open = true;
    expect(first.querySelector("summary")!.textContent).toContain("7 tools");
    expect(first.querySelectorAll("a")).toHaveLength(5);
    const toggle = first.querySelector("button")!;
    toggle.focus();
    toggle.click();
    await nextTick();
    const links = first.querySelectorAll("a");
    expect(links).toHaveLength(8);
    expect(document.activeElement).toBe(links[5]);
    expect(first.querySelector('a[href="#MCP0005-tool_6"]')).not.toBeNull();
    toggle.focus();
    toggle.click();
    await nextTick();
    expect(first.querySelectorAll("a")).toHaveLength(5);
    expect(document.activeElement).toBe(toggle);
  });

  it("shows all client names immediately on a clean report", () => {
    const root = mountReport(() => h(McpClients, { report: { ...check, diagnostics: [] } }));
    expect(root.querySelector("details")!.open).toBe(true);
    expect(root.querySelectorAll("li")).toHaveLength(3);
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
    await click(".mc-clients summary");
    await click('.mc-clients a[href="#MCP0005-lookup_1"]');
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

  it("returns to costs after closing the picker even with a diagnostic fragment", async () => {
    history.replaceState(null, "", "/#MCP0007-get-page");
    const step = ref<"reading" | undefined>();
    const root = mountReport(() =>
      h(Mcp, { url: "https://example.com", result: check, step: step.value, canSample: true }),
    );
    await nextTick();
    expect(root.querySelector<HTMLElement>(".mc-checks")?.style.display).not.toBe("none");
    expect(root.querySelector(".mc-prob li[data-on]")?.id).toBe("MCP0007-get-page");
    root.querySelectorAll("nav.mc-tabs button")[2]!.dispatchEvent(new MouseEvent("click"));
    step.value = "reading";
    await nextTick();
    expect(root.querySelector(".mc-checks")).toBeNull();
    step.value = undefined;
    await nextTick();
    expect(root.querySelector(".mc-tabs [aria-pressed=true]")?.textContent).toContain("Token cost");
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
      root.querySelector<HTMLButtonElement>(".mc-clients summary")!.click();
      await nextTick();
      const link = root.querySelector<HTMLAnchorElement>(".mc-clients a")!;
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
