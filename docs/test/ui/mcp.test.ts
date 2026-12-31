// @vitest-environment happy-dom
import { createApp, createSSRApp, h, nextTick, reactive, shallowReactive } from "vue";
import { renderToString } from "vue/server-renderer";
import { MCP_CLIENT_LABELS, mcpReport } from "is-mcp-ok";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import deepWiki from "../../../test/fixtures/deepwiki.json";
import Mcp from "../../app/components/Mcp.vue";
import Overlays from "../../app/components/Overlays.vue";
import {
  type McpCheck,
  HOME_CLIENTS,
  mcpAuthPrompt,
  mcpFailure,
  mcpFixPrompt,
  anchorOf,
  mcpAnchor,
  mcpClients,
  mcpHash,
  mcpProblems,
  mcpTarget,
  mcpUrl,
  mcpVerdict,
  sharedFix,
  sharedHead,
} from "../../app/lib/mcp";

const URL = "https://mcp.example.com/mcp";
const ok = { status: "ok" as const };

// Two clients: Cursor drops a tool (error), the Directory wants titles (warn), Codex rewrites a name (info).
const check: McpCheck = {
  server: { name: "Example", version: "1.2.0" },
  toolCount: 2,
  clients: [
    { id: "cursor", label: "Cursor" },
    { id: "claude-directory", label: "Anthropic's Connectors Directory" },
    { id: "codex", label: "Codex" },
  ],
  diagnostics: [
    {
      code: "MCP0001",
      severity: "warn",
      tool: "search",
      clients: ["claude-directory"],
      fix: "Add `title` to the tool's annotations.",
      findings: [
        {
          client: "claude-directory",
          severity: "warn",
          effect: "review",
          message: "Directory review requires a title.",
          source: { url: "https://claude.com/docs/connectors" },
        },
      ],
    },
    {
      code: "MCP0005",
      severity: "error",
      tool: "fetch_everything",
      clients: ["cursor"],
      fix: "Split the tool.",
      findings: [
        {
          client: "cursor",
          severity: "error",
          effect: "excluded",
          message: "Cursor leaves it out.",
        },
      ],
    },
    {
      code: "MCP0007",
      severity: "info",
      tool: "search",
      clients: ["codex"],
      fix: "Nothing to change.",
      findings: [
        {
          client: "codex",
          severity: "info",
          effect: "rewritten",
          message: "Codex prefixes the name.",
        },
      ],
    },
  ],
  matrix: {
    server: { cursor: ok, "claude-directory": ok, codex: ok },
    tools: [
      {
        tool: "search",
        clients: { cursor: ok, "claude-directory": { status: "warn" }, codex: { status: "info" } },
      },
      {
        tool: "fetch_everything",
        clients: { cursor: { status: "error" }, "claude-directory": ok, codex: ok },
      },
    ],
  },
  ci: `npx is-mcp-ok@latest ${URL}`,
  budget: { ratio: 0, instructions: 0, tools: [], total: 0, outputSchemas: 0 },
  advice: [],
  answers: [],
};

