import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import { connect, createServer as createTcpServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { answerCauseTools } from "./support/answers/causes.fixtures.ts";
import {
  checkMcpToolList,
  mcpDocsUrl,
  mcpReport,
  normalizeSession,
  readMcpSessionLink,
  type McpAdvice,
} from "../src/index.ts";
import { adviceRecords } from "../src/cli/output.ts";
import { MCP_SESSION_SENTINEL, mcpSessionFixtures } from "./support/session-fixtures.ts";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// Runs the built CLI, so `pnpm build` comes first.
const cli = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("fixtures/deepwiki.json", import.meta.url));
const deepwiki = JSON.parse(readFileSync(fixture, "utf8")) as {
  initialize: unknown;
  tools: unknown[];
};

// readerly picks the output for whoever reads it. These tests read it as a pipe outside CI, without
// color, whatever runs them; `reader` sets what a coding agent or GitHub Actions would have.
const PIPE = {
  AI_AGENT: "0",
  CI: "0",
  NO_COLOR: "1",
  FORCE_COLOR: undefined,
  IS_MCP_OK_FORMAT: undefined,
};
const AGENT = { AI_AGENT: "claude-code", CI: "0" };
const ACTIONS = {
  AI_AGENT: "0",
  CI: "true",
  GITHUB_ACTIONS: "true",
  NO_COLOR: "1",
  FORCE_COLOR: undefined,
};

// Async, so the test's own HTTP server can answer while the CLI runs.
const runAs = (reader: Record<string, string | undefined>, ...args: string[]) =>
  runIn(process.cwd(), reader, args);

function runIn(cwd: string, reader: Record<string, string | undefined>, args: string[] = []) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [cli, ...args],
      { cwd, encoding: "utf8", env: { ...process.env, ...reader } },
      (error, stdout, stderr) =>
        resolve({ status: error ? (error.code as number) : 0, stdout, stderr }),
    );
  });
}
const run = (...args: string[]) => runAs(PIPE, ...args);

const TOKEN = "s3cret-token-value";
const search = { name: "search", description: "Search docs", inputSchema: { type: "object" } };
let server: Server;
let base: string;
let scratch: string;
const seen: (string | undefined)[] = [];

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "is-mcp-ok-"));
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push(req.headers.authorization);
      if (req.url?.startsWith("/private") && req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401).end();
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(204).end();
        return;
      }
      const message = JSON.parse(body) as { id?: number; method: string };
      if (message.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      const result =
        message.method === "initialize"
          ? req.url === "/invalid-initialize"
            ? { instructions: 42 }
            : deepwiki.initialize
          : { tools: deepwiki.tools };
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(scratch, { recursive: true, force: true });
});

async function writeList(name: string, input: unknown): Promise<string> {
  const path = join(scratch, `${name}.json`);
  await writeFile(path, JSON.stringify(input));
  return path;
}

