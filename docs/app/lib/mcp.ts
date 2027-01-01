/**
  The MCP check page's reading of a `POST /api/mcp` answer: each client's worst status, the problems worst first, the
  verdict line, and the prompt that hands the fixes to an agent. The types name only what the page reads.
*/

import { localCommand } from "../../shared/localCommand";
import { esc } from "./reportUi";

/**
  The clients the check covers, for the home before any result. The library's `MCP_CLIENT_LABELS` holds the same list;
  the page doesn't import it, which would put the whole checker in the home's bundle, and `test/ui/mcp.test.ts` keeps
  the two equal.
*/
export const HOME_CLIENTS: readonly (readonly [id: string, label: string])[] = [
  ["claude-code", "Claude Code"],
  ["claude", "Claude"],
  ["claude-directory", "Anthropic's Connectors Directory"],
  ["chatgpt", "ChatGPT"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
  ["vscode", "VS Code"],
  ["gemini-cli", "Gemini CLI"],
  ["copilot-studio", "Copilot Studio"],
];

type McpSeverity = "error" | "warn" | "info";
export type McpStatus = "ok" | McpSeverity;

type McpEffect = "excluded" | "truncated" | "rewritten" | "stripped" | "review" | "context";

interface McpCheckFinding {
  rule?: string;
  pointer?: string;
  measured?: { value: number; limit: number; unit: string };
  client: string;
  severity: McpSeverity;
  effect: McpEffect;
  message: string;
  fix?: string;
  source?: { url?: string };
}

export interface McpCheckDiagnostic {
  code: string;
  severity: McpSeverity;
  tool?: string;
  clients: string[];
  message?: string;
  fix: string;
  findings: McpCheckFinding[];
}

/** The checker's own advice (`list/*` on the tools list, `answer/*` on a call): counts, pointers and key names, no values. */
export interface McpCheckAdvice {
  rule: string;
  tool?: string;
  pointer?: string;
  message: string;
  fix: string;
  keys?: string[];
  count?: number;
  status?: number;
}

/** What `initialize` and `tools/list` cost, in Claude tokens at `ratio` characters each. */
export interface McpCheckBudget {
  ratio: number;
  instructions: number;
  /** `total` is the whole entry without its output schema. */
  tools: {
    tool: string;
    description: number;
    inputSchema: number;
    outputSchema: number;
    total: number;
  }[];
  /** Every tool entry without output schemas; instructions are apart. */
  total: number;
  outputSchemas: number;
}

/** One cause measured on its own: causes overlap, so their shares never add up to the answer. */
interface McpCheckCause {
  cause: string;
  tokens: number;
  share: number;
  count: number;
  /** Absent when a key isn't identifier-like; then only `count` says where. */
  keys?: string[];
}

/** One call's answer: its tokens, what every cause removes together, each cause, and the advice on it. */
export interface McpCheckAnswer {
  tool: string;
  call: number;
  isError: boolean;
  tokens: number;
  causes: McpCheckCause[];
  removable: { tokens: number; share: number };
  advice: McpCheckAdvice[];
  clientFindings: McpCheckFinding[];
}

export interface McpCheck {
  server?: { name?: string; version?: string };
  toolCount: number;
  clients: { id: string; label: string }[];
  diagnostics: McpCheckDiagnostic[];
  copilotStudioStandardBreaks?: true;
  matrix: {
    server: Record<string, { status: McpStatus }>;
    tools: { tool: string; clients: Record<string, { status: McpStatus }> }[];
  };
  ci?: string;
  /** Only a direct browser sign-in keeps a token for sample calls. */
  signedIn?: "browser" | "hosted";
  budget: McpCheckBudget;
  /** The `list/*` rules' advice. */
  advice: McpCheckAdvice[];
  /** One per recorded or sampled call, in call order. */
  answers: McpCheckAnswer[];
}

/**
  A sample call that wasn't made or gave no answer, as `fetchMcpSession` names it: the tool isn't listed, isn't marked
  read-only, or the call failed, with the failure's reason and HTTP status. ismcpok.dev adds `arguments-too-large` for
  arguments past its size budget and `not-selected` for a tool the visitor left out.
*/
export interface McpRefusedCall {
  name: string;
  reason:
    | "not-listed"
    | "not-read-only"
    | "arguments-too-large"
    | "not-selected"
    | "budget-exhausted"
    | "failed";
  error?: string;
  status?: number;
}

/** A call the visitor approved, with the arguments as they left them. */
export interface McpSampleCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** A drafted call: arguments from the tool's input schema, which the visitor can edit before anything is called. */
export interface McpSamplePreview {
  name: string;
  arguments: Record<string, unknown>;
  /** False when a required value couldn't be made up and is left `null` for the visitor to fill in. */
  complete?: boolean;
  review?: boolean;
}

/**
  A failed check: the API's `error` code (or `rate-limited` for a 429), what the server said, and for a server that wants
  a token, the command that reads it locally, the HTTP status it answered (401 or 403) when known, and `oauth` when its
  answer carried an OAuth Bearer challenge, so the visitor can sign in instead. With `oauth`, `message` is what the
  last sign-in attempt said, such as that it was declined, shown under the sign-in button.
*/
export interface McpCheckError {
  code: string;
  message?: string;
  command?: string;
  tokenCommand?: string;
  status?: number;
  oauth?: boolean;
  hosted?: true;
}

/** Where signing in to a server that wants a token stands: probing the browser, possible, impossible here, or under way. */
export type McpSignIn = "checking" | "ready" | "blocked" | "signing-in";

/** Where a Diagnostic Code is documented, as `mcpDocsUrl` in `is-mcp-ok` gives it. */
export const mcpDocs = (code: string) =>
  `https://ismcpok.dev/docs/reference/mcp#${code.toLowerCase()}`;

const RANK: Record<McpStatus, number> = { ok: 0, info: 1, warn: 2, error: 3 };

const TITLES: Record<string, string> = {
  MCP0001: "Add display titles",
  MCP0002: "Check safety hints",
  MCP0003: "Rename tools that clients reject",
  MCP0004: "Tool output is indented JSON",
  MCP0005: "Clients leave tools out",
  MCP0006: "Clients cut long text",
  MCP0007: "Clients rewrite names or schemas",
  MCP0008: "Clients drop schema rules",
  MCP0009: "Clients shorten the server's instructions",
  MCP0010: "Correct invalid annotations",
};
const problemTitle = (code: string) => TITLES[code] ?? code;

export function problemLabel(problem: McpProblem) {
  if (problem.code === "MCP0001") return "Missing display titles";
  if (problem.code === "MCP0002" && problem.severity === "info") return "Read-only permissions";
  if (
    problem.code === "MCP0002" &&
    problem.items.every((d) => d.findings.some((f) => f.client === "chatgpt"))
  )
    return "Missing safety hints";
  if (hasInvalidInputNames(problem)) return "Invalid input names";
  if (
    problem.code === "MCP0006" &&
    problem.items.every((d) => d.findings.every((f) => f.pointer === "/description"))
  )
    return "Long descriptions";
  return problemTitle(problem.code);
}

// Other exclusions can reject an entire list. This rule excludes each tool once, even with multiple invalid keys.
export function hasInvalidInputNames(problem: McpProblem) {
  return (
    problem.code === "MCP0005" &&
    problem.items.every(
      (d) =>
        d.tool !== undefined &&
        d.findings.length &&
        d.findings.every((f) => f.rule === "claude-code/property-name"),
    )
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const andList = (xs: string[]) =>
  xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
export const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
export const hostOf = (url: string) => shortUrl(url).split("/")[0]!;

/** What someone typed, as the URL to check: a bare host gets `https://`. */
export function mcpUrl(input: string): string {
  const value = input.trim();
  return !value || /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`;
}

/** Each client's worst status, over the server as a whole and every tool. */
function clientStatus(r: McpCheck) {
  const out = new Map<string, McpStatus>(r.clients.map((c) => [c.id, "ok"]));
  for (const row of [r.matrix.server, ...r.matrix.tools.map((t) => t.clients)])
    for (const [id, cell] of Object.entries(row))
      if (RANK[cell.status] > RANK[out.get(id) ?? "ok"]) out.set(id, cell.status);
  return out;
}

type Finding = McpCheckFinding & { code: string; anchor: string };

export interface McpClientCell {
  client: McpCheck["clients"][number];
  findings: Finding[];
  first: Finding | undefined;
}

export function mcpClients(r: McpCheck, client = "") {
  const rows = new Map<string | undefined, Map<string, Finding[]>>();
  const rejected = new Map<string, Finding>();
  for (const d of r.diagnostics) {
    for (const f of d.findings) {
      if (client && f.client !== client) continue;
      const row = rows.get(d.tool) ?? new Map<string, Finding[]>();
      rows.set(d.tool, row);
      const cell = row.get(f.client) ?? [];
      const finding = { ...f, code: d.code, anchor: mcpAnchor(d) };
      cell.push(finding);
      if (f.rule === "codex/invalid-tool" || f.rule === "gemini-cli/invalid-tool")
        rejected.set(f.client, finding);
      row.set(f.client, cell);
    }
  }
  // Link inherited errors to the malformed tool without repeating every cause in every row.
  for (const [id, cause] of rejected) {
    const inherit = (tool: string | undefined) => {
      const row = rows.get(tool) ?? new Map<string, Finding[]>();
      const cell = row.get(id) ?? [];
      if (cell.some((f) => f.rule === cause.rule)) return;
      row.set(id, [cause, ...cell]);
      rows.set(tool, row);
    };
    inherit(undefined);
    for (const { tool } of r.matrix.tools) inherit(tool);
  }
  const status = clientStatus(r);
  const clients = r.clients
    .filter((c) => !client || c.id === client)
    .sort((a, b) => RANK[status.get(b.id)!] - RANK[status.get(a.id)!]);
  const severities = new Set<McpStatus>();
  const tools = [...rows]
    .map(([tool, row]) => {
      const cells = clients.map((c) => {
        const findings = (row.get(c.id) ?? []).sort((a, b) => RANK[b.severity] - RANK[a.severity]);
        const first = findings.at(0);
        if (first) severities.add(first.severity);
        return { client: c, findings, first };
      });
      const rank = Math.max(...cells.map((c) => RANK[c.first?.severity ?? "ok"]));
      return { tool, cells, rank };
    })
    .sort((a, b) => Number(a.tool !== undefined) - Number(b.tool !== undefined) || b.rank - a.rank);
  return {
    clients,
    tools,
    severities,
    clear: r.matrix.tools.length - rows.size + Number(rows.has(undefined)),
  };
}

export interface McpProblem {
  code: string;
  severity: McpSeverity;
  items: McpCheckDiagnostic[];
  /** Each client it hits, with that client's worst finding. */
  clients: Map<string, McpCheckFinding>;
}

export function clientDiagnostics(
  items: McpCheckDiagnostic[],
  client: string,
): McpCheckDiagnostic[] {
  return items.flatMap((item) => {
    const findings = item.findings.filter((f) => f.client === client);
    const first = findings.at(0);
    if (!first) return [];
    const worst = findings.reduce((a, b) => (RANK[a.severity] >= RANK[b.severity] ? a : b), first);
    return [
      {
        ...item,
        clients: [client],
        findings,
        severity: worst.severity,
        message: worst.message,
        fix: [...new Set(findings.map((f) => f.fix).filter(Boolean))].join(" ") || item.fix,
      },
    ];
  });
}

/** One problem per Diagnostic Code, with notes (info) apart; worst first, then by how many clients and tools it hits. */
export function mcpProblems(r: McpCheck): McpProblem[] {
  const groups = new Map<string, McpProblem>();
  for (const d of r.diagnostics) {
    const key = d.severity === "info" ? `${d.code}:info` : d.code;
    let g = groups.get(key);
    if (!g)
      groups.set(key, (g = { code: d.code, severity: d.severity, items: [], clients: new Map() }));
    if (RANK[d.severity] > RANK[g.severity]) g.severity = d.severity;
    g.items.push(d);
    for (const f of d.findings) {
      const cur = g.clients.get(f.client);
      if (!cur || RANK[f.severity] > RANK[cur.severity]) g.clients.set(f.client, f);
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      RANK[b.severity] - RANK[a.severity] ||
      b.clients.size - a.clients.size ||
      b.items.length - a.items.length,
  );
}

/**
  The fix a problem's diagnostics share when they differ only in one quoted value, such as each tool's suggested title:
  the fix once, with "…" for that value, and each diagnostic's value. The value runs between the last quote mark (`"` or
  a backtick) the fixes share and the first one after it, so it never starts or ends inside a word.
*/
export function sharedFix(fixes: string[]): { fix: string; values: string[] } | undefined {
  const first = fixes.at(0);
  if (first === undefined || fixes.every((f) => f === first)) return undefined;
  const shortest = Math.min(...fixes.map((f) => f.length));
  let head = 0;
  while (head < shortest && fixes.every((f) => f[head] === first[head])) head++;
  let tail = 0;
  while (tail < shortest - head && fixes.every((f) => f.at(-1 - tail) === first.at(-1 - tail)))
    tail++;
  const start = Math.max(first.lastIndexOf('"', head - 1), first.lastIndexOf("`", head - 1)) + 1;
  const ends = ['"', "`"].map((q) => first.indexOf(q, first.length - tail)).filter((i) => i >= 0);
  if (!start || !ends.length) return undefined;
  const end = first.length - Math.min(...ends);
  const values = fixes.map((f) => f.slice(start, f.length - end));
  // An escaped quote (`\"`) inside the value is not where it ends.
  if (first[start - 2] === "\\" || values.some((v) => !v || /["`]|\\$/.test(v))) return undefined;
  return { fix: `${first.slice(0, start)}…${first.slice(first.length - end)}`, values };
}

/**
  The sentences every fix starts with, when some fixes add more: the shared part once, and what each fix adds after it
  ("" for a fix that is only the shared part).
*/
export function sharedHead(fixes: string[]): { head: string; rest: string[] } | undefined {
  const parts = fixes.map((f) => f.split(/(?<=\.)\s+(?=[A-Z])/));
  const first = parts.at(0);
  if (!first) return undefined;
  let n = 0;
  while (parts.every((p) => n < p.length && p[n] === first[n])) n++;
  const rest = parts.map((p) => p.slice(n).join(" "));
  if (!n || rest.every((r) => !r)) return undefined;
  return { head: first.slice(0, n).join(" "), rest };
}

/**
  A diagnostic's anchor in the report's URL fragment: its code and tool (`MCP0001-get-blog-post`), or the code alone
  for one about the server. Shared links carry it, so keep the format stable.
*/
export const mcpAnchor = (d: { code: string; tool?: string }) =>
  d.tool === undefined ? d.code : `${d.code}-${d.tool}`;
export const mcpHash = (anchor: string) => `#${encodeURIComponent(anchor)}`;

/** The anchor a URL fragment names, or "" when it names none. */
export function anchorOf(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return "";
  }
}

/**
  The problem an anchor points at, and the diagnostic when it names one. A bare code picks that code's first problem,
  and the code part matches in any case, as the docs' own `#mcp0001` anchors are lower case.
*/
export function mcpTarget(
  problems: McpProblem[],
  anchor: string,
): { problem: McpProblem; item?: McpCheckDiagnostic; anchor: string } | undefined {
  if (!anchor) return undefined;
  const lower = anchor.toLowerCase();
  for (const same of [(a: string) => a === anchor, (a: string) => a.toLowerCase() === lower])
    for (const problem of problems)
      for (const item of problem.items)
        if (same(mcpAnchor(item))) return { problem, item, anchor: mcpAnchor(item) };
  const problem = problems.find((p) => p.code.toLowerCase() === lower);
  return problem && { problem, anchor: problem.code };
}

/** Count once per fix, even when the same warning applies to every tool. */
export function mcpVerdict(r: McpCheck, problems = mcpProblems(r)) {
  const errors = problems.filter((p) => p.severity === "error").length;
  const warnings = problems.filter((p) => p.severity === "warn").length;
  const broken = [...clientStatus(r).values()].filter((status) => status === "error").length;
  const total = plural(r.clients.length, "client");
  const status = errors ? "error" : warnings || r.copilotStudioStandardBreaks ? "warn" : "ok";
  const title = [errors && plural(errors, "error"), warnings && plural(warnings, "warning")]
    .filter(Boolean)
    .join(" · ");
  const detail = broken
    ? `Breaks in ${broken} of ${total}`
    : status === "ok"
      ? `No errors or warnings across ${total}`
      : `No errors across ${total}`;
  return { status, title, detail } as const;
}

/** Notes can accompany a warning without being one of the clients asking for a fix. */
export function problemClients(problem: McpProblem) {
  return [...problem.clients].flatMap(([id, f]) =>
    problem.severity === "info" || f.severity !== "info" ? [id] : [],
  );
}

export function problemTools(problem: McpProblem) {
  return new Set(problem.items.flatMap((d) => (d.tool === undefined ? [] : [d.tool]))).size;
}

export function mcpFixPrompt(r: McpCheck, url: string): string {
  const command = localCommand(url, r.signedIn ? "login" : undefined);
  const issues = mcpProblems(r).filter((p) => p.severity !== "info");
  return [
    `Run \`${command}\` and fix only these issues. Rerun it to verify.`,
    "",
    ...issues.map((p) => `- ${p.code} — ${problemLabel(p)}`),
  ].join("\n");
}

/**
  The request that has the user's agent read a server that wants a token on their machine: with `login`, the command
  signs in through the browser and the user signs in when the agent hands them the link; otherwise the agent needs the
  user's token in `TOKEN`.
*/
export function mcpAuthPrompt(command: string, host: string, login = false): string {
  return login
    ? `Run \`${command}\`. Let me sign in to ${host} through any login link it shows, then fix the reported MCP issues.`
    : `Run \`${command}\` with my token for ${host} in TOKEN, then fix the reported MCP issues.`;
}

/** The hosted instructions an agent follows to record a session and measure its answers. */
export const MCP_SESSION_GUIDE = "https://ismcpok.dev/mcp-session.md";

export function mcpSessionFixPrompt(problems: McpProblem[]): string {
  const findings = problems.flatMap(({ code, items }) => {
    const toolsByFix = new Map<string, Set<string>>();
    for (const { tool, fix } of items) {
      const tools = toolsByFix.get(fix) ?? new Set<string>();
      tools.add(tool === undefined ? "server" : `\`${tool}\``);
      toolsByFix.set(fix, tools);
    }
    return [...toolsByFix].map(([fix, tools]) => `- ${code} — ${[...tools].join(", ")}: ${fix}`);
  });
  return [
    "Fix these MCP errors and warnings from my recorded session:",
    "",
    ...findings,
    "",
    `After fixing, follow ${MCP_SESSION_GUIDE} to record a fresh session from the updated server.`,
    `- With an MCP client connection, save the recording as fresh-session.json and verify with \`${localCommand("fresh-session.json")}\`.`,
    `- Without a client connection, use the guide's HTTP CLI path: run \`npx is-mcp-ok@latest <url> --call samples.json\` and use that report directly.`,
    "Don't upload the session or link without my explicit approval.",
  ].join("\n");
}

/**
  The short prompt that hands answer measuring to the visitor's agent: it reads the hosted instructions, picks
  realistic arguments for the read-only tools, and comes back with a report or a link to one.
*/
export function mcpSessionPrompt(url?: string): string {
  const server = url ? `the MCP server at ${url}` : "an MCP server you're connected to";
  return `Follow ${MCP_SESSION_GUIDE} to measure answer tokens for ${server}. Don't upload the session or link without my explicit approval.`;
}

/**
  A failed check in plain words: `local` when running the check on your machine gets past it, and `said`, what the API
  answered, when it tells the reader more than the line does.
*/
export function mcpFailure(e: McpCheckError): {
  title: string;
  text: string;
  local?: boolean;
  said?: string;
} {
  const plain = failureText(e.code);
  const said =
    e.message && !QUIET.has(e.code) && !plain.text.includes(e.message) ? e.message : undefined;
  return said ? { ...plain, said } : plain;
}

// Codes whose own line already says all the API's message does.
const QUIET = new Set(["not-https", "private-host", "rate-limited"]);

function failureText(code: string): { title: string; text: string; local?: boolean } {
  switch (code) {
    case "not-https":
      return {
        title: "Use an https URL",
        text: "ismcpok.dev reads MCP servers over https only.",
      };
    case "invalid-url":
    case "invalid-input":
      return {
        title: "That isn't a URL we can check",
        text: "Paste the full endpoint, such as https://mcp.example.com/mcp.",
      };
    case "private-host":
      return {
        title: "That address isn't public",
        text: "ismcpok.dev only reads public servers. Run the check on your machine instead:",
        local: true,
      };
    case "timeout":
      return {
        title: "The server took too long",
        text: "It didn't finish answering within 15 seconds. Run the check on your machine, where there's no time limit:",
        local: true,
      };
    case "too-large":
      return {
        title: "The server sent too much",
        text: "Its tools/list passed 4 MB or 40 pages. Run the check on your machine instead:",
        local: true,
      };
    case "not-mcp":
      return {
        title: "That URL isn't an MCP server",
        text: "It didn't answer like one. The endpoint often ends in /mcp.",
      };
    case "rate-limited":
      return { title: "Too many checks", text: "Wait a minute and try again." };
    default:
      return { title: "Something went wrong", text: "Try again in a minute." };
  }
}

/** Inline text with `code` spans, escaped for `v-html`. */
export const mcpMd = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");

/** A share as a whole percent, "<1%" when it is above zero but rounds to it. */
export function percent(share: number): string {
  const p = Math.round(share * 100);
  return !p && share > 0 ? "<1%" : `${p}%`;
}

const CAUSES: Record<string, string> = {
  "constant-column": "Same value in every row",
  // It counts "", [] and {} too.
  null: "Empty values",
  uuid: "UUIDs the tools never take",
  color: "Colors",
  "dotted-prefix": "Repeated key prefixes",
  decimals: "Long decimals",
  midnight: "Midnight times",
  indent: "Indentation",
};
export const causeTitle = (cause: string) => CAUSES[cause] ?? cause;

/** Where a cause or advice sits: its key names, or how many places when a key name could carry data. */
export const placesOf = (count = 0) => plural(count, "place");

const RULES: Record<string, string> = {
  "list/no-instructions": "The server gives no instructions",
  "list/description-no-when": "Descriptions don't say when to use the tool",
  "list/description-short": "Descriptions too short to guide the model",
  "list/description-shouts": "Descriptions that shout in capitals",
  "list/description-example": "Descriptions with example calls",
  "list/parameter-no-description": "Parameters with no description",
  "list/too-many-tools": "More than 30 tools",
  "list/output-dotted-keys": "Output keys joined with dots",
  "list/output-mixed-keys": "Output keys mix casing styles",
  "list/output-open-object": "Output objects with no shape",
  "list/concept-spellings": "One parameter, several spellings",
  "browser/no-page": "A browser gets an error, not a page",
  "answer/raw-http-error": "A raw HTTP error",
  "answer/error-no-next-step": "An error with no next step",
  "answer/text-structured-mismatch": "Text and structuredContent disagree",
  "answer/list-details": "Every row of a list in full",
};
export const adviceTitle = (rule: string) => RULES[rule] ?? rule;

interface McpAdviceGroup {
  rule: string;
  items: McpCheckAdvice[];
  /** The fix every item shares; absent when they differ. */
  fix?: string;
  /** The message every item shares; absent when they differ. */
  message?: string;
  /** True when no item says where beyond its tool, so the tools fit one wrapped line. */
  plain: boolean;
}

/** Advice one group per rule, biggest first, ties in the order the rules first appear. */
export function adviceGroups(advice: readonly McpCheckAdvice[]): McpAdviceGroup[] {
  const byRule = new Map<string, McpCheckAdvice[]>();
  for (const a of advice) {
    const items = byRule.get(a.rule);
    if (items) items.push(a);
    else byRule.set(a.rule, [a]);
  }
  const shared = (xs: string[]) => (new Set(xs).size === 1 ? xs[0] : undefined);
  return [...byRule]
    .map(([rule, items]) => {
      const fix = shared(items.map((a) => a.fix));
      const message = shared(items.map((a) => a.message));
      const plain = !!message && items.every((a) => !a.keys?.length && (a.count ?? 1) <= 1);
      return { rule, items, plain, ...(fix ? { fix } : {}), ...(message ? { message } : {}) };
    })
    .sort((a, b) => b.items.length - a.items.length);
}

/** What one item of advice adds about where, after its message: the HTTP status, or how many places without key names. */
export function adviceWhere(a: McpCheckAdvice): string {
  if (a.status !== undefined) return `HTTP ${a.status}`;
  if (!a.keys?.length && (a.count ?? 1) > 1) return placesOf(a.count);
  return "";
}

/** Why a sample call wasn't made, in plain words; a failure names its reason and status, never the server's text. */
export function refusalText(r: McpRefusedCall): string {
  switch (r.reason) {
    case "not-read-only":
      return "Not marked read-only, so never called";
    case "not-listed":
      return "Not in tools/list";
    case "arguments-too-large":
      return "Arguments over 16 KB, so never called";
    case "not-selected":
      return "Not selected";
    case "budget-exhausted":
      return "Session response byte budget exhausted";
    default:
      return r.status !== undefined
        ? `The call failed with HTTP ${r.status}`
        : `The call failed${r.error ? ` (${r.error})` : ""}`;
  }
}

/**
  Why the sample calls couldn't be made at all: the read of tools/list from this tab failed. A `network` failure is
  usually a server that doesn't let web pages call it.
*/
export function sampleFailureText(f: { reason: string; status?: number }): string {
  if (f.reason === "network")
    return "This tab couldn't reach the server. It may block requests from web pages.";
  if (f.reason === "no-calls") return "Every call exceeded the 16 KB argument limit.";
  if (f.status !== undefined) return `The server answered HTTP ${f.status}.`;
  return `The calls couldn't be made (${f.reason}).`;
}