describe("the MCP check's reading of an answer", () => {
  it("sorts problems worst first and keeps notes apart", () => {
    expect(mcpProblems(check).map((p) => `${p.code} ${p.severity}`)).toEqual([
      "MCP0005 error",
      "MCP0001 warn",
      "MCP0007 info",
    ]);
  });

  it("says which clients break", () => {
    expect(mcpVerdict(check)).toEqual({
      status: "error",
      title: "1 error · 1 warning",
      detail: "Breaks in 1 of 3 clients",
    });
    const clean = { ...check, diagnostics: [], matrix: { server: {}, tools: [] } };
    expect(mcpVerdict(clean)).toEqual({
      status: "ok",
      title: "",
      detail: "No errors or warnings across 3 clients",
    });
  });

  it("counts distinct fixes even when one warning applies to every tool", () => {
    const report = mcpReport(deepWiki);
    expect(report.diagnostics).toHaveLength(6);
    expect(mcpVerdict(report)).toEqual({
      status: "warn",
      title: "2 warnings",
      detail: "No errors across 9 clients",
    });
  });

  it("keeps spec warnings visible with no client findings", () => {
    const report = mcpReport({
      tools: [
        {
          name: "broken",
          description: "Find a task by id.",
          inputSchema: { type: "object" },
          annotations: { readOnlyHint: "yes" },
        },
      ],
    });
    expect(mcpVerdict(report)).toEqual({
      status: "warn",
      title: "1 warning",
      detail: "No errors across 9 clients",
    });
  });

  it("does not count the standard harness as a break in all of Copilot Studio", () => {
    const scoped = {
      ...check,
      diagnostics: [],
      copilotStudioStandardBreaks: true as const,
      matrix: { server: {}, tools: [] },
    };
    expect(mcpVerdict(scoped)).toEqual({
      status: "warn",
      title: "",
      detail: "No errors across 3 clients",
    });
  });

  it("copies a reproducible check with one removable line per issue and no tool names", () => {
    const prompt = mcpFixPrompt(check, URL);
    expect(prompt).toContain(`npx is-mcp-ok@latest ${URL}`);
    expect(prompt.match(/^- MCP\d+/gm)?.sort()).toEqual(["- MCP0001", "- MCP0005"]);
    expect(prompt).not.toContain("fetch_everything");
  });

  it.each([undefined, "/session#s=recording"])(
    "copies findings and verifies a fresh recording for a session (link: %s)",
    async (sessionLink) => {
      const result = {
        ...check,
        diagnostics: [...check.diagnostics, { ...check.diagnostics[0]!, tool: "find" }],
      };
      const root = document.createElement("div");
      const app = createApp({
        render: () => h(Mcp, { url: "Example", result, session: true, sessionLink }),
      });
      app.mount(root);
      const clipboard = vi.spyOn(navigator.clipboard, "write").mockResolvedValue(undefined);
      try {
        root.querySelector<HTMLButtonElement>(".mc-copy")!.click();
        const [item] = clipboard.mock.calls[0]![0];
        const prompt = await (await item!.getType("text/plain")).text();
        expect(prompt).toContain("MCP0005");
        expect(prompt).toContain("`fetch_everything`: Split the tool.");
        expect(prompt).toContain("MCP0001");
        expect(prompt).toContain("`search`, `find`: Add `title` to the tool's annotations.");
        expect(prompt).not.toContain("MCP0007");
        expect(prompt).toContain("After fixing");
        expect(prompt).toContain("record a fresh session");
        expect(prompt).toContain("npx is-mcp-ok@latest fresh-session.json");
        expect(prompt).toContain("`npx is-mcp-ok@latest <url> --call samples.json`");
        expect(prompt).toContain("use that report directly");
        expect(prompt).not.toContain("mcp-session.json");
        expect(prompt).not.toContain("#s=recording");
      } finally {
        app.unmount();
        clipboard.mockRestore();
      }
    },
  );

  it("includes sign-in in the verification command for a signed-in report", () => {
    expect(mcpFixPrompt({ ...check, signedIn: "browser" }, URL)).toContain(
      `npx is-mcp-ok@latest ${URL} --login`,
    );
  });

  it("names each diagnostic by code and tool in the URL fragment", () => {
    const problems = mcpProblems(check);
    expect(mcpAnchor({ code: "MCP0001", tool: "get-blog-post" })).toBe("MCP0001-get-blog-post");
    expect(mcpAnchor({ code: "MCP0009" })).toBe("MCP0009");
    expect(mcpHash("MCP0001-my tool")).toBe("#MCP0001-my%20tool");
    expect(anchorOf("#MCP0001-my%20tool")).toBe("MCP0001-my tool");
    expect(anchorOf("#%E0%A4%A")).toBe("");

    expect(mcpTarget(problems, "MCP0001-search")).toMatchObject({
      problem: { code: "MCP0001", severity: "warn" },
      item: { tool: "search" },
      anchor: "MCP0001-search",
    });
    // The code part in any case, as the docs' anchors are lower case; a bare code is its first problem.
    expect(mcpTarget(problems, "mcp0007-search")).toMatchObject({
      problem: { code: "MCP0007", severity: "info" },
      anchor: "MCP0007-search",
    });
    expect(mcpTarget(problems, "mcp0005")).toMatchObject({ anchor: "MCP0005" });
    expect(mcpTarget(problems, "MCP0005")?.item).toBeUndefined();
    expect(mcpTarget(problems, "MCP0001-nope")).toBeUndefined();
    expect(mcpTarget(problems, "")).toBeUndefined();
  });

  it("shows a fix once when tools differ only in a quoted value", () => {
    const title = (t: string) => `Add \`title: "${t}"\` to the tool's annotations.`;
    expect(sharedFix([title("Get Blog Post"), title("Get Changelog")])).toEqual({
      fix: 'Add `title: "…"` to the tool\'s annotations.',
      values: ["Get Blog Post", "Get Changelog"],
    });
    // Different sentences, or the same one twice, have no shared fix.
    expect(sharedFix(["Split the tool.", "Rename the tool."])).toBeUndefined();
    expect(sharedFix([title("A"), title("A")])).toBeUndefined();
    // A quote escaped inside the value doesn't end it.
    expect(sharedFix([title('Say \\"Hi\\"'), title('Say \\"Bye\\"')])).toBeUndefined();
  });

  it("shows the sentences every fix starts with once, and what some add", () => {
    expect(sharedHead(["Rename it.", "Rename it. Then list the values."])).toEqual({
      head: "Rename it.",
      rest: ["", "Then list the values."],
    });
    expect(sharedHead(["Split it.", "Rename it."])).toBeUndefined();
    expect(sharedHead(["Rename it.", "Rename it."])).toBeUndefined();
  });

  it("adds https to a bare host", () => {
    expect(mcpUrl(" mcp.deepwiki.com/mcp ")).toBe("https://mcp.deepwiki.com/mcp");
    expect(mcpUrl("http://example.com")).toBe("http://example.com");
  });

  it("hands the agent a prompt that fits the command: a token in TOKEN, or a sign-in with --login", () => {
    const header = `npx is-mcp-ok@latest ${URL} --header "Authorization: Bearer $TOKEN"`;
    expect(mcpAuthPrompt(header, "mcp.example.com")).toContain(
      "with my token for mcp.example.com in TOKEN",
    );
    const login = mcpAuthPrompt(`npx is-mcp-ok@latest ${URL} --login`, "mcp.example.com", true);
    expect(login).toBe(
      `Run \`npx is-mcp-ok@latest ${URL} --login\`. Let me sign in to mcp.example.com through any login link it shows, then fix the reported MCP issues.`,
    );
    expect(login).not.toContain("TOKEN");
  });

  it("words failures plainly, with what the server said when it adds something", () => {
    expect(mcpFailure({ code: "not-mcp", message: "initialize answered HTTP 405." })).toEqual({
      title: "That URL isn't an MCP server",
      text: "It didn't answer like one. The endpoint often ends in /mcp.",
      said: "initialize answered HTTP 405.",
    });
    expect(mcpFailure({ code: "private-host", message: "anything" })).toMatchObject({
      local: true,
    });
    expect(mcpFailure({ code: "private-host", message: "anything" }).said).toBeUndefined();
    expect(mcpFailure({ code: "boom" }).title).toBe("Something went wrong");
  });
});