describe("is-mcp-ok", () => {
  it("gives a saved-list command when invoked in an empty folder", async () => {
    const cwd = await mkdtemp(join(scratch, "first-run-"));

    const result = await runIn(cwd, PIPE);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("npx is-mcp-ok tools-list.json");
  });

  it("checks a saved tools list on a bare invocation", async () => {
    const cwd = await mkdtemp(join(scratch, "first-run-"));
    await writeFile(join(cwd, "tools-list.json"), JSON.stringify({ tools: [search] }));

    const result = await runIn(cwd, PIPE);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("1 tool");
  });

  it("includes the discovered list in a truncated agent report's rerun", async () => {
    const cwd = await mkdtemp(join(scratch, "first-run-"));
    const tools = Array.from({ length: 250 }, (_, index) => ({
      name: `invalid name ${index}`,
      inputSchema: { type: "object" },
    }));
    await writeFile(join(cwd, "tools.json"), JSON.stringify({ tools }));

    const result = await runIn(cwd, AGENT);
    expect(result.stdout).toContain("rerun: is-mcp-ok tools.json --full");
  });

  it("checks tools.json first and names it in the error if it is not a tools list", async () => {
    const cwd = await mkdtemp(join(scratch, "first-run-"));
    const documented = join(cwd, "tools.json");
    await writeFile(join(cwd, "tools-list.json"), JSON.stringify({ tools: [search, search] }));
    await writeFile(documented, JSON.stringify({ tools: [search] }));

    const result = await runIn(cwd, PIPE);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("for tools.json: 1 tool");

    await writeFile(documented, "{}");
    const invalid = await runIn(cwd, PIPE);
    expect(invalid.status).toBe(2);
    expect(invalid.stderr).toContain("tools.json is not a tools/list or session");
    expect(invalid.stderr).toContain("npx is-mcp-ok tools.json");
    expect(invalid.stderr).not.toContain("    at ");
  });

  it("suggests local commands without printing headers or private paths", async () => {
    const cwd = await mkdtemp(join(scratch, "first-run-"));
    await writeFile(
      join(cwd, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          local: { url: `${base}/mcp` },
          authenticated: { url: `${base}/private`, headers: { Authorization: TOKEN } },
          privatePath: { url: `${base}/mcp/${TOKEN}` },
          remote: { url: `https://example.invalid/${TOKEN}` },
        },
      }),
    );

    const result = await runIn(cwd, PIPE);
    expect(result.status).toBe(2);
    expect(result.stdout + result.stderr).toContain(`\`npx is-mcp-ok ${base}/mcp\``);
    expect(result.stdout + result.stderr).not.toContain(TOKEN);
    expect(result.stdout + result.stderr).not.toContain(`${base}/private`);
  });
  it("--json on a tools/list file gives checkMcpToolList's diagnostics with the matrix", async () => {
    const result = await run(fixture, "--json");
    expect(result.stderr).toBe("");
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ source: "json", toolCount: deepwiki.tools.length });
    expect(report.diagnostics).toEqual(checkMcpToolList(deepwiki as never));
    expect(report.matrix.tools).toHaveLength(deepwiki.tools.length);
    // Warnings alone don't fail a run.
    expect(result.status).toBe(0);
  });

  it("prints the verdict, then each warning with why and fix, and its docs link with --full", async () => {
    const result = await run(fixture);
    expect(result.stderr).toBe("");
    expect(result.stdout).toMatch(
      /\n⚠ 6 warnings, 1 info for MCP server DeepWiki [\d.]+ at [^\n]+deepwiki\.json: 3 tools, 9 clients checked\n\n/u,
    );
    expect(result.stdout).toMatch(
      /\nwarn  MCP0001  \S+deepwiki\.json  ask_wiki_question: no annotations\.title[^\n]*\n├▶ why: [^\n]+\n╰▶ fix: /u,
    );
    expect(result.stdout).not.toContain(mcpDocsUrl("MCP0001"));
    expect(result.stdout).toMatch(
      new RegExp(
        `\\nnext: is-mcp-ok ${fixture.replaceAll(".", "\\.")} --full   \\(adds each code's link`,
        "u",
      ),
    );
    const full = await run(fixture, "--full");
    expect(full.stdout).toContain(`╰▶ see: ${mcpDocsUrl("MCP0001")}`);
    expect(full.stdout).not.toContain("next:");
  });

  it("gives a coding agent the verdict on line 1 and one line per finding", async () => {
    const result = await runAs(AGENT, fixture);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const lines = result.stdout.split("\n");
    expect(lines[0]).toMatch(/^is-mcp-ok: ok\. 6 warnings, 1 info for MCP server DeepWiki /u);
    expect(lines[1]).toMatch(
      /^warn MCP0001 \S+deepwiki\.json ask_wiki_question: no annotations\.title.*\. fix: Add /u,
    );
    expect(result.stdout).not.toContain("├▶");
    const failed = await runAs(AGENT, fixture, "--max-warnings", "0");
    expect(failed.status).toBe(1);
    expect(failed.stdout).toMatch(
      /^is-mcp-ok: failed\. 6 warnings, 1 info .*, more warnings than --max-warnings 0\.\n/u,
    );
  });

  it("groups one advice over 100,000 tools without comparing every pair of names", () => {
    const advice = { rule: "rule", message: "Shorten it.", fix: "Shorten it." } as McpAdvice;
    const names = Array.from({ length: 100_000 }, (_, index) => `tool_${index}`);
    const items = [...names, ...names].map((tool) => ({ advice: { ...advice, tool } }));
    const start = performance.now();
    const records = adviceRecords(items);
    // Comparing every pair takes over 10 s.
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(records).toEqual([
      {
        severity: "info",
        code: "rule",
        message: `${names.join(", ")}: Shorten it.`,
        fix: "Shorten it.",
      },
    ]);
  }, 120_000);

  it("cuts an agent's report to --max-chars, with a rerun that holds no token", async () => {
    const target = `${base}/private/mcp?key=abc`;
    const result = await runAs(
      AGENT,
      target,
      "--header",
      `Authorization: Bearer ${TOKEN}`,
      "--max-chars",
      "400",
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      "rerun: is-mcp-ok '<url>' --header 'Authorization: <value>' --full, or",
    );
    expect(result.stdout + result.stderr).not.toContain(TOKEN);
    expect(result.stdout).not.toContain("key=abc");
  });

  it("annotates a file's findings on GitHub Actions", async () => {
    const result = await runAs(ACTIONS, fixture);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain(
      `::warning title=MCP0001,file=${fixture}::ask_wiki_question: no annotations.title`,
    );
    expect(result.stdout).toContain(`warn  MCP0001  ${fixture}  ask_wiki_question`);
  });

  it("streams jsonl records and ends with the report", async () => {
    const result = await run(fixture, "--format", "jsonl");
    const records = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(records[0]).toMatchObject({ type: "version", schema: "is-mcp-ok.run/v1" });
    expect(records.filter((record) => record.type === "diagnostic")).toHaveLength(7);
    expect(records.at(-1)).toMatchObject({ type: "result", status: "ok", data: { toolCount: 3 } });
  });

  it("--quiet leaves the info findings and the budget out of text", async () => {
    const result = await run(fixture, "--quiet");
    expect(result.stdout).toContain("warn  MCP0001");
    expect(result.stdout).not.toContain("info  list/");
    expect(result.stdout).not.toContain("budget:");
  });

  it("--max-warnings fails the run when there are more warnings", async () => {
    expect((await run(fixture, "--max-warnings", "0")).status).toBe(1);
    expect((await run(fixture, "--max-warnings", "100")).status).toBe(0);
  });

  it("--client checks only the clients it names", async () => {
    const report = JSON.parse((await run(fixture, "--json", "--client", "codex")).stdout);
    expect(report.clients).toEqual([{ id: "codex", label: "Codex" }]);
  });

  it("fails CI on standard-harness breaks only when targeting that harness", async () => {
    const file = await writeList("copilot-studio", [
      {
        ...search,
        inputSchema: {
          type: "object",
          properties: { count: { type: "integer", exclusiveMinimum: 0 } },
        },
      },
    ]);
    const args = [file, "--client", "copilot-studio"];
    const unscoped = await run(...args);
    expect(unscoped.status).toBe(0);
    expect(unscoped.stdout).toContain("Copilot Studio's standard harness can break");
    const standard = await run(...args, "--copilot-studio-standard", "--json");
    expect(standard.status).toBe(1);
    expect(JSON.parse(standard.stdout)).toMatchObject({
      copilotStudioHarness: "standard",
      diagnostics: [{ code: "MCP0005", severity: "error" }],
    });
    expect((await run(file, "--client", "codex", "--copilot-studio-standard")).status).toBe(2);
  });

  it("reports ChatGPT confirmation as info without failing the warning gate", async () => {
    const file = await writeList("chatgpt", [search]);
    const args = [file, "--client", "chatgpt", "--max-warnings", "0"];
    const json = await run(...args, "--json");
    expect(json.status).toBe(0);
    expect(JSON.parse(json.stdout).diagnostics).toMatchObject([
      { code: "MCP0002", severity: "info", tool: "search", clients: ["chatgpt"] },
    ]);
    const text = await run(...args);
    expect(text.stdout).toMatch(/\ninfo  MCP0002  \S+  search: ChatGPT asks for confirmation/u);
  });

  it("does not fail on warning-level compatibility problems unless a limit is set", async () => {
    const file = await writeList("vscode", [
      { ...search, inputSchema: { type: "object", properties: { query: { type: "array" } } } },
    ]);
    const args = [file, "--client", "vscode"];
    const result = await run(...args);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/\nwarn  MCP0005  \S+  search: /u);
    expect((await run(...args, "--max-warnings", "0")).status).toBe(1);
  });

  it("reads a running server and names only its origin", async () => {
    const result = await run(`${base}/mcp?key=abc`, "--json");
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ source: "url", endpoint: base, server: { name: "DeepWiki" } });
    expect(result.stdout).not.toContain("key=abc");
  });

  it("sends --header and never prints its value", async () => {
    seen.length = 0;
    const result = await run(`${base}/private/mcp`, "--header", `Authorization: Bearer ${TOKEN}`);
    expect(result.status).toBe(0);
    expect(seen).toContain(`Bearer ${TOKEN}`);
    expect(result.stdout + result.stderr).not.toContain(TOKEN);
  });

  it("stops on a bad reader flag before any request, and never prints a URL it holds", async () => {
    seen.length = 0;
    const chars = await run(`${base}/mcp`, "--json", "--max-chars", "nope");
    expect(chars.status).toBe(2);
    expect(JSON.parse(chars.stdout)).toMatchObject({ status: "failed" });
    for (const flag of [
      "--format=https://example.com/p?token=fake",
      "--format= https://example.com/p?token=fake",
    ]) {
      const format = await run(`${base}/mcp`, "--json", flag);
      expect(format.status).toBe(2);
      expect(format.stdout + format.stderr).not.toMatch(/example\.com|token=fake/u);
    }
    expect(seen).toEqual([]);
  });

  it("keeps a reader flag that follows a --header with no value", async () => {
    const result = await run(`${base}/mcp`, "--header", "--json");
    expect(result.status).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ status: "failed" });
  });

  it.each([TOKEN, `${TOKEN} invalid: value`])(
    "does not print a rejected header",
    async (header) => {
      const result = await run(`${base}/mcp`, "--header", header);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain('--header takes "Name: value"');
      expect(result.stderr).not.toContain(TOKEN);
    },
  );

  it("rejects malformed initialize metadata in a saved list with exit 2", async () => {
    const file = await writeList("invalid-initialize", {
      initialize: { instructions: 42 },
      tools: [search],
    });
    const result = await run(file, "--json");
    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({ status: "failed", error: {} });
    expect(result.stdout).toContain("`initialize.instructions` must be a string");
    expect(result.stdout).not.toMatch(/\n\s+at /u);
  });

  it("rejects malformed initialize metadata from a live server with exit 3", async () => {
    const result = await run(`${base}/invalid-initialize`, "--json");
    expect(result.status).toBe(3);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({
      schema: "is-mcp-ok.run/v1",
      status: "failed",
      error: {
        message: `Cannot read the MCP server at ${base}: \`initialize.instructions\` must be a string.`,
      },
    });
  });

  it("exits 3 with the --login and --header hint when the server wants a token", async () => {
    const result = await run(`${base}/private/mcp`);
    expect(result.status).toBe(3);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`Cannot read the MCP server at ${base}`);
    expect(result.stderr).toContain("sign in with --login, or pass one with");
    expect(result.stderr).toContain('--header "Authorization: Bearer $TOKEN"');
  });

  it.each([
    [["missing.json"], "no such file"],
    [[fixture, "--client", "nope"], "Unknown client nope"],
    [[fixture, "--max-warnings", "x"], "--max-warnings"],
    [[fixture, "--header", "A: b"], "--header is sent to a server"],
    [["https://example.com/mcp", "--header", "no colon"], "--header takes"],
    [[fixture, "--login"], "--login signs in to a server"],
    [["https://example.com/mcp", "--login", "--header", "authorization: Bearer x"], "--login gets"],
  ])("%j is a usage error, exit 2", async (args: string[], message: string) => {
    const result = await run(...args);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(message);
    expect(result.stderr).toContain("fix: Run is-mcp-ok --help for every option.");
  });
});

