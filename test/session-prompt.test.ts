import { readFileSync } from "node:fs";
import type {
  McpAnswer,
  McpAnswerCause,
  McpBudget,
  McpCall,
  McpReport,
  McpSession,
} from "../src/index.ts";
import { describe, expect, it } from "vite-plus/test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const guide = read("../docs/public/mcp-session.md");
const GUIDE_URL = "https://ismcpok.dev/mcp-session.md";

// Typed, so a field renamed in the report or the session fails the typecheck until the guide follows.
const SESSION: (keyof McpSession)[] = ["initialize", "tools", "calls"];
const CALL: (keyof McpCall)[] = ["name", "arguments", "result"];
const REPORT: (keyof McpReport)[] = ["budget", "diagnostics", "advice", "answers"];
const BUDGET: (keyof McpBudget)[] = ["total", "instructions", "tools"];
const ANSWER: (keyof McpAnswer)[] = ["tokens", "removable", "causes", "advice", "clientFindings"];
const CAUSE: (keyof McpAnswerCause)[] = ["cause", "tokens", "keys"];

describe("the agent's session guide, docs/public/mcp-session.md", () => {
  it("is served at the address the site's copied prompt and the README give", () => {
    expect(read("../docs/app/lib/mcp.ts")).toContain(`MCP_SESSION_GUIDE = "${GUIDE_URL}"`);
    expect(read("../README.md")).toContain(GUIDE_URL);
  });

  it("records only read-only calls, and names --call for an HTTP server", () => {
    expect(guide).toContain("`annotations.readOnlyHint` isn't `true`");
    expect(guide).toContain("`annotations.readOnlyHint` is `true`");
    expect(guide).toContain("--call samples.json");
  });

  it("checks the session and offers the report on ismcpok.dev and here", () => {
    expect(guide).toContain("npx is-mcp-ok mcp-session.json --web");
    expect(guide).toContain("npx is-mcp-ok mcp-session.json --json");
    expect(guide).toContain("https://ismcpok.dev/session");
    expect(guide).toContain("https://ismcpok.dev/api/mcp/session");
    expect(guide).toContain("real answers");
  });

  it("names every field of the session and the report it reads", () => {
    for (const field of [...SESSION, ...REPORT, ...BUDGET, ...ANSWER, ...CAUSE])
      expect(guide).toContain(`\`${field}\``);
    expect(guide).toContain(`{ ${CALL.map((field) => `"${field}"`).join(", ")} }`);
  });

  it("offers a local drop before hosted validation and requires explicit permission to upload", () => {
    expect(guide).toMatch(
      /Without Node, offer the local file drop first[\s\S]*explicit permission[\s\S]*curl /u,
    );
    expect(read("../docs/app/lib/mcp.ts")).toContain(
      "Don't upload the session or link without my explicit approval.",
    );
  });
});