/** The check as the page at `/` renders it. */
async function render(props: Record<string, unknown> = {}) {
  const app = createSSRApp({ render: () => [h(Mcp, props), h(Overlays)] });
  return renderToString(app);
}

describe("the MCP check page on a server", () => {
  it("labels groups only when fixes have different severities", async () => {
    const warnings = mcpReport({
      tools: [{ name: "search.docs", inputSchema: { type: "object" } }],
    });
    const html = await render({ url: URL, result: warnings });
    const aside = html.match(/<aside aria-label="Problems">(.*?)<\/aside>/s)?.[1];
    expect(aside).toContain("<button");
    expect(aside).not.toContain("<h2");
    expect(html).toContain("Fixes <span>3</span>");
    const mixed = await render({ url: URL, result: check });
    expect(mixed).toContain("<h2>Blocking");
    expect(mixed).toContain("<h2>Warnings");
  });

  it("renders the form, three servers to try and every client", async () => {
    const html = await render();
    expect(html).toContain("MCP inspector and doctor");
    expect(html).toContain("Free, no sign-up.");
    expect(html).not.toContain("We never keep URLs.");
    for (const s of ["mcp.deepwiki.com/mcp", "nuxt.com/mcp", "mcp.linear.app/mcp"])
      expect(html).toContain(s);
    for (const [, label] of HOME_CLIENTS)
      expect(html).toContain(`title="${label.replaceAll("'", "&#39;")}"`);
  });

  it("names the same clients as the library, which the home doesn't import", () => {
    expect(Object.fromEntries(HOME_CLIENTS)).toEqual(MCP_CLIENT_LABELS);
  });

  it("shows the examples, the questions and the CI step under the form until a server is checked", async () => {
    const home = await render();
    const main = home.match(/<main\b[^>]*>(.*?)<\/main>/s)?.[1];
    expect(main).toContain("Catch missing or renamed tools before your users do");
    expect(main).toContain("When and where do my tools run?");
    expect(main).toContain("Catch missing tools before you merge");
    expect(main).toContain("npx is-mcp-ok@0.3.3 tools.json --quiet");
    for (const [tool, code] of [
      ["run_query", "mcp0005"],
      ["search.docs", "mcp0007"],
      ["list_orders", "mcp0006"],
    ]) {
      expect(main).toContain(`Copy prompt for ${tool}`);
      expect(main).toContain(`/docs/reference/mcp#${code}`);
    }
    expect(main).not.toContain("<footer");
    expect(home.slice(home.indexOf("</main>"))).toContain("<footer");
    const checked = await render({ url: URL, pending: true });
    expect(checked).not.toContain("Catch missing or renamed tools");
    expect(checked).not.toContain("Catch missing tools before you merge");
  });

  it("swaps the form for the server's URL and a way back once a server is checked", async () => {
    const html = await render({ url: URL, pending: true });
    expect(html).not.toContain('id="mcp-url"');
    expect(html).toContain('<p class="mc-endpoint mono">mcp.example.com/mcp</p>');
    expect(html).toContain("New check");
  });

  it("keeps the endpoint visible through loading, sign-in and the sample step", async () => {
    const endpoint = '<p class="mc-endpoint mono">mcp.example.com/mcp</p>';
    const pending = await render({ url: URL, pending: true });
    expect(pending).toContain(endpoint);
    expect(pending).toContain("Reading the tools list…");
    expect(pending).toContain("logs no URL, host or tool name");
    const error = { code: "auth-required", command: "check", oauth: true };
    expect(await render({ url: URL, error, signIn: "ready" })).toContain(endpoint);
    expect(await render({ url: URL, result: check, step: "open" })).toContain(endpoint);
  });

  it("waits for the tab to identify the server on a sign-in return", async () => {
    const html = await render({ pending: true });
    expect(html).toContain("Finishing sign-in…");
    expect(html).not.toContain('id="mcp-url"');
    expect(html).not.toContain("Catch missing or renamed tools");
    expect(html).not.toContain("reads the list once");
  });

  it("credits the tab, not the Worker, for the check after sign-in", async () => {
    const html = await render({ url: URL, pending: true, finishingSignIn: true });
    expect(html).toContain("This tab reads the tools list and builds the report.");
    expect(html).not.toContain("ismcpok.dev reads the list");
  });

  it("lists warnings by problem and opens just the first fix", async () => {
    const html = await render({ url: URL, result: mcpReport(deepWiki), canSample: true });
    expect(html).toContain('aria-label="Problems"');
    expect(html).toContain("3 tools · Claude connector directory");
    expect(html).toContain("Missing safety hints");
    expect(html).toContain("Missing display titles");
    expect(html).toContain("ChatGPT</b> (note)");
    expect(html).toContain("~553 tokens");
    expect(html.match(/Technical details/g)).toHaveLength(1);
    expect(html.indexOf("Missing safety hints")).toBeLessThan(html.indexOf("Client checks"));
  });

  it("respects declared write access in the suggested fix", async () => {
    const result = mcpReport({
      tools: [
        {
          name: "write",
          inputSchema: { type: "object" },
          annotations: { title: "Write", readOnlyHint: false },
        },
      ],
    });
    const html = await render({ url: URL, result });
    expect(html).toContain("Check safety hints");
    expect(html).not.toContain("Missing safety hints");
    expect(html).toContain("destructiveHint: true");
  });

  it("does not give a client credit for flagging protocol-only tool names", async () => {
    const longName = "a".repeat(65);
    const result = mcpReport(
      {
        tools: [longName, "bad/name"].map((name) => ({
          name,
          inputSchema: { type: "object" },
          annotations: { title: "Example", readOnlyHint: true },
        })),
      },
      { clients: ["claude-directory"] },
    );
    const names = mcpProblems(result).find((problem) => problem.code === "MCP0003");
    expect(names?.items.map(({ tool, findings }) => [tool, findings.map((f) => f.client)])).toEqual(
      [
        [longName, ["claude-directory"]],
        ["bad/name", []],
      ],
    );
    const html = await render({ url: URL, result });
    expect(html).toContain('id="MCP0003"');
    expect(html).not.toContain('aria-label="Problems"');
  });

  it("shows fixes before client checks and keeps technical details and the CI command folded", async () => {
    const html = await render({ url: URL, result: check });
    expect(html).toContain("Breaks in 1 of 3 clients");
    expect(html).toContain("1 error · 1 warning");
    expect(html).toMatch(/<h1>Example <span class="mono">1\.2\.0<\/span><\/h1>/);
    expect(html).toContain('<p class="mc-endpoint mono">mcp.example.com/mcp</p>');
    expect(html).toContain("Copy fix prompt");
    expect(html.indexOf("Clients leave tools out")).toBeLessThan(
      html.indexOf("Missing display titles"),
    );
    expect(html.indexOf("Missing display titles")).toBeLessThan(html.indexOf("Client checks"));
    expect(html).toContain('href="https://ismcpok.dev/docs/reference/mcp#mcp0005"');
    expect(html).toContain("Notes on client behavior");
    const clients = html.slice(html.indexOf('aria-label="Client checks"'));
    expect(clients).toContain('aria-label="Client comparison"');
    expect(clients).toContain("<table");
    expect(clients.indexOf("Cursor")).toBeLessThan(clients.indexOf("Anthropic"));
    expect(clients).toContain('aria-label="Note: search in Codex"');
    expect(html).toContain('<p class="mc-meta">2 tools</p>');
    expect(html).toContain('<details class="mc-pd"><summary class="mc-pt">');
    expect(html).toContain("1 tool · Cursor");
    expect(html).not.toContain('<details class="mc-pd" open>');
    expect(html).toContain('aria-label="Client checks"');
    expect(html).toContain("Run in CI");
    expect(html).toContain(`title="${check.ci}"`);
    expect(html).toContain('href="/docs/guide/ci"');
    expect(html).not.toContain("--copilot-studio-standard");
    // Only the selected fix is mounted.
    expect(html).toContain('id="MCP0005"');
    expect(html).not.toContain('id="MCP0001"');
    expect(html).toContain('aria-label="Copy a link to MCP0005"');
  });

  it("explains the standard-harness flag without adding it to the copied CI command", async () => {
    const result: McpCheck = { ...check, copilotStudioStandardBreaks: true };
    const html = await render({ url: URL, result });
    expect(html).toContain("Default check");
    expect(html).toContain(`title="${check.ci}"`);
    expect(html).toContain("Copilot Studio’s standard harness");
    expect(html).toContain("<code>--copilot-studio-standard</code>");
    expect(html).toContain("an is-mcp-ok version that supports it");
    expect(html).not.toContain(`title="${check.ci} --copilot-studio-standard"`);
    expect(html.match(/aria-label="Copy command"/g)).toHaveLength(1);
  });

  it("does not offer a live CI command for a report without one", async () => {
    const result: McpCheck = {
      toolCount: 0,
      clients: [],
      diagnostics: [],
      matrix: { server: {}, tools: [] },
      copilotStudioStandardBreaks: true,
      budget: check.budget,
      advice: [],
      answers: [],
    };
    const html = await render({ result });
    expect(html).not.toContain("Run in CI");
  });

  it("links each tool row to its diagnostic", async () => {
    const tools = ["a", "b", "c", "d", "get-blog-post"];
    const many: McpCheck = {
      ...check,
      diagnostics: tools.map((tool) => ({
        code: "MCP0001",
        severity: "warn" as const,
        tool,
        clients: ["claude-directory"],
        fix: `Add a title to \`${tool}\`.`,
        findings: [
          {
            client: "claude-directory",
            severity: "warn" as const,
            effect: "review" as const,
            message: "Needs one.",
          },
        ],
      })),
    };
    const html = await render({ url: URL, result: many });
    expect(html).toContain('<li id="MCP0001-get-blog-post">');
    expect(html).toContain('href="#MCP0001-get-blog-post"');
    // The common instruction is visible once; exact fixes are available in the collapsed disclosures.
    expect(html.match(/<p class="mc-fix">Add a title to <code>…<\/code>\.<\/p>/g)).toHaveLength(1);
    expect(html).toContain(
      'class="mc-exact" style="display:none;">Add a title to <code>get-blog-post</code>.',
    );
  });

  it("shows each fix once above the tools that take it", async () => {
    const result = (fixes: string[]): McpCheck => ({
      ...check,
      toolCount: fixes.length,
      diagnostics: fixes.map((fix, i) => ({
        code: "MCP0007",
        severity: "warn" as const,
        tool: `t${i}`,
        clients: ["codex"],
        fix,
        findings: [
          {
            client: "codex",
            severity: "warn" as const,
            effect: "rewritten" as const,
            message: "Renames it.",
          },
        ],
      })),
    });
    // The sentence every fix starts with covers every tool; the one that adds a sentence names its tool under it.
    const head = await render({
      url: URL,
      result: result([
        "Rename it.",
        "Rename it.",
        "Rename it. Then list the values.",
        "Rename it.",
      ]),
    });
    expect(head.match(/<p class="mc-fix">Rename it\./g)).toHaveLength(1);
    expect(head).toContain("All 4 tools");
    expect(head).toContain('<p class="mc-fix">Then list the values.</p>');
    expect(head).toContain('id="MCP0007-t2"');
    expect(head).not.toContain('id="MCP0007-t0"');
    // Fixes with nothing in common show once each, above their own tools.
    const apart = await render({
      url: URL,
      result: result(["Split it.", "Split it.", "Rename it."]),
    });
    expect(apart.match(/<p class="mc-fix"/g)).toHaveLength(2);
    expect(apart).toContain('id="MCP0007-t0"');
  });

  it("gives a server that wants a token the command to run locally", async () => {
    const command = `npx is-mcp-ok@latest ${URL} --header "Authorization: Bearer $TOKEN"`;
    const error = { code: "auth-required", command, status: 403 };
    const html = await render({ url: URL, error });
    expect(html).toContain("This server needs a token");
    expect(html).toContain("mcp.example.com answered HTTP 403");
    expect(html).toContain("--header &quot;Authorization: Bearer $TOKEN&quot;");
    expect(html).toContain("Copy prompt for your agent");
    expect(html).not.toContain("Sign in to");
    // Without the status the line stays generic; without OAuth the sign-in prop changes nothing.
    const plain = await render({
      url: URL,
      error: { code: "auth-required", command },
      signIn: "ready",
    });
    expect(plain).toContain("mcp.example.com won&#39;t answer without a token.");
    expect(plain).not.toContain("HTTP");
    expect(plain).not.toContain("Sign in to");
  });

  it("checks the sign-in options before offering a button", async () => {
    const error = { code: "auth-required", command: `npx is-mcp-ok@latest ${URL}`, oauth: true };
    const html = await render({ url: URL, error, signIn: "checking" });
    expect(html).toContain("Sign in to check this server");
    expect(html).toContain("Checking sign-in options…");
    // The button is there, unseen and disabled, only to hold its space.
    expect(html).toContain('class="mc-state mc-signin" data-checking="true"');
    expect(html).toMatch(/data-variant="solid"[^>]* disabled/);
    expect(html).not.toContain("Copy prompt for your agent");
  });

  it("offers a sign-in to the host, with the command folded under it", async () => {
    const command = `npx is-mcp-ok@latest ${URL} --login`;
    const error = { code: "auth-required", command, status: 401, oauth: true };
    const html = await render({ url: URL, error, signIn: "ready" });
    expect(html).toContain("Sign in to check this server");
    expect(html).toContain("This tab will read the tools list using your account.");
    expect(html).toContain("ismcpok.dev never sees the token or the report.");
    expect(html).toContain("Sign in to mcp.example.com");
    expect(html).toMatch(
      /<details class="mc-fold"><summary>Or run it on your machine<\/summary>.*npx is-mcp-ok@latest https:\/\/mcp\.example\.com\/mcp --login.*<\/details>/s,
    );
    // While the sign-in runs, the button is disabled and says so.
    const busy = await render({ url: URL, error, signIn: "signing-in" });
    expect(busy).toContain('aria-busy="true"');
    expect(busy).toContain("Signing in…");
  });

  it("tells a visitor whose browser can't sign in to run the check with --login", async () => {
    const command = `npx is-mcp-ok@latest ${URL} --login`;
    const error = { code: "auth-required", command, status: 401, oauth: true };
    const html = await render({ url: URL, error, signIn: "blocked" });
    expect(html).toContain("Sign in from your terminal");
    expect(html).toContain("Run this in your terminal");
    expect(html).toContain(`<span class="pr" aria-hidden="true">$</span>${command}`);
    expect(html).toContain("Copy prompt for your agent");
    expect(html).not.toContain("TOKEN");
    expect(html).not.toContain("Sign in to");
  });

  it("renders a report read with the visitor's own sign-in", async () => {
    const html = await render({ url: URL, result: { ...check, signedIn: "browser" } });
    expect(html).toContain("Read in this tab with your sign-in. Nothing was sent to ismcpok.dev.");
    expect(await render({ url: URL, result: check })).not.toContain("your sign-in");
  });

  it("explains the hosted report without offering sample calls", async () => {
    const html = await render({ url: URL, result: { ...check, signedIn: "hosted" } });
    expect(html).toContain("discarded the token");
    expect(html).not.toContain("Read in this tab");
    expect(html).not.toContain("Sample calls");
  });

  it("renders a failure as a plain line", async () => {
    const html = await render({
      url: "https://example.com",
      error: { code: "not-mcp", message: "initialize answered HTTP 405." },
    });
    expect(html).toContain("That URL isn&#39;t an MCP server");
    expect(html).toContain("The server said: initialize answered HTTP 405.");
  });

  it("links the header home, to the docs and to the repository, and offers the theme", async () => {
    const html = await render();
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/docs"');
    expect(html).toContain('aria-label="Use dark theme"');
    expect(html).toContain('href="https://github.com/words-with-agents/is-mcp-ok"');
    expect(html).not.toContain("loadsheet");
  });
});