describe("is-mcp-ok budget limits", () => {
  // DeepWiki: 553 tokens of tools and 1,621 of instructions, 2,174 in all.
  const smaller = () =>
    writeList("baseline-smaller", {
      initialize: deepwiki.initialize,
      tools: deepwiki.tools.slice(1),
    });

  it("--save writes the initialize and tools it read, which read back the same", async () => {
    const saved = join(scratch, "mcp-tools.json");
    const result = await run(`${base}/mcp?key=abc`, "--save", saved, "--json");
    expect(result.status).toBe(0);
    const text = readFileSync(saved, "utf8");
    expect(JSON.parse(text)).toEqual({ initialize: deepwiki.initialize, tools: deepwiki.tools });
    expect(text).toMatch(/^\{\n {2}"initialize"/u);
    expect(text).not.toMatch(/key=abc|127\.0\.0\.1/u);
    const again = JSON.parse((await run(saved, "--json")).stdout);
    expect(again.budget).toEqual(JSON.parse(result.stdout).budget);
  });

  it("--save never writes the calls or a header", async () => {
    const saved = join(scratch, "private-tools.json");
    const result = await run(
      `${base}/private/mcp`,
      "--header",
      `Authorization: Bearer ${TOKEN}`,
      "--save",
      saved,
    );
    expect(result.status).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(saved, "utf8")))).toEqual(["initialize", "tools"]);
    expect(readFileSync(saved, "utf8")).not.toContain(TOKEN);
  });

  it("--baseline prints what each tool added and --json carries budgetDiff", async () => {
    const baseline = await smaller();
    const result = await run(fixture, "--baseline", baseline);
    expect(result.status).toBe(0);
    const first = (deepwiki.tools[0] as { name: string }).name;
    expect(result.stdout).toMatch(
      new RegExp(
        `\\nbudget vs \\S+baseline-smaller\\.json: \\d+ → 2174, \\+\\d+ Claude tokens \\(\\+[\\d.]+%\\)\\n`,
        "u",
      ),
    );
    expect(result.stdout).toMatch(
      new RegExp(`\\n {2}${first} \\(new\\) +– +\\d+ +\\+\\d+\\n {2}2 tools unchanged\\n`, "u"),
    );
    const report = JSON.parse((await run(fixture, "--baseline", baseline, "--json")).stdout);
    expect(report.budgetDiff).toMatchObject({
      after: 2174,
      instructions: { delta: 0 },
      tools: [{ tool: first, before: null }],
      unchanged: 2,
    });
    expect(report.budgetDiff.delta).toBe(2174 - report.budgetDiff.before);
  });

  it("--max-increase fails a run whose budget grew past it, in tokens or percent", async () => {
    const baseline = await smaller();
    const { budgetDiff } = JSON.parse(
      (await run(fixture, "--baseline", baseline, "--json")).stdout,
    );
    const percent = (budgetDiff.share * 100).toFixed(1);
    const failed = await run(fixture, "--baseline", baseline, "--max-increase", "5%");
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain(
      `, budget +${budgetDiff.delta} Claude tokens (+${percent}%), over --max-increase 5%\n`,
    );
    const args = [fixture, "--baseline", baseline, "--max-increase"];
    expect((await run(...args, `${budgetDiff.delta - 1}`)).status).toBe(1);
    expect((await run(...args, `${budgetDiff.delta}`)).status).toBe(0);
    expect((await run(...args, "50%")).status).toBe(0);
    expect((await run(fixture, "--baseline", fixture, "--max-increase", "0")).status).toBe(0);
  });

  it("--max-increase passes at the exact percentage limit", async () => {
    const baseline = await writeList("100-tokens", [{ ...search, description: "x".repeat(174) }]);
    const current = await writeList("107-tokens", [{ ...search, description: "x".repeat(191) }]);
    const args = [current, "--baseline", baseline, "--max-increase"];
    const equal = await run(...args, "7%");
    expect(equal.status).toBe(0);
    expect(equal.stdout).toContain("100 → 107, +7 Claude tokens (+7.0%)");
    expect((await run(...args, "6.999999999999999999%")).status).toBe(1);
  });

  it("explains when rounded tool rows don't add up to the total change", async () => {
    const tools = (description: string) =>
      Array.from({ length: 5 }, (_, index) => ({ ...search, name: `tool_${index}`, description }));
    const baseline = await writeList("before-rounding", tools("x"));
    const current = await writeList("after-rounding", tools("xx"));
    const result = await run(current, "--baseline", baseline);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("140 → 142, +2 Claude tokens");
    expect(result.stdout).toContain("5 tools unchanged");
    expect(result.stdout).toContain("Tool rows round separately");
  });

  it("--max-tokens fails a run over it, counting the instructions", async () => {
    const failed = await run(fixture, "--max-tokens", "2173", "--quiet");
    expect(failed.status).toBe(1);
    expect(failed.stdout).toMatch(/, budget 2174 Claude tokens, over --max-tokens 2173\n/u);
    expect((await run(fixture, "--max-tokens", "2174")).status).toBe(0);
  });

  it("a baseline it can't read stops the run before any request", async () => {
    seen.length = 0;
    const result = await run(`${base}/mcp`, "--baseline", join(scratch, "nope.json"));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Cannot read --baseline");
    expect(seen).toEqual([]);
  });

  it.each([
    [[fixture, "--save", "out.json"], "--save writes what it reads from a server"],
    [[fixture, "--max-increase", "5%"], "add --baseline"],
    [[fixture, "--baseline", fixture, "--max-increase", "5 %"], "--max-increase takes"],
    [[fixture, "--max-tokens", "1e3"], "--max-tokens takes a whole number"],
  ])("%j is a usage error, exit 2", async (args: string[], message: string) => {
    const result = await run(...args);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
  });
});

