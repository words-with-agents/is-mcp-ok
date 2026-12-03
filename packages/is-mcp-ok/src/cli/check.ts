import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { failure, FailureError, readerFlags, type Out } from "readerly";
import {
  fetchMcpSession,
  fetchMcpToolList,
  isMcpHeaderName,
  McpAuthError,
  MCP_CLIENT_LABELS,
  McpFetchError,
  mcpDocsUrl,
  mcpEndpointLabel,
  mcpReport,
  normalizeSession,
  parseMcpEndpoint,
  type McpBudget,
  type McpClient,
  type McpRefusedCall,
  type McpSampleCall,
  type McpSession,
} from "../index.ts";
import pkg from "../../package.json" with { type: "json" };
import { McpLoginError, readWithLogin } from "./login.ts";
import {
  adviceRecords,
  answerLines,
  diagnosticRecord,
  findingRecord,
  isUrl,
  OUTPUT_HELP,
  percent,
  plural,
  logSections,
  rerunWith,
  checkReaderFlags,
  startOut,
  usageError,
} from "./output.ts";

const CLIENTS = Object.keys(MCP_CLIENT_LABELS) as McpClient[];

// The reference page, without a code's anchor.
const DOCS = mcpDocsUrl("").replace(/#.*$/u, "");

const usage = `is-mcp-ok ${pkg.version}
Checks an MCP server's tools/list against what each MCP client does with it: the tools a client
leaves out, cuts, rewrites or asks the user to confirm. Then what the list costs in Claude tokens,
advice on it, and each recorded answer: its tokens, what could be removed, and advice.

Usage: is-mcp-ok <url> [options]        Read a running server over Streamable HTTP, as a client
                                        does when it connects: initialize, then every page of
                                        tools/list
       is-mcp-ok <file> [options]       Check a tools/list or a session saved as JSON: a tools
                                        array, { tools }, { initialize, tools } or a JSON-RPC
                                        response, or { initialize, tools, calls } where each
                                        call is { name, arguments, result }
       is-mcp-ok check-result --tool <name> [--tools <file>] [--json]
                                        Check one tools/call result read as JSON from stdin;
                                        \`is-mcp-ok check-result --help\`

Options:
  --call <samples.json>   With a URL: call these tools after tools/list and check each answer, in
                          memory, saving nothing. The file holds [{ "name", "arguments" }]. Only
                          tools listed with annotations.readOnlyHint true are called; every other
                          one is named as not called, with the reason
  --login                 Sign in with OAuth in your browser when the server answers 401. The
                          token stays in this process for the one read: never printed or saved
  --header "Name: value"  Send this header with every request, repeatable, such as
                          --header "Authorization: Bearer $TOKEN". Never printed
  --client <id>           Check only this client, repeatable:
                          ${CLIENTS.join(", ")}
  --copilot-studio-standard
                          Fail on Copilot Studio's standard-harness errors when checking that client
  --max-warnings <n>      Also exit 1 when there are more than <n> warnings
  -h, --help              Print this help
  -v, --version           Print the version

Output:
  --json                  Print the result as JSON: the shape ismcpok.dev's POST /api/mcp answers
${OUTPUT_HELP}
Exit codes: 0 with no error diagnostics, no answer a client check warns on, and within any
--max-warnings limit; 1 on an error diagnostic, on an answer's client warning or error, or when
that limit is exceeded; 2 on invalid usage or file input; 3 when the server can't be read.
Diagnostic warnings alone pass by default; use --max-warnings 0 to fail on any. An answer's
client checks are warn at most, so a warning there fails the run. The budget, the advice and
each answer's causes are info and never fail a run.
Each code is explained at ${DOCS}.
`;

function fail(message: string): never {
  return usageError(message);
}

/** The server can't be read: exit 3. */
const unreadable = (message: string, fix?: string) =>
  new FailureError(failure("runtime", message, { exitCode: 3, ...(fix ? { fix } : {}) }));

const TOKEN_HINT = '--header "Authorization: Bearer $TOKEN"';

type Report = ReturnType<typeof mcpReport> & {
  source: "url" | "json";
  endpoint?: string;
  refused?: McpRefusedCall[];
};

export async function run(argv: string[]): Promise<number> {
  const out = startOut<Report>(undefined, argv);
  try {
    checkReaderFlags(argv);
    return await check(out, argv);
  } catch (error) {
    return out.fail(error);
  }
}

async function check(out: Out<Report>, argv: string[]): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: readerFlags(argv).rest,
      allowPositionals: true,
      options: {
        header: { type: "string", multiple: true },
        login: { type: "boolean" },
        call: { type: "string" },
        client: { type: "string", multiple: true },
        "copilot-studio-standard": { type: "boolean" },
        "max-warnings": { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (error) {
    fail((error as Error).message);
  }
  const { values, positionals } = args;
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  if (positionals.length !== 1)
    fail(`Expected one MCP server URL or tools/list file, got ${positionals.length}`);
  const target = positionals[0]!;

  const clients = values.client?.map((client) => {
    if (!CLIENTS.includes(client as McpClient))
      fail(`Unknown client ${client}; expected one of ${CLIENTS.join(", ")}`);
    return client as McpClient;
  });
  const standard = values["copilot-studio-standard"];
  if (standard && clients && !clients.includes("copilot-studio"))
    fail("--copilot-studio-standard requires Copilot Studio to be among the checked clients");
  const maxWarnings = values["max-warnings"];
  if (maxWarnings !== undefined && !/^\d+$/u.test(maxWarnings))
    fail(`--max-warnings takes a whole number, got ${maxWarnings}`);

  const url = isUrl(target);
  if (!url && values.header) fail("--header is sent to a server; a file has none");
  if (!url && values.login) fail("--login signs in to a server; a file has none");
  if (!url && values.call !== undefined)
    fail("--call calls a server's tools; a file records its calls in `calls`");
  const headers: Record<string, string> = {};
  for (const header of values.header ?? []) {
    const colon = header.indexOf(":");
    const name = colon === -1 ? "" : header.slice(0, colon).trim();
    if (!isMcpHeaderName(name)) fail('--header takes "Name: value" with a valid header name');
    headers[name] = header.slice(colon + 1).trim();
  }
  if (values.login && Object.keys(headers).some((name) => name.toLowerCase() === "authorization"))
    fail("--login gets its own token; drop the Authorization --header or --login");

  // Messages and output name the origin only: a path or query can hold a token.
  const endpoint = url ? mcpEndpointLabel(target) : undefined;
  let list: McpSession;
  let refused: McpRefusedCall[] | undefined;
  if (url) {
    if (!parseMcpEndpoint(target)) fail(`${endpoint} is not an http or https URL`);
    const samples = values.call === undefined ? undefined : await readSamples(values.call);
    const options = (extra: Record<string, string>) => ({
      headers: { ...headers, ...extra },
      clientInfo: { name: "is-mcp-ok", version: pkg.version },
      // No Worker's subrequest budget here, so read more pages than ismcpok.dev does.
      maxPages: 100,
    });
    const read = async (
      extra: Record<string, string> = {},
    ): Promise<{ session: McpSession; refused?: McpRefusedCall[] }> => {
      if (!samples) return { session: await fetchMcpToolList(target, options(extra)) };
      // Tools do real work, so give each call and the whole read more time than a list needs.
      return fetchMcpSession(target, {
        ...options(extra),
        calls: samples,
        timeout: 30_000,
        deadline: 120_000,
      });
    };
    try {
      ({ session: list, refused } = values.login
        ? await readWithLogin(target, read)
        : await read());
    } catch (error) {
      if (error instanceof McpLoginError) throw unreadable(error.message);
      if (error instanceof McpAuthError)
        throw unreadable(
          `Cannot sign in to ${endpoint}: ${error.message}`,
          ["no-oauth", "no-s256", "no-registration", "issuer-mismatch"].includes(error.code)
            ? `Pass a token instead with ${TOKEN_HINT}.`
            : undefined,
        );
      if (!(error instanceof McpFetchError)) throw error;
      throw unreadable(
        `Cannot read the MCP server at ${endpoint}: ${error.message}`,
        (error.status === 401 || error.status === 403) && !values.login
          ? `The server wants a token: sign in with --login, or pass one with ${TOKEN_HINT}.`
          : undefined,
      );
    }
  } else {
    let text: string;
    try {
      text = await readFile(target, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      fail(
        `Cannot read ${target}: ${code === "ENOENT" ? "no such file" : (error as Error).message}`,
      );
    }
    list = parseJson(
      text,
      (message) => fail(`${target} is not a tools/list or session: ${message}`),
      normalizeSession,
    );
  }

  const report: Report = {
    source: url ? "url" : "json",
    ...(endpoint ? { endpoint } : {}),
    ...mcpReport(list, {
      ...(clients ? { clients } : {}),
      ...(standard ? { copilotStudioStandard: true } : {}),
      ...(endpoint ? { url: endpoint } : {}),
    }),
    ...(refused ? { refused } : {}),
  };
  out.set(report);

  const file = url ? undefined : target;
  const sorted = [...report.diagnostics].sort((a, b) => a.code.localeCompare(b.code));
  for (const d of sorted) out.diagnostic(diagnosticRecord(d, file));
  for (const record of adviceRecords(report.advice.map((advice) => ({ advice }))))
    out.diagnostic(record);
  for (const answer of report.answers) {
    const about = `${answer.tool} (call ${answer.call + 1})`;
    for (const finding of answer.clientFindings) out.diagnostic(findingRecord(finding, about));
    for (const record of adviceRecords(answer.advice.map((advice) => ({ advice, about }))))
      out.diagnostic(record);
  }
  logSections(out, sections(report));
  if (report.diagnostics.length && !out.profile.full)
    out.next(rerunWith(undefined, argv, "--full"), `adds each code's link to ${DOCS}`);
  if (report.copilotStudioStandardBreaks && !standard)
    out.next(
      rerunWith(undefined, argv, "--copilot-studio-standard"),
      "fails on what breaks Copilot Studio's standard harness",
    );
  if (
    url &&
    values.call === undefined &&
    list.tools.some((tool) => tool.annotations?.readOnlyHint === true)
  )
    out.next(
      rerunWith(undefined, argv, "--call <samples.json>"),
      "calls the read-only tools in samples.json and checks their answers",
    );

  const errors = report.diagnostics.filter((d) => d.severity === "error").length;
  const warnings = report.diagnostics.filter((d) => d.severity === "warn").length;
  // An answer's client checks top out at warn, and a warning there means the client loses part of it.
  const answerFailures = report.answers.some((answer) =>
    answer.clientFindings.some((finding) => finding.severity !== "info"),
  );
  const overLimit = maxWarnings !== undefined && warnings > Number(maxWarnings);
  const name = [report.server?.name, report.server?.version].filter(Boolean).join(" ");
  return out.end({
    status: errors > 0 || answerFailures || overLimit ? "failed" : "ok",
    summary: `for ${name ? `MCP server ${name} at ` : ""}${endpoint ?? target}: ${plural(report.toolCount, "tool")}, ${plural(report.clients.length, "client")} checked${overLimit ? `, more warnings than --max-warnings ${maxWarnings}` : ""}`,
  });
}

/** What a report holds besides findings: Copilot Studio's target, the budget, the answers, the calls not made. */
function sections(report: Report): string[][] {
  const copilot: string[] = [];
  if (report.copilotStudioHarness) copilot.push("Copilot Studio target: standard harness.");
  if (report.copilotStudioStandardBreaks)
    copilot.push("Copilot Studio's standard harness can break.");
  const answers: string[] = [];
  if (report.answers.length) {
    const tokens = report.answers.reduce((sum, answer) => sum + answer.tokens, 0);
    const removable = report.answers.reduce((sum, answer) => sum + answer.removable.tokens, 0);
    answers.push(
      `answers: ${plural(report.answers.length, "call")}, ${plural(tokens, "Claude token")}, ${removable} removable (${percent(tokens ? removable / tokens : 0)})`,
    );
    for (const answer of report.answers)
      answers.push(
        ...answerLines(answer, `${answer.tool} (call ${answer.call + 1})`).map(
          (line) => `  ${line}`,
        ),
      );
  }
  const notCalled: string[] = [];
  if (report.refused?.length) {
    notCalled.push(`not called: ${plural(report.refused.length, "sample call")}`);
    for (const call of report.refused)
      notCalled.push(`  ${call.name}: ${REFUSED[call.reason](call)}`);
  }
  return [copilot, renderBudget(report.budget), answers, notCalled];
}

const REFUSED: Record<McpRefusedCall["reason"], (call: McpRefusedCall) => string> = {
  "not-listed": () => "not in tools/list",
  "not-read-only": () => "not marked read-only (annotations.readOnlyHint is not true)",
  "budget-exhausted": () => "session response byte budget exhausted",
  failed: (call) =>
    `the call failed${call.error ? ` (${call.error}${call.status ? ` ${call.status}` : ""})` : ""}`,
};

function renderBudget(budget: McpBudget): string[] {
  const lines = [
    `budget: ${plural(budget.total, "Claude token")} for the tools list at ${budget.ratio} characters a token, plus ${budget.instructions} for the instructions`,
  ];
  if (!budget.tools.length) return lines;
  const header = ["tool", "description", "input", "output", "total"];
  const rows = [...budget.tools]
    .sort((a, b) => b.total - a.total)
    .map((tool) => [
      tool.tool,
      String(tool.description),
      String(tool.inputSchema),
      String(tool.outputSchema),
      String(tool.total),
    ]);
  const widths = header.map((cell, column) =>
    Math.max(cell.length, ...rows.map((row) => row[column]!.length)),
  );
  for (const row of [header, ...rows])
    lines.push(
      `  ${row.map((cell, column) => (column ? cell.padStart(widths[column]!) : cell.padEnd(widths[column]!))).join("  ")}`.trimEnd(),
    );
  if (budget.outputSchemas)
    lines.push(
      `  output schemas: ${plural(budget.outputSchemas, "token")}, outside the total; whether clients send them to the model is unverified`,
    );
  return lines;
}

/**
 * Parses JSON input and normalizes it, reporting a failure through `onError` without quoting the
 * input: JSON.parse's own message holds a slice of it, and a server's error text can be private.
 */
export function parseJson<T>(
  text: string,
  onError: (message: string) => never,
  normalize: (input: unknown) => T,
): T {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    onError("not valid JSON");
  }
  try {
    return normalize(input);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    onError(error.message);
  }
}

/** `--call`'s samples file: `[{ name, arguments? }]`. Errors name an entry, never its values. */
async function readSamples(path: string): Promise<McpSampleCall[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    fail(`Cannot read ${path}: ${code === "ENOENT" ? "no such file" : "not readable"}`);
  }
  return parseJson(
    text,
    (message) => fail(`--call ${path}: ${message}`),
    (input) => {
      if (!Array.isArray(input)) throw new TypeError("expected an array of { name, arguments }");
      return input.map((call: unknown, index) => {
        if (!isObject(call) || typeof call.name !== "string")
          throw new TypeError(`entry ${index} needs a string \`name\``);
        if (call.arguments !== undefined && !isObject(call.arguments))
          throw new TypeError(`entry ${index}'s \`arguments\` must be an object`);
        return {
          name: call.name,
          ...(call.arguments === undefined ? {} : { arguments: call.arguments }),
        };
      });
    },
  );
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