// The next two mount the whole report and its live catalog. That takes about 0.3 s, and twenty times that when
// the machine is busy, so their waits get most of a longer test limit.
const busy = { timeout: 25_000 };
const busyTest = 30_000;

it(
  "returns to the selected report view after browsing the live catalog",
  async () => {
    vi.doMock("../../app/lib/inspector", () => ({
      openCatalog: () => ({
        client: {
          connections: [{ id: "public", label: "Example", status: "connected" }],
          list: async () => [],
        },
        initialize: vi.fn(),
        dispose: vi.fn(),
      }),
    }));
    const root = document.createElement("div");
    const result = mcpReport(deepWiki);
    const app = createApp(() => h(Mcp, { url: URL, result }));
    const button = (label: string) =>
      [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));
    try {
      app.mount(root);
      button("Tools")!.click();
      await nextTick();
      expect(root.querySelector("nav [aria-current]")?.textContent).toContain("Tools");
      button("Open live catalog")!.click();
      await vi.waitFor(() => expect(button("Back to report")).toBeTruthy(), busy);
      button("Back to report")!.click();
      await nextTick();
      expect(root.querySelector("nav [aria-current]")?.textContent).toContain("Tools");
    } finally {
      app.unmount();
      vi.doUnmock("../../app/lib/inspector");
    }
  },
  busyTest,
);