describe("is-mcp-ok --summary", () => {
  it("appends the result as Markdown, once a run, and says no more than the text output", async () => {
    const file = join(scratch, "step-summary.md");
    await writeFile(file, "earlier step");
    const baseline = await writeList("summary-baseline", {
      initialize: deepwiki.initialize,
      tools: deepwiki.tools.slice(1),
    });
    const args = [fixture, "--baseline", baseline, "--summary", file];
    const result = await run(...args);
    expect(result.status).toBe(0);
    const once = readFileSync(file, "utf8");
    expect(once).toMatch(/^earlier step\n\n### ✅ is-mcp-ok passed\n\n/u);
    expect(once).toContain(
      "**Budget:** 2174 Claude tokens before any call: 553 for the tools list",
    );
    expect(once).toMatch(/\*\*Budget vs `\S+summary-baseline\.json`:\*\* \d+ → 2174, \+\d+/u);
    expect(once).toContain("| --- | --: | --: | --: |");
    expect(once).toContain("2 tools unchanged.");
    await run(...args, "--max-increase", "1");
    const twice = readFileSync(file, "utf8");
    expect(twice.startsWith(once)).toBe(true);
    expect(twice.match(/^### /gmu)).toHaveLength(2);
    expect(twice.slice(once.length)).toMatch(/^\n+### ❌ is-mcp-ok failed\n/u);
  });

  it("never holds a header or the server's path", async () => {
    const file = join(scratch, "private-summary.md");
    const result = await run(
      `${base}/private/mcp?key=abc`,
      "--header",
      `Authorization: Bearer ${TOKEN}`,
      "--summary",
      file,
    );
    expect(result.status).toBe(0);
    const text = readFileSync(file, "utf8");
    expect(text).toContain("### ✅ is-mcp-ok passed");
    expect(text).not.toMatch(new RegExp(`${TOKEN}|key=abc|/private`, "u"));
  });

  it("a summary it can't write is a usage error, exit 2", async () => {
    const result = await run(fixture, "--summary", join(scratch, "no-dir", "summary.md"));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Cannot write");
  });

  it("appends only a generic failed verdict for an unreadable input file, exit 2", async () => {
    const file = join(scratch, "unreadable-input.md");
    const result = await run(join(scratch, "missing-private.json"), "--summary", file);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Cannot read");
    expect(readFileSync(file, "utf8").trim()).toBe(
      "### ❌ is-mcp-ok failed\n\nNo report was generated. See the CLI output for details.",
    );
  });

  it("preserves exit 3 when the server can't be read, even if the summary can't be written", async () => {
    const file = join(scratch, "unreadable-server.md");
    const args = [`${base}/private/mcp?key=abc`, "--header", `Authorization: Bearer bad-${TOKEN}`];
    const result = await run(...args, "--summary", file);
    expect(result.status).toBe(3);
    expect(result.stderr).toContain("Cannot read the MCP server");
    expect(readFileSync(file, "utf8").trim()).toBe(
      "### ❌ is-mcp-ok failed\n\nNo report was generated. See the CLI output for details.",
    );
    const unwritable = await run(...args, "--summary", join(scratch, "no-dir", "summary.md"));
    expect(unwritable.status).toBe(3);
    expect(unwritable.stderr).toBe(result.stderr);
  });
});

const S = MCP_SESSION_SENTINEL;

/** Runs `is-mcp-ok <args>` with `input` on stdin. */
const runWithStdin = (args: string[], input: string) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { env: { ...process.env, ...PIPE } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input);
  });

describe("is-mcp-ok with recorded calls", () => {
  const session = mcpSessionFixtures.orders;
  const { calls: _calls, ...listOnly } = session;
  const errors = checkMcpToolList(session as never).filter((d) => d.severity === "error").length;

  it("checks each recorded answer in a session file, and a client warning on one fails the run", async () => {
    const file = await writeList("session", session);
    const result = await run(file);
    expect(result.stderr).toBe("");
    // search_orders' answer has its paging keys only in structuredContent, which Codex drops.
    expect(result.status).toBe(1);
    expect((await run(await writeList("session-list", listOnly))).status).toBe(errors ? 1 : 0);
    expect((await run(file, "--max-warnings", "100")).status).toBe(1);
    const out = result.stdout;
    expect(out).toMatch(/\n✖ 5 warnings, 7 infos for MCP server orders-fixture 1 at /u);
    expect(out).toMatch(
      /^budget: 205 Claude tokens for the tools list at 2\.4 characters a token, plus 22 for the instructions\n/u,
    );
    expect(out).toMatch(
      /\n  tool +description +input +output +total\n  search_orders +30 +62 +47 +130\n  get_order +8 +30 +0 +75\n/u,
    );
    expect(out).toContain("output schemas: 47 tokens, outside the total");
    expect(out).toContain("  get_order: The description never says when");
    expect(out).toMatch(/\nanswers: 4 calls, \d+ Claude tokens, \d+ removable \(\d+%\)\n/u);
    expect(out).toMatch(
      /  search_orders \(call 1\): 281 tokens, 92 removable \(33%\)\n    causes: indent 61 \(22%\); null 16 \(6%\) in note; constant-column 15 \(5%\) in status\n/u,
    );
    expect(out).toContain(
      "\ninfo  answer/text-structured-mismatch  search_orders (call 1): The text leaves out paging keys",
    );
    expect(out).toMatch(
      /\nwarn  codex\/structured-content-replaces-text  search_orders \(call 1\) at \/structuredContent: When Codex [^\n]+\n╰▶ fix: /u,
    );
    expect(out).toContain("  get_order (call 2), an error: 37 tokens");
    expect(out).toContain("\ninfo  answer/raw-http-error  get_order (call 2): ");
    expect(out).not.toContain(S);
    expect(out).not.toContain("api.example.com");
  });

  it("--json carries the budget, the list advice and every answer", async () => {
    const result = await run(await writeList("session-json", session), "--json");
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout);
    const expected = mcpReport(normalizeSession(session));
    expect(Object.keys(report)).toEqual(["source", ...Object.keys(expected)]);
    expect(report).toMatchObject({ source: "json" });
    expect(report.budget).toEqual(expected.budget);
    expect(report.advice).toEqual(expected.advice);
    expect(report.answers).toEqual(expected.answers);
    expect(report.answers).toHaveLength(4);
    expect(Object.keys(report.answers[0])).toEqual([
      "tool",
      "call",
      "isError",
      "chars",
      "tokens",
      "causes",
      "removable",
      "advice",
      "clientFindings",
    ]);
    expect(report).not.toHaveProperty("refused");
    expect(result.stdout).not.toContain(S);
  });

  it("rejects a call result that is a JSON-RPC error without quoting the server's text", async () => {
    const file = await writeList("session-rpc-error", {
      ...listOnly,
      calls: [
        {
          name: "get_order",
          arguments: { id: S },
          result: { jsonrpc: "2.0", id: 1, error: { code: -32603, message: `${S} failed` } },
        },
      ],
    });
    const result = await run(file);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      "calls[0].result: Expected a JSON-RPC tools/call result, got an error response -32603.",
    );
    expect(result.stderr).not.toContain(S);
  });

  it("does not quote a session file that isn't JSON", async () => {
    const path = join(scratch, "broken-session.json");
    await writeFile(path, `{"tools": [], "calls": [${S}`);
    const result = await run(path);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("is not a tools/list or session: not valid JSON");
    expect(result.stderr).not.toContain(S);
  });

  it("suggests --web with only the session file", async () => {
    const file = await writeList("session-link", session);
    for (const flags of [["--client", "codex"], ["--copilot-studio-standard"]]) {
      const result = await run(file, ...flags);
      expect(result.stdout).toContain(`is-mcp-ok ${file} --web`);
    }
  });

  it("--web prints only a link to ismcpok.dev that carries the session in its fragment", async () => {
    const result = await run(await writeList("session-web", session), "--web");
    expect(result.status).toBe(0);
    const link = result.stdout.trim();
    expect(link).toMatch(/^https:\/\/ismcpok\.dev\/session#s=[\w-]+$/u);
    expect(result.stderr).toContain("The link holds the server's answers.");
    expect(await readMcpSessionLink(link)).toEqual({
      ok: true,
      session: normalizeSession(session),
    });
  });

  it("--web lists every problem in a broken session, quoting none of its values", async () => {
    const file = await writeList("session-web-broken", {
      tools: [{ description: S }, { name: 1 }],
      calls: [{ name: S, result: S }],
    });
    const result = await run(file, "--web");
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("tools[0] is not an MCP tool");
    expect(result.stderr).toContain("tools[1] is not an MCP tool");
    expect(result.stderr).toContain("calls[0].result:");
    expect(result.stderr).not.toContain(S);
  });

  it("--web refuses the flags of a report", async () => {
    const file = await writeList("session-web-save", session);
    for (const [args, flag] of [
      [["--save", "x"], "--save"],
      [["--client", "codex"], "--client"],
      [["--copilot-studio-standard"], "--copilot-studio-standard"],
    ] as const) {
      const result = await run(file, "--web", ...args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain(`--web prints a link, not a report; drop ${flag}`);
    }
  });
});

describe("is-mcp-ok --call", () => {
  const tools = [
    {
      name: "search_orders",
      description: "Use this to find orders by customer name.",
      annotations: { readOnlyHint: true },
      inputSchema: { type: "object", properties: { query: { type: "string" } } },
    },
    {
      name: "cancel_order",
      description: "Use this to cancel an order.",
      annotations: { readOnlyHint: false, destructiveHint: true },
      inputSchema: { type: "object", properties: { order: { type: "string" } } },
    },
    {
      name: "count_orders",
      description: "Use this to count orders.",
      inputSchema: { type: "object" },
    },
  ];
  const answer = {
    orders: [1, 2, 3].map((n) => ({ ref: `${S}-${n}`, status: "open", note: null })),
  };
  const called: { name: string; arguments: unknown }[] = [];
  let callServer: Server;
  let url: string;

  beforeAll(async () => {
    callServer = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        if (req.method !== "POST") return res.writeHead(204).end();
        const message = JSON.parse(body) as { id?: number; method: string; params?: any };
        if (message.id === undefined) return res.writeHead(202).end();
        if (message.method === "tools/call") called.push(message.params);
        const result =
          message.method === "initialize"
            ? { protocolVersion: "2025-06-18", serverInfo: { name: "orders", version: "1" } }
            : message.method === "tools/list"
              ? { tools }
              : { content: [{ type: "text", text: JSON.stringify(answer, null, 2) }] };
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
      });
    });
    await new Promise<void>((resolve) => callServer.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(callServer.address() as AddressInfo).port}/mcp`;
  });

  afterAll(() => new Promise<void>((resolve) => callServer.close(() => resolve())));

  const samples = [
    { name: "search_orders", arguments: { query: S } },
    { name: "cancel_order", arguments: { order: S } },
    { name: "count_orders" },
    { name: "not_a_tool", arguments: { anything: S } },
  ];

  it("calls only the read-only tools and names every other one with its reason", async () => {
    called.length = 0;
    const file = await writeList("samples", samples);
    const result = await run(url, "--call", file);
    expect(result.stderr).toBe("");
    expect(called).toEqual([{ name: "search_orders", arguments: { query: S } }]);
    expect(result.stdout).toMatch(/\nanswers: 1 call, \d+ Claude tokens/u);
    expect(result.stdout).toMatch(/\n  search_orders \(call 1\): \d+ tokens, \d+ removable/u);
    expect(result.stdout).toContain(
      [
        "not called: 3 sample calls",
        "  cancel_order: not marked read-only (annotations.readOnlyHint is not true)",
        "  count_orders: not marked read-only (annotations.readOnlyHint is not true)",
        "  not_a_tool: not in tools/list",
      ].join("\n"),
    );
    expect(result.stdout + result.stderr).not.toContain(S);
    // The calls are info: the exit code is the one the list alone gets.
    expect(result.status).toBe((await run(url)).status);
  });

  it("--web links the session it recorded, with only the read-only calls", async () => {
    called.length = 0;
    const result = await run(url, "--call", await writeList("samples-web", samples), "--web");
    expect(result.status).toBe(0);
    expect(called).toEqual([{ name: "search_orders", arguments: { query: S } }]);
    const read = await readMcpSessionLink(result.stdout.trim());
    if (!read.ok) throw new Error(read.errors.join(" "));
    expect(read.session.calls?.map((call) => call.name)).toEqual(["search_orders"]);
    expect((await run(url, "--web")).stderr).toContain("add --call <samples.json>");
  });

  it("--json adds the refused calls next to the answers", async () => {
    called.length = 0;
    const result = await run(url, "--call", await writeList("samples-json", samples), "--json");
    const report = JSON.parse(result.stdout);
    expect(report.answers).toMatchObject([{ tool: "search_orders", call: 0, isError: false }]);
    expect(report.answers[0].causes.map((cause: { cause: string }) => cause.cause)).toContain(
      "indent",
    );
    expect(report.refused).toEqual([
      { name: "cancel_order", reason: "not-read-only" },
      { name: "count_orders", reason: "not-read-only" },
      { name: "not_a_tool", reason: "not-listed" },
    ]);
    expect(result.stdout).not.toContain(S);
    expect(called).toHaveLength(1);
  });

  it.each([
    [[fixture, "--call", "samples.json"], "--call calls a server's tools"],
    [["URL", "--call", "missing-samples.json"], "no such file"],
  ])("%j is a usage error, exit 2", async (args: string[], message: string) => {
    const result = await run(...args.map((arg) => (arg === "URL" ? url : arg)));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
  });

  it.skipIf(process.platform === "freebsd")("reports unreadable samples consistently", async () => {
    const result = await run(url, "--call", scratch);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`Cannot read ${scratch}: not readable`);
  });

  it.each([
    ["not JSON", `[{"name": "search_orders", "arguments": {"query": ${S}}}]`, "not valid JSON"],
    ["no array", JSON.stringify({ name: "search_orders" }), "expected an array"],
    ["no name", JSON.stringify([{ arguments: { query: S } }]), "entry 0 needs a string `name`"],
    ["bad arguments", JSON.stringify([{ name: "x", arguments: [S] }]), "entry 0's `arguments`"],
  ])("rejects samples with %s, exit 2, quoting none of them", async (_case, text, message) => {
    called.length = 0;
    const path = join(scratch, "bad-samples.json");
    await writeFile(path, text);
    const result = await run(url, "--call", path);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toContain(S);
    expect(called).toEqual([]);
  });
});

describe("is-mcp-ok --tool", () => {
  const uuids = ["3f2b9c1e-7a4d-4e8b-9c0f-1a2b3c4d5e6f", "8d7c6b5a-4e3f-4a1b-8c9d-0e1f2a3b4c5d"];
  const result = {
    content: [
      { type: "text", text: JSON.stringify({ name: S, ref: uuids[0], related: uuids }, null, 2) },
    ],
  };

  it("checks one result from stdin, skipping the UUID cause without --tools", async () => {
    const out = await runWithStdin(["-", "--tool", "lookup"], JSON.stringify(result));
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(
      /\n\S+ [^\n]+ for the answer of lookup, checked without the tools list\n/u,
    );
    expect(out.stdout).toMatch(/^lookup: \d+ tokens, \d+ removable \(\d+%\)\n  causes: indent /u);
    expect(out.stdout).toContain(
      "\nnext: is-mcp-ok - --tool lookup --tools <tools.json>   (adds the checks that need the tools list)\n",
    );
    expect(out.stdout).not.toContain("uuid");
    expect(out.stdout + out.stderr).not.toContain(S);
    expect(out.stdout).not.toContain(uuids[0]);
  });

  it("with --tools, counts UUIDs no listed tool takes back", async () => {
    const tools = await writeList("cause-tools", { tools: answerCauseTools });
    const args = ["-", "--tool", "lookup", "--tools", tools];
    const text = await runWithStdin(args, JSON.stringify(result));
    expect(text.status).toBe(0);
    expect(text.stdout).toMatch(/\n\S+ [^\n]+ for the answer of lookup\n/u);
    expect(text.stdout).toMatch(/causes: .*uuid \d+ \(\d+%\) in ref, related/u);
    expect(text.stdout).not.toContain("next:");
    expect(text.stdout).not.toContain(S);
    const json = await runWithStdin(
      [...args, "--json"],
      JSON.stringify({ jsonrpc: "2.0", id: 3, result }),
    );
    expect(json.status).toBe(0);
    const answer = JSON.parse(json.stdout);
    expect(answer).toMatchObject({ tool: "lookup", call: 0, isError: false });
    expect(answer.causes.map((cause: { cause: string }) => cause.cause)).toEqual(
      expect.arrayContaining(["uuid", "indent"]),
    );
    expect(json.stdout).not.toContain(S);
  });

  it("does not fail when blank blocks accompany matching JSON text", async () => {
    const paged = {
      content: [
        { type: "text", text: '{"hasMore":true}' },
        { type: "text", text: " \n\t" },
      ],
      structuredContent: { hasMore: true },
    };
    const out = await runWithStdin(["-", "--tool", "lookup", "--json"], JSON.stringify(paged));
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
    expect(JSON.parse(out.stdout).clientFindings).toEqual([]);
  });

  it("exits 1 when a client check warns on the result, and prints it in full", async () => {
    const paged = { content: [{ type: "text", text: "{}" }], structuredContent: { hasMore: true } };
    const out = await runWithStdin(["-", "--tool", "lookup"], JSON.stringify(paged));
    expect(out.stderr).toBe("");
    expect(out.status).toBe(1);
    expect(out.stdout).toMatch(/\n✖ 2 warnings, 1 info for the answer of lookup/u);
    expect(out.stdout).toMatch(
      /\nwarn  codex\/structured-content-replaces-text  lookup at \/structuredContent: When Codex [^\n]+\n╰▶ fix: /u,
    );
  });

  it("says when --tools doesn't list the tool", async () => {
    const tools = await writeList("cause-tools-other", { tools: answerCauseTools });
    const out = await runWithStdin(
      ["-", "--tool", "elsewhere", "--tools", tools],
      JSON.stringify(result),
    );
    expect(out.status).toBe(0);
    expect(out.stdout).toContain(`elsewhere is not in ${tools}.`);
  });

  it.each([
    [["--tool="], JSON.stringify(result), "--tool names the tool that answered"],
    [["--tool", "lookup"], "{not json " + S, "stdin is not a tools/call result: not valid JSON"],
    [
      ["--tool", "lookup"],
      JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: S } }),
      "got an error response -32000.",
    ],
    [["--tools", "tools.json"], JSON.stringify(result), "--tools goes with --tool"],
    [
      ["--tool", "lookup", "--header", "A: 1"],
      JSON.stringify(result),
      "--header checks a server or a tools/list",
    ],
    [["--tool", "lookup", "--client", "nope"], JSON.stringify(result), "Unknown client nope"],
    [
      ["--tool", "lookup", "--summary", "summary.md"],
      JSON.stringify(result),
      "--summary checks a server or a tools/list",
    ],
    [
      ["--tool", "lookup", "--web"],
      JSON.stringify(result),
      "--web checks a server or a tools/list",
    ],
    [["--tool", "lookup", "--tools", "missing.json"], JSON.stringify(result), "no such file"],
  ])("%j with bad input is a usage error, exit 2", async (args, input, message) => {
    const out = await runWithStdin(["-", ...args], input);
    expect(out.status).toBe(2);
    expect(out.stdout).toBe("");
    expect(out.stderr).toContain(message);
    expect(out.stderr).toContain("fix: Run is-mcp-ok --help for every option.");
    expect(out.stderr).not.toContain(S);
  });

  it("reads the result from a file as from stdin", async () => {
    const file = await writeList("lookup-result", result);
    const out = await run(file, "--tool", "lookup", "--json");
    expect(out.status).toBe(0);
    expect(JSON.parse(out.stdout)).toMatchObject({ tool: "lookup", call: 0, isError: false });
  });

  it("annotates a saved result's findings on GitHub Actions", async () => {
    const file = await writeList("paged-result", {
      content: [{ type: "text", text: "{}" }],
      structuredContent: { hasMore: true },
    });
    const out = await runAs(ACTIONS, file, "--tool", "lookup");
    expect(out.status).toBe(1);
    expect(out.stderr).toContain(
      `::warning title=codex/structured-content-replaces-text,file=${file}::lookup at /structuredContent:`,
    );
  });

  it("refuses a URL: a result is checked from a file or stdin", async () => {
    const out = await run("https://mcp.example.com/mcp?token=secret", "--tool", "lookup");
    expect(out.status).toBe(2);
    expect(out.stderr).toContain("pass its file, or - for stdin");
    expect(out.stderr).not.toContain("secret");
  });

  it("prints its version", async () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const result = await run("--version");
    expect(result).toEqual({ status: 0, stdout: `${pkg.version}\n`, stderr: "" });
  });

  it("is in the help", async () => {
    const help = (await run("--help")).stdout;
    expect(help).toContain("is-mcp-ok <file | -> --tool <name>");
    expect(help).toContain("--tools <file>");
    expect(help).toContain("output options other than --summary and --web apply");
  });
});

// A fake MCP server and authorization servers on loopback, where oauth.ts allows plain http.
// `/oauth/<as>/mcp` wants a token from the authorization server `/as/<as>`:
// `both` takes a client metadata URL and dynamic registration, `cimd` and `dcr` one each,
// `none` neither, and `deny` declines every sign-in.
describe("is-mcp-ok --login", () => {
  const ACCESS = "oauth-access-token-9f8e7d";
  const CLIENT_METADATA = "https://ismcpok.dev/oauth/cli-client.json";
  const issued = new Map<string, { challenge: string; clientId: string; redirectUri: string }>();
  const as = {
    authorize: [] as URLSearchParams[],
    token: [] as URLSearchParams[],
    registered: [] as { redirect_uris: string[] }[],
  };
  let oauth: Server;
  let origin: string;
  // The CLI's fixed callback port for these tests, through IS_MCP_OK_OAUTH_PORT: never 33418,
  // which a real sign-in on this machine may hold.
  let port: number;

  const metadata = (mode: string) => {
    const issuer = `${origin}/as/${mode}`;
    return {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      ...(mode === "both" ||
      mode === "dcr" ||
      mode === "deny" ||
      mode === "noiss" ||
      mode === "silent"
        ? { registration_endpoint: `${issuer}/register` }
        : {}),
      code_challenge_methods_supported: ["S256"],
      ...(mode === "both" || mode === "cimd"
        ? { client_id_metadata_document_supported: true }
        : {}),
      authorization_response_iss_parameter_supported: mode !== "noiss",
    };
  };

  beforeAll(async () => {
    oauth = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const url = new URL(req.url!, origin);
        const json = (status: number, value: unknown) =>
          res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
        let match = /^\/\.well-known\/oauth-protected-resource\/oauth\/(\w+)\/mcp$/u.exec(
          url.pathname,
        );
        if (match)
          return json(200, {
            resource: `${origin}/oauth/${match[1]}/mcp`,
            authorization_servers: [`${origin}/as/${match[1]}`],
          });
        match =
          /^\/\.well-known\/(oauth-authorization-server|openid-configuration)\/as\/(\w+)$/u.exec(
            url.pathname,
          );
        // The `silent` server never answers its first metadata URL.
        if (match?.[1] === "oauth-authorization-server" && match[2] === "silent") return;
        if (match) return json(200, metadata(match[2]!));
        match = /^\/as\/(\w+)\/(authorize|token|register)$/u.exec(url.pathname);
        if (match) {
          const [, mode, step] = match;
          if (step === "register") {
            const client = JSON.parse(body);
            as.registered.push(client);
            return json(201, { client_id: `dcr-${as.registered.length}`, ...client });
          }
          if (step === "authorize") {
            as.authorize.push(url.searchParams);
            const back = new URL(url.searchParams.get("redirect_uri")!);
            back.searchParams.set("state", url.searchParams.get("state")!);
            if (mode !== "noiss") back.searchParams.set("iss", `${origin}/as/${mode}`);
            if (mode === "deny") back.searchParams.set("error", "access_denied");
            else {
              const code = `code-${issued.size}`;
              issued.set(code, {
                challenge: url.searchParams.get("code_challenge")!,
                clientId: url.searchParams.get("client_id")!,
                redirectUri: back.origin + back.pathname,
              });
              back.searchParams.set("code", code);
            }
            return res.writeHead(302, { location: back.href }).end();
          }
          const form = new URLSearchParams(body);
          as.token.push(form);
          const grant = issued.get(form.get("code")!);
          const verifier = form.get("code_verifier") ?? "";
          const challenge = createHash("sha256").update(verifier).digest("base64url");
          if (!grant || grant.challenge !== challenge || grant.clientId !== form.get("client_id"))
            return json(400, { error: "invalid_grant" });
          return json(200, { access_token: ACCESS, token_type: "Bearer", expires_in: 3600 });
        }
        if (url.pathname === "/open/mcp" || url.pathname.startsWith("/oauth/")) {
          if (url.pathname !== "/open/mcp" && req.headers.authorization !== `Bearer ${ACCESS}`) {
            const prm = `${origin}/.well-known/oauth-protected-resource${url.pathname}`;
            return res
              .writeHead(401, { "www-authenticate": `Bearer resource_metadata="${prm}"` })
              .end();
          }
          if (req.method !== "POST") return res.writeHead(204).end();
          const message = JSON.parse(body) as { id?: number; method: string };
          if (message.id === undefined) return res.writeHead(202).end();
          const result =
            message.method === "initialize" ? deepwiki.initialize : { tools: deepwiki.tools };
          return json(200, { jsonrpc: "2.0", id: message.id, result });
        }
        res.writeHead(404).end();
      });
    });
    await new Promise<void>((resolve) => oauth.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(oauth.address() as AddressInfo).port}`;
    const probe = createTcpServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    port = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
  });

  afterAll(() => new Promise<void>((resolve) => oauth.close(() => resolve())));

  /** Runs the CLI and plays the browser: opens the sign-in URL it prints and follows the redirect. */
  function login(
    args: string[],
    env: Record<string, string | undefined> = {},
    beforeBrowse?: (authorizeUrl: string) => Promise<void>,
    visits = 1,
  ) {
    const childEnv: Record<string, string | undefined> = {
      ...process.env,
      ...PIPE,
      BROWSER: "none",
      IS_MCP_OK_OAUTH_PORT: String(port),
      ...env,
    };
    for (const [name, value] of Object.entries(childEnv))
      if (value === undefined) delete childEnv[name];
    const child = spawn(process.execPath, [cli, ...args, "--login"], {
      env: childEnv,
    });
    let stdout = "";
    let stderr = "";
    let page: Promise<string> | undefined;
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      const signIn = /in your browser: (\S+)\n/u.exec(stderr);
      if (signIn && !page)
        page = (async () => {
          await beforeBrowse?.(signIn[1]!);
          const authorize = await fetch(signIn[1]!, { redirect: "manual" });
          const location = authorize.headers.get("location")!;
          const pages: string[] = [];
          for (let visit = 0; visit < visits; visit++) {
            const callback = await fetch(location);
            pages.push(`${callback.status} ${await callback.text()}`);
          }
          return pages.join("\n");
        })();
    });
    return new Promise<{ status: number | null; stdout: string; stderr: string; page?: string }>(
      (resolve) =>
        child.on("close", async (status) =>
          resolve({ status, stdout, stderr, ...(page ? { page: await page } : {}) }),
        ),
    );
  }

  /** Holds the CLI's fixed callback port for the length of `body`. */
  async function withBusyPort<T>(body: () => Promise<T>): Promise<T> {
    const blocker = createTcpServer();
    await new Promise<void>((resolve, reject) => {
      blocker.once("error", reject);
      blocker.listen(port, "127.0.0.1", () => resolve());
    });
    try {
      return await body();
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  }

  const reset = () => {
    as.authorize.length = 0;
    as.token.length = 0;
    as.registered.length = 0;
  };

  it("signs in past a metadata URL that never answers", async () => {
    reset();
    const result = await login([`${origin}/oauth/silent/mcp`]);
    expect(result.stderr).toContain("Sign in to 127.0.0.1:");
    expect(result.page).toContain("Signed in. You can close this tab");
    expect(result.status).toBe(0);
  }, 20_000);

  it("signs in with the client metadata URL on the fixed port and prints the report", async () => {
    reset();
    const result = await login([`${origin}/oauth/both/mcp`], {
      IS_MCP_OK_OAUTH_CLIENT_METADATA: undefined,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(
      /\n\S+ [^\n]+ for MCP server DeepWiki [\d.]+ at http:\/\/127\.0\.0\.1:/u,
    );
    expect(result.stderr).toContain("Sign in to 127.0.0.1:");
    expect(result.page).toContain("200");
    expect(result.page).toContain("Signed in. You can close this tab");
    expect(result.stdout + result.stderr + result.page).not.toContain(ACCESS);
    expect(as.registered).toEqual([]);
    const [authorize] = as.authorize;
    expect(authorize?.get("client_id")).toBe(CLIENT_METADATA);
    expect(authorize?.get("redirect_uri")).toBe(`http://127.0.0.1:${port}/callback`);
    expect(authorize?.get("resource")).toBe(`${origin}/oauth/both/mcp`);
    expect(authorize?.get("code_challenge_method")).toBe("S256");
    const [token] = as.token;
    expect(token?.get("resource")).toBe(`${origin}/oauth/both/mcp`);
    expect(token?.get("code_verifier")).toMatch(/^[\w-]{43}$/u);
  });

  it("registers dynamically when the metadata URL is off, and --json stays pure", async () => {
    reset();
    const result = await login([`${origin}/oauth/both/mcp`, "--json"], {
      IS_MCP_OK_OAUTH_CLIENT_METADATA: "",
    });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      source: "url",
      server: { name: "DeepWiki" },
    });
    expect(result.stdout + result.stderr).not.toContain(ACCESS);
    expect(as.registered).toMatchObject([{ redirect_uris: [`http://127.0.0.1:${port}/callback`] }]);
    expect(as.authorize[0]?.get("client_id")).toBe("dcr-1");
    expect(as.token[0]?.get("code_verifier")).toBeTruthy();
  });

  it("takes an ephemeral port and registers dynamically when the fixed port is busy", async () => {
    reset();
    const result = await withBusyPort(() =>
      login([`${origin}/oauth/both/mcp`], { IS_MCP_OK_OAUTH_CLIENT_METADATA: undefined }),
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("MCP server DeepWiki");
    const redirect = as.authorize[0]?.get("redirect_uri");
    expect(redirect).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/u);
    expect(redirect).not.toContain(`:${port}/`);
    expect(as.registered).toMatchObject([{ redirect_uris: [redirect] }]);
  });

  it("keeps the client metadata URL on an ephemeral port when there is no registration", async () => {
    reset();
    const metadataUrl = "https://example.test/cli-client.json";
    const result = await withBusyPort(() =>
      login([`${origin}/oauth/cimd/mcp`, "--json"], {
        IS_MCP_OK_OAUTH_CLIENT_METADATA: metadataUrl,
      }),
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).toolCount).toBe(deepwiki.tools.length);
    expect(as.authorize[0]?.get("client_id")).toBe(metadataUrl);
    expect(as.authorize[0]?.get("redirect_uri")).not.toContain(`:${port}/`);
  });

  it("exits 3 when the sign-in is declined", async () => {
    reset();
    const result = await login([`${origin}/oauth/deny/mcp`]);
    expect(result.status).toBe(3);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("The sign-in was declined");
    expect(result.page).toContain("Sign-in failed");
    expect(as.token).toEqual([]);
  });

  it("names --header when the server offers no way to register", async () => {
    const result = await login([`${origin}/oauth/none/mcp`]);
    expect(result.status).toBe(3);
    expect(result.stderr).toContain(`Cannot sign in to ${origin}`);
    expect(result.stderr).toContain('--header "Authorization: Bearer $TOKEN"');
    expect(result.stderr).not.toContain("in your browser");
  });

  it("just prints the report when the server needs no sign-in", async () => {
    reset();
    const result = await login([`${origin}/open/mcp`]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("MCP server DeepWiki");
    expect(result.stderr).toBe("");
    expect(as.authorize).toEqual([]);
  });

  it("answers 404 to anything but GET /callback", async () => {
    const statuses: number[] = [];
    const result = await login([`${origin}/oauth/both/mcp`], {}, async (authorizeUrl) => {
      const callback = new URL(new URL(authorizeUrl).searchParams.get("redirect_uri")!);
      statuses.push((await fetch(new URL("/favicon.ico", callback))).status);
      statuses.push((await fetch(callback, { method: "POST" })).status);
    });
    expect(statuses).toEqual([404, 404]);
    expect(result.status).toBe(0);
  });

  it("answers a callback the browser loads twice with the same page", async () => {
    // Quiver's consent page fetches the callback, then navigates to it.
    reset();
    const result = await login([`${origin}/oauth/dcr/mcp`], {}, undefined, 2);
    expect(result.status).toBe(0);
    const pages = result.page!.split("\n").filter((line) => /^\d{3} /u.test(line));
    expect(pages).toHaveLength(2);
    for (const page of pages) expect(page).toMatch(/^200 .*Signed in\. You can close this tab/u);
    expect(as.token).toHaveLength(1);
    expect(as.authorize[0]?.get("redirect_uri")).toMatch(/\/callback$/u);
  });

  /**
   * Signs in with the CLI's one-second grace timer stretched to 30 s, so a process it still holds
   * is far from one that exits on its own. `browse` gets the callback URL and the report's arrival.
   */
  async function loginWithLongGrace(
    mode: string,
    browse: (callback: string, printed: Promise<void>) => Promise<string>,
  ) {
    const stretch = `const set = globalThis.setTimeout;
      globalThis.setTimeout = (run, ms, ...args) => set(run, ms === 1000 ? 30_000 : ms, ...args);`;
    const child = spawn(
      process.execPath,
      [
        "--import",
        `data:text/javascript,${encodeURIComponent(stretch)}`,
        cli,
        `${origin}/oauth/${mode}/mcp`,
        "--login",
      ],
      { env: { ...process.env, ...PIPE, BROWSER: "none", IS_MCP_OK_OAUTH_PORT: String(port) } },
    );
    const closed = new Promise<number | null>((resolve) => child.on("close", resolve));
    const printed = new Promise<void>((resolve) => child.stdout.once("data", () => resolve()));
    const authorizeUrl = await new Promise<string>((resolve) => {
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
        const signIn = /in your browser: (\S+)\n/u.exec(stderr);
        if (signIn) resolve(signIn[1]!);
      });
    });
    const preconnect = connect(port, "127.0.0.1");
    preconnect.on("error", () => {
      // The CLI exits with this socket open, which may reset it.
    });
    await new Promise<void>((resolve) => preconnect.once("connect", () => resolve()));
    const authorize = await fetch(authorizeUrl, { redirect: "manual" });
    const page = await browse(authorize.headers.get("location")!, printed);
    const answered = performance.now();
    const status = await closed;
    preconnect.destroy();
    return { status, page, exitMs: performance.now() - answered };
  }
  const open = async (callback: string, dest: string) =>
    (await fetch(callback, { headers: { "sec-fetch-dest": dest } })).text();

  it.each([
    ["both", 0, "Signed in. You can close this tab"],
    ["deny", 3, "Sign-in failed"],
  ])(
    "exits without the grace period once the tab has its page (%s)",
    async (mode, status, text) => {
      const result = await loginWithLongGrace(mode, (callback) => open(callback, "document"));
      expect(result.status).toBe(status);
      expect(result.page).toContain(text);
      expect(result.exitMs).toBeLessThan(15_000);
    },
    40_000,
  );

  it("waits for the tab when a script fetched the callback first", async () => {
    const result = await loginWithLongGrace("both", async (callback, printed) => {
      await open(callback, "empty");
      await printed;
      // Long enough for a process nothing holds to be gone.
      await new Promise((resolve) => setTimeout(resolve, 500));
      return open(callback, "document");
    });
    expect(result.status).toBe(0);
    expect(result.page).toContain("Signed in. You can close this tab");
    expect(result.exitMs).toBeLessThan(15_000);
  }, 40_000);

  it("offers manual authentication without exchanging a code when the issuer is missing", async () => {
    reset();
    const result = await login([`${origin}/oauth/noiss/mcp`]);
    expect(result.status).toBe(3);
    expect(result.stderr).toContain("matching issuer (iss)");
    expect(result.stderr).toContain('--header "Authorization: Bearer $TOKEN"');
    expect(as.token).toEqual([]);
  });

  it("answers 400 to a callback with another state and keeps waiting for its own", async () => {
    reset();
    const forged: number[] = [];
    const result = await login([`${origin}/oauth/both/mcp`], {}, async (authorizeUrl) => {
      const callback = new URL(new URL(authorizeUrl).searchParams.get("redirect_uri")!);
      for (const query of ["error=access_denied&state=forged", "error=access_denied", "code=x"]) {
        const response = await fetch(`${callback.href}?${query}`);
        forged.push(response.status);
        await response.body?.cancel();
      }
    });
    expect(forged).toEqual([400, 400, 400]);
    expect(result.status).toBe(0);
    expect(result.page).toContain("Signed in. You can close this tab");
    expect(result.stdout).toContain("MCP server DeepWiki");
  });
});

