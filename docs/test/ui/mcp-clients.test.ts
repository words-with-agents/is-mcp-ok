// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import { createApp, h, nextTick, ref, type VNode } from "vue";
import { afterEach, describe, expect, it } from "vite-plus/test";
import Mcp from "../../app/components/Mcp.vue";
import McpClients from "../../app/components/McpClients.vue";
import McpConsole from "../../app/components/McpConsole.vue";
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
  it("labels the comparison filter and leaves the overall verdict and notes intact", async () => {
    const root = mountReport(() => h(McpConsole, { report: check }));
    const filter = root.querySelector<HTMLSelectElement>(".mc-client-filter")!;
    const verdict = root.querySelector(".mc-checks .mc-summary")!;
    const notes = root.querySelector(".mc-checks .mc-probs")!;
    const overall = verdict.textContent;
    const allNotes = notes.textContent;
    expect(filter.labels?.[0]?.textContent).toContain("Filter client comparison");
    expect(overall).toContain("Overall compatibility");
    expect(root.querySelector(".mc-notes")?.textContent).toContain("all checked clients");
    filter.value = "codex";
    filter.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelectorAll(".mc-clients thead th")).toHaveLength(2);
    expect(
      root.querySelector(".mc-clients thead th:nth-child(2)")?.getAttribute("aria-label"),
    ).toBe("Codex");
    expect(verdict.textContent).toBe(overall);
    expect(notes.textContent).toBe(allNotes);
  });

  it("sorts clients by severity and puts server findings above affected tools", () => {
    const { clients, tools, clear } = mcpClients({
      ...check,
      clients: [...check.clients].reverse(),
    });
    expect(clients.map((c) => c.id)).toEqual(["claude-code", "vscode", "codex"]);
    expect(tools.map((row) => row.tool)).toEqual([undefined, "run_query", "summarize", "get-page"]);
    expect(tools.map((row) => row.cells.map((cell) => cell.first?.anchor))).toEqual([
      [undefined, "MCP0011", undefined],
      ["MCP0005-run_query", undefined, undefined],
      ["MCP0006-summarize", "MCP0006-summarize", undefined],
      [undefined, undefined, "MCP0007-get-page"],
    ]);
    expect(clear).toBe(1);
  });

  it("opens one client's explanation and links to the relevant note", async () => {
    let anchor = "";
    const root = mountReport(() =>
      h(McpClients, {
        report: check,
        onGo: (id) => {
          anchor = id;
        },
      }),
    );
    const open = async (label: string) => {
      root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
      await nextTick();
    };
    expect(root.querySelectorAll("thead th")).toHaveLength(4);
    await open("Warning: summarize in Claude Code");
    expect(root.textContent).toContain("Cut at 2,048.");
    expect(root.textContent).not.toContain("Cut at 1,024.");
    await open("Note: get-page in Codex");
    expect(root.textContent).not.toContain("Cut at 2,048.");
    const link = root.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("#MCP0007-get-page");
    expect(link.textContent).toContain("Details");
    link.click();
    expect(anchor).toBe("MCP0007-get-page");
    await open("Note: get-page in Codex");
    expect(root.querySelector("a")).toBeNull();
  });

  it("keeps all client names without promising other tools load after an error", () => {
    const report = { ...check, diagnostics: [check.diagnostics[1]!] };
    const root = mountReport(() => h(McpClients, { report }));
    expect(root.querySelectorAll("thead th")).toHaveLength(4);
    expect(root.querySelectorAll("td button")).toHaveLength(1);
    expect(root.querySelector(".mc-legend")?.textContent).toBe("Error");
    expect(root.textContent).not.toMatch(/search|works/i);
    expect(root.textContent).toContain("3 tools with no tool-specific findings");
  });

  it("groups multiple rules in one cell and focuses the first newly shown tool", async () => {
    const diagnostics = Array.from({ length: 7 }, (_, i) =>
      diag("MCP0005", "tool_" + i, check.diagnostics[1]!.findings),
    );
    const report = {
      ...check,
      toolCount: 7,
      diagnostics: [diag("MCP0006", "tool_0", check.diagnostics[0]!.findings), ...diagnostics],
    };
    const root = mountReport(() => h(McpClients, { report }));
    expect(root.querySelectorAll("tbody")).toHaveLength(5);
    root.querySelector<HTMLButtonElement>('[aria-label="Error: tool_0 in Claude Code"]')!.click();
    await nextTick();
    expect([...root.querySelectorAll("a")].map((link) => link.hash)).toEqual([
      "#MCP0005-tool_0",
      "#MCP0006-tool_0",
    ]);
    const toggle = root.querySelector<HTMLButtonElement>(".mc-more")!;
    toggle.focus();
    toggle.click();
    await nextTick();
    expect(root.querySelectorAll("tbody")).toHaveLength(7);
    expect(document.activeElement).toBe(root.querySelectorAll("tbody")[5]!.querySelector("tr"));
    toggle.focus();
    toggle.click();
    await nextTick();
    expect(root.querySelectorAll("tbody")).toHaveLength(5);
    expect(document.activeElement).toBe(toggle);
  });

  it("mounts at most 100 more rows per click on a long comparison", async () => {
    const diagnostics = Array.from({ length: 250 }, (_, i) =>
      diag("MCP0005", "tool_" + i, check.diagnostics[1]!.findings),
    );
    const root = mountReport(() =>
      h(McpClients, { report: { ...check, toolCount: 250, diagnostics } }),
    );
    const more = root.querySelector<HTMLButtonElement>(".mc-more")!;
    const rows = () => root.querySelectorAll("tbody");
    const state = () => [
      rows().length,
      more.textContent.trim(),
      more.getAttribute("aria-expanded"),
    ];
    const seen = [state()];
    for (const first of [5, 105, 205]) {
      more.click();
      await nextTick();
      seen.push(state());
      expect(document.activeElement === rows()[first]?.querySelector("tr"), `row ${first}`).toBe(
        true,
      );
    }
    more.click();
    await nextTick();
    seen.push(state());
    expect(seen).toEqual([
      [5, "Show 100 of 245 more", "false"],
      [105, "Show 100 of 145 more", "false"],
      [205, "Show 45 more", "false"],
      [250, "Show less", "true"],
      [5, "Show 100 of 245 more", "false"],
    ]);
  });

  it("shows all client names immediately on a clean report", () => {
    const root = mountReport(() => h(McpClients, { report: { ...check, diagnostics: [] } }));
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelectorAll("li")).toHaveLength(3);
  });

  it("keeps CI beside the prompt and lets visitors try tools from Clients, then cancel", async () => {
    const step = ref<"open" | undefined>();
    const result = { ...check, ci: "npx is-mcp-ok https://example.com" };
    const root = mountReport(() =>
      h(Mcp, {
        result,
        url: "https://example.com",
        canSample: true,
        step: step.value,
        onReopenStep: () => {
          step.value = "open";
        },
        onSkipStep: () => {
          step.value = undefined;
        },
      }),
    );
    const ci = root.querySelector<HTMLButtonElement>('.mc-actions [aria-controls="mc-ci"]')!;
    expect(ci.nextElementSibling?.textContent).toContain("Copy fix prompt");
    expect(ci.getAttribute("aria-expanded")).toBe("false");
    ci.click();
    await nextTick();
    expect(root.querySelector<HTMLElement>("#mc-ci")!.style.display).not.toBe("none");
    expect(ci.getAttribute("aria-expanded")).toBe("true");
    root.querySelector<HTMLButtonElement>(".mc-tabs button:nth-child(2)")!.click();
    await nextTick();
    root.querySelector<HTMLButtonElement>(".mc-try-tools")!.click();
    await nextTick();
    root.querySelector<HTMLButtonElement>(".mc-step-skip button")!.click();
    await nextTick();
    expect(root.querySelector(".mc-tabs [aria-pressed=true]")?.textContent).toContain("Clients");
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
    const picker = root.querySelector<HTMLSelectElement>('[aria-label="Choose a problem"]')!;
    picker.value = "MCP0005";
    picker.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("false");
    await click(".mc-tabs button:nth-child(2)");
    await click('[aria-label="Error: lookup_1 in Claude Code"]');
    await click('.mc-clients a[href="#MCP0005-lookup_1"]');
    expect(root.querySelector(".mc-patch")?.textContent).toContain("project_key");
    expect(location.hash).toBe("#s=example");
    expect(root.querySelector(".mc-tabs button[aria-pressed=true]")?.textContent).toContain(
      "Fixes",
    );
    const filter = root.querySelector<HTMLSelectElement>(
      '[aria-label="Filter by client or tool"]',
    )!;
    filter.value = "tool:lookup_0";
    filter.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelector(".mc-patch")?.textContent).toContain("team_id");
    expect(root.querySelector(".mc-availability")).toBeNull();
    expect(root.querySelector('[role="switch"]')).toBeNull();
  });

  it("keeps diagnostic fixes and clears a client missing from the next report", async () => {
    const report = ref(check);
    const root = mountReport(() => h(McpConsole, { report: report.value }));
    const filter = root.querySelector<HTMLSelectElement>(
      '[aria-label="Filter by client or tool"]',
    )!;
    filter.value = "client:vscode";
    filter.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelector(".mc-impact")?.textContent).toContain("Fix it.");
    report.value = mcpReport(
      { tools: [{ name: "lookup", inputSchema: { type: "object" } }] },
      { clients: ["claude-directory"] },
    );
    await nextTick();
    expect(filter.value).toBe("");
    expect(root.querySelector(".mc-impact")).toBeTruthy();
  });

  it("shows only the selected client's severity, message and fix", async () => {
    const result = mcpReport(
      {
        tools: [
          { name: "lookup", inputSchema: { type: "object" }, annotations: { title: "Lookup" } },
        ],
      },
      { clients: ["claude-directory", "chatgpt"] },
    );
    const root = mountReport(() => h(Mcp, { result }));
    const filter = root.querySelector<HTMLSelectElement>(
      '[aria-label="Filter by client or tool"]',
    )!;
    filter.value = "client:chatgpt";
    filter.dispatchEvent(new Event("change"));
    await nextTick();
    const impact = root.querySelector(".mc-impact")?.textContent;
    expect(impact).toContain("Note");
    expect(impact).toContain("ChatGPT doesn't treat");
    expect(impact).toContain("on tools that only read");
    expect(impact).not.toContain("destructiveHint");
    root.querySelector<HTMLButtonElement>('.mc-prob [aria-label^="Copy a link to"]')!.click();
    await nextTick();
    expect(filter.value).toBe("client:chatgpt");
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

  it("counts a tool only once when two inputs fail and uses a bar for large lists", async () => {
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
    expect(root.querySelector(".mc-split aside [aria-pressed]")).toBeNull();
    const selector = '[aria-label="Filter by client or tool"]';
    const filter = root.querySelector<HTMLSelectElement>(selector)!;
    filter.value = "tool:lookup_1";
    filter.dispatchEvent(new Event("change"));
    await nextTick();
    expect(root.querySelector(".mc-nothing")?.textContent).toContain("No matching problems");
    root.querySelector<HTMLButtonElement>(".mc-split aside > .mc-link")!.click();
    await nextTick();
    expect(root.querySelector<HTMLSelectElement>(selector)?.value).toBe("");
    expect(root.querySelector(".mc-probs")).toBeTruthy();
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
    const { budget } = mcpReport({ tools: [{ name: "search", inputSchema: { type: "object" } }] });
    const result = { ...check, budget };
    const root = mountReport(() =>
      h(Mcp, { url: "https://example.com", result, step: step.value, canSample: true }),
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

  it("paginates long tools-list advice groups 100 rows at a time", async () => {
    const advice = Array.from({ length: 250 }, (_, i) => ({
      rule: "list/description-no-when",
      tool: `tool_${i}`,
      message: "Say when to use this tool.",
      fix: "Add when to call it.",
    }));
    const root = mountReport(() => h(McpConsole, { report: { ...check, advice } }));
    expect(root.querySelectorAll(".mc-adv .mc-tools li")).toHaveLength(30);
    const more = root.querySelector<HTMLButtonElement>(".mc-adv .mc-more")!;
    expect(more.textContent).toContain("Show 100 of 220 more");
    more.click();
    await nextTick();
    expect(root.querySelectorAll(".mc-adv .mc-tools li")).toHaveLength(130);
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
      root.querySelector<HTMLButtonElement>(".mc-clients td button")!.click();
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