it(
  "shows a live tool answer in the viewer and renders a live prompt as Markdown",
  async () => {
    vi.doMock("../../app/lib/inspector", () => ({
      openCatalog: () => ({
        client: {
          connections: [
            {
              id: "public",
              label: "Example",
              status: "connected",
              server: { name: "Demo", capabilities: { tools: true, prompts: true } },
            },
          ],
          list: async ({ kind }: { kind: string }) => [{ name: kind }],
          call: async () => ({ result: { content: [{ type: "text", text: "# Tool" }] } }),
          prompt: async () => ({
            result: { messages: [{ content: { type: "text", text: "# Prompt" } }] },
          }),
        },
        initialize: vi.fn(),
        dispose: vi.fn(),
      }),
    }));
    Object.defineProperty(document, "fonts", { value: new EventTarget(), configurable: true });
    const root = document.createElement("div");
    const app = createApp(() => h(Mcp, { url: URL, result: mcpReport(deepWiki) }));
    const button = (label: string) =>
      [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label));
    const run = async () => {
      await vi.waitFor(() => expect(root.querySelector(".mc-run")).toBeTruthy(), busy);
      root.querySelector<HTMLButtonElement>(".mc-run")!.click();
    };
    const panel = () => root.querySelector(".mc-result [role=tabpanel]");
    try {
      app.mount(root);
      button("Open live catalog")!.click();
      await run();
      await vi.waitFor(
        () => expect(panel()?.querySelector("pre")?.textContent).toBe("# Tool"),
        busy,
      );
      button("Prompts")!.click();
      await nextTick();
      await run();
      await vi.waitFor(
        () => expect(panel()?.querySelector("h1")?.textContent).toContain("Prompt"),
        busy,
      );
      expect(panel()?.querySelector("pre")).toBeNull();
    } finally {
      app.unmount();
      vi.doUnmock("../../app/lib/inspector");
    }
  },
  busyTest,
);