describe("is-mcp-ok with a slow server", () => {
  let slow: Server;
  let url: string;
  let pageAsked: () => void;
  const asked = new Promise<void>((resolve) => (pageAsked = resolve));
  let closing: ServerResponse | undefined;
  let first: string | undefined;

  beforeAll(async () => {
    slow = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", async () => {
        first ??= req.method;
        // Neither answers until the test says so: the page never, the close once the report is out.
        if (req.method === "GET") return pageAsked();
        if (req.method === "DELETE") return void (closing = res);
        const message = JSON.parse(body) as { id?: number; method: string };
        if (message.id === undefined) return void res.writeHead(202).end();
        if (message.method === "tools/list") await asked;
        const result = message.method === "initialize" ? deepwiki.initialize : { tools: [search] };
        res
          .writeHead(200, { "content-type": "application/json", "mcp-session-id": "session" })
          .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
      });
    });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/mcp`;
  });

  afterAll(() => {
    slow.close();
    slow.closeAllConnections();
  });

  it("asks for the page during the read and prints while the close is still pending", async () => {
    const child = spawn(process.execPath, [cli, url, "--json"], {
      env: { ...process.env, ...PIPE },
    });
    let stdout = "";
    let openAtPrint: boolean | undefined;
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      openAtPrint ??= closing !== undefined && !closing.destroyed;
      closing?.writeHead(204).end();
    });
    const status = await new Promise((resolve) => child.on("close", resolve));
    expect({ status, openAtPrint }).toEqual({ status: 0, openAtPrint: true });
    expect(JSON.parse(stdout).advice).not.toContainEqual(
      expect.objectContaining({ rule: "browser/no-page" }),
    );
    // Node 26 holds the second request to a new host, so the read must not be that one.
    expect(first).toBe("POST");
  }, 15_000);

  it("exits soon after the report when the server never answers the close", async () => {
    closing = undefined;
    const child = spawn(process.execPath, [cli, url, "--json"], {
      env: { ...process.env, ...PIPE },
    });
    let printed: number | undefined;
    child.stdout.on("data", () => (printed ??= performance.now()));
    const status = await new Promise((resolve) => child.on("close", resolve));
    expect({ status, closeSent: closing !== undefined }).toEqual({ status: 0, closeSent: true });
    // The CLI gives the close 1 s; the request's own timeout is 10 s.
    expect(performance.now() - printed!).toBeLessThan(6_000);
  }, 20_000);
});