describe("a live catalog the visitor left for the report", () => {
  async function openLive() {
    const sessions: {
      connection: { status: string };
      failed: boolean;
      list: ReturnType<typeof vi.fn>;
      call: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }[] = [];
    vi.doMock("../../app/lib/inspector", () => ({
      openCatalog: () => {
        const connection = reactive({
          id: "public",
          label: "Example",
          url: URL,
          status: "connected",
          server: { name: "Demo", capabilities: { tools: true } },
        });
        const session = {
          connection,
          failed: false,
          list: vi.fn(async () => [{ name: "first" }, { name: "second" }]),
          call: vi.fn((_input: unknown, _signal: AbortSignal) => new Promise(() => {})),
          dispose: vi.fn(),
        };
        sessions.push(session);
        const client = { connections: [connection], list: session.list, call: session.call };
        return Object.assign(session, { client, initialize: vi.fn() });
      },
    }));
    const root = document.createElement("div");
    const props = shallowReactive<{ url?: string; result?: McpCheck }>({
      url: URL,
      result: mcpReport(deepWiki),
    });
    const app = createApp(() => h(Mcp, props));
    let mounted = true;
    function unmount() {
      if (mounted) app.unmount();
      mounted = false;
    }
    onTestFinished(() => {
      unmount();
      vi.useRealTimers();
      vi.doUnmock("../../app/lib/inspector");
    });
    app.mount(root);
    async function click(label: string) {
      [...root.querySelectorAll("button")]
        .find((b) => b.textContent.trim().startsWith(label))!
        .click();
      await nextTick();
    }
    const title = () => root.querySelector(".mc-public .mc-title h2")?.textContent;
    const opened = (count: number) =>
      vi.waitFor(() => {
        expect(sessions).toHaveLength(count);
        expect(title()).toBeTruthy();
      }, 4000);
    await click("Open live catalog");
    await opened(1);
    return { root, props, sessions, click, title, opened, unmount };
  }

  it("shows it again as it was, without a request or a change to the URL", async () => {
    const { root, sessions, click, title } = await openLive();
    await click("second");
    const { href } = location;
    await click("Back to report");
    expect(root.querySelector(".mc-public")).toBeNull();
    await click("Open live catalog");
    expect(title()).toBe("second");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.list).toHaveBeenCalledTimes(1);
    expect(sessions[0]!.dispose).not.toHaveBeenCalled();
    expect(location.href).toBe(href);
  });

  it.each<[string, (live: Awaited<ReturnType<typeof openLive>>) => void]>([
    ["another report", ({ props }) => (props.result = mcpReport(deepWiki))],
    ["another URL", ({ props }) => (props.url = `${URL}/other`)],
    ["New check", ({ props }) => Object.assign(props, { url: undefined, result: undefined })],
    ["the page's own end", ({ unmount }) => unmount()],
    ["a closing tab", () => window.dispatchEvent(new Event("pagehide"))],
    ["five minutes", () => vi.advanceTimersByTime(5 * 60_000)],
  ])("ends its session on %s", async (_, leave) => {
    const live = await openLive();
    vi.useFakeTimers();
    await live.click("Back to report");
    expect(live.sessions[0]!.dispose).not.toHaveBeenCalled();
    leave(live);
    await nextTick();
    expect(live.sessions[0]!.dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps it past five minutes once it is on screen again", async () => {
    const { sessions, click } = await openLive();
    vi.useFakeTimers();
    await click("Back to report");
    await click("Open live catalog");
    vi.advanceTimersByTime(5 * 60_000);
    expect(sessions[0]!.dispose).not.toHaveBeenCalled();
  });

  it("starts a new session when a request had failed", async () => {
    const { sessions, click, opened } = await openLive();
    sessions[0]!.failed = true;
    await click("Back to report");
    await click("Open live catalog");
    await opened(2);
    expect(sessions[0]!.dispose).toHaveBeenCalledTimes(1);
  });

  it("cancels a running tool and does not run it again", async () => {
    const { root, sessions, click } = await openLive();
    await click("Run tool");
    const { call } = sessions[0]!;
    const signal = call.mock.calls[0]![1] as AbortSignal;
    await click("Back to report");
    expect(signal.aborted).toBe(true);
    await click("Open live catalog");
    expect(root.querySelector(".mc-results")).toBeNull();
    expect(root.querySelector<HTMLButtonElement>(".mc-run")!.disabled).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("the home form before hydration", () => {
  it("names the URL field so a native submit reaches /?url= instead of dropping the input", async () => {
    const html = await renderToString(createSSRApp(Mcp));
    expect(html).toMatch(
      /<input[^>]*id="mcp-url"[^>]*name="url"|<input[^>]*name="url"[^>]*id="mcp-url"/u,
    );
  });
});

it.each(["codex", "gemini-cli"])("shows the entire rejected list for %s", (client) => {
  const report = mcpReport({
    tools: [
      { name: "broken" },
      { name: "broken", inputSchema: { type: "object" } },
      { name: "good", inputSchema: { type: "object" } },
    ],
  });
  const grid = mcpClients(report, client);
  expect(grid.clear).toBe(0);
  expect(grid.tools.map((row) => row.tool)).toEqual([undefined, "broken", "good"]);
  const cause = grid.tools[0]!.cells[0]!.first;
  expect(cause?.rule).toBe(`${client}/invalid-tool`);
  for (const row of grid.tools) expect(row.cells[0]!.findings).toContainEqual(cause);
});
