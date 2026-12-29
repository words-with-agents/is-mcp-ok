import { appendFile, readFile, stat, writeFile } from "node:fs/promises";
import { text as readStream } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { failure, FailureError, readerFlags, type DiagnosticRecord, type Out } from "readerly";
import pkg from "../../package.json" with { type: "json" };
import { isMcpClient, MCP_CLIENTS } from "../clients-list.ts";
import { isMcpHeaderName, mcpEndpointLabel, parseMcpEndpoint } from "../endpoint.ts";
import type { McpRefusedCall, McpSampleCall } from "../fetch.ts";
import { checkMcpSession, normalizeToolResult } from "../input.ts";
import { isRecord } from "../json.ts";
import type { McpReport } from "../report.ts";
import { MCP_SESSION_LINK_MAX } from "../session-link-limit.ts";
import type { McpAnswer, McpBudget, McpBudgetDiff, McpClient, McpSession } from "../types.ts";
import { errorCode, errorMessage } from "./error.ts";
import {
  adviceRecords,
  answerLines,
  budgetRow,
  change,
  diagnosticRecord,
  findingRecord,
  isUrl,
  percent,
  plural,
  quote,
  logSections,
  rerunWith,
  checkReaderFlags,
  startOut,
  usageError as fail,
} from "./output.ts";
import type { SummaryInput } from "./summary.ts";
import { DOCS, usage } from "./usage.ts";

/** The server can't be read: exit 3. */
const unreadable = (message: string, fix?: string) =>
  new FailureError(failure("runtime", message, { exitCode: 3, ...(fix ? { fix } : {}) }));

const TOKEN_HINT = '--header "Authorization: Bearer $TOKEN"';

type Values = ReturnType<typeof parseCheckArgs>["values"];

type Report = McpReport & {
  source: "url" | "json";
  endpoint?: string;
  refused?: McpRefusedCall[];
  budgetDiff?: McpBudgetDiff;
};

const CLOSE_GRACE_MS = 1_000;

export async function run(argv: string[]): Promise<number> {
  let out = startOut<Report | McpAnswer>(argv);
  const closing = new AbortController();
  try {
    checkReaderFlags(argv);
    const discovered = argv.length ? undefined : await firstRunTarget();
    if (discovered) out = startOut<Report | McpAnswer>([discovered]);
    return await check(out, argv, closing.signal, discovered);
  } catch (error) {
    return out.fail(error);
  } finally {
    // A server that never answers the session's DELETE must not hold the exit for its whole timeout. Unref'd, so an
    // answered one ends the process at once.
    setTimeout(() => closing.abort(), CLOSE_GRACE_MS).unref();
  }
}

function parseCheckArgs(argv: string[]) {
  try {
    return parseArgs({
      args: readerFlags(argv).rest,
      allowPositionals: true,
      options: {
        header: { type: "string", multiple: true },
        login: { type: "boolean" },
        call: { type: "string" },
        client: { type: "string", multiple: true },
        "copilot-studio-standard": { type: "boolean" },
        "max-warnings": { type: "string" },
        save: { type: "string" },
        baseline: { type: "string" },
        "max-increase": { type: "string" },
        "max-tokens": { type: "string" },
        summary: { type: "string" },
        tool: { type: "string" },
        tools: { type: "string" },
        web: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (error) {
    fail(errorMessage(error));
  }
}

async function writeText(path: string, text: string, append = false): Promise<void> {
  try {
    await (append ? appendFile : writeFile)(path, text);
  } catch (error) {
    fail(`Cannot write ${path}: ${errorCode(error) ?? "not writable"}`);
  }
}

const appendSummary = (path: string, markdown: string) => writeText(path, `\n\n${markdown}`, true);

async function check(
  out: Out<Report | McpAnswer>,
  argv: string[],
  closeSignal: AbortSignal,
  discovered?: string,
): Promise<number> {
  const { values, positionals } = parseCheckArgs(argv);
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }
  if (values.tool !== undefined)
    return out.end(await checkResult(out, values, positionals, argv, values.tool));
  if (values.tools !== undefined) fail("--tools goes with --tool, to check one tools/call result");
  if (values.web) return printLink(values, positionals, closeSignal);
  if (discovered) positionals.push(discovered);
  const { status, verdict, markdown } = await checkReport(
    out,
    values,
    positionals,
    argv,
    closeSignal,
  ).catch(async (error: unknown) => {
    if (values.summary !== undefined) {
      // The run already failed; a summary that can't be written must not hide that error.
      const { failedSummaryMarkdown } = await import("./summary.ts");
      await appendSummary(values.summary, failedSummaryMarkdown).catch(() => undefined);
    }
    throw error;
  });
  if (values.summary !== undefined && markdown !== undefined)
    await appendSummary(values.summary, markdown);
  return out.end({ status, summary: verdict });
}

const SAVED_LIST_EXAMPLE = "tools-list.json";

async function isFirstRunFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    fail(`Cannot read ${file}.`, "Check its permissions and run npx is-mcp-ok again.");
  }
}

async function firstRunTarget(): Promise<string> {
  for (const file of ["tools.json", SAVED_LIST_EXAMPLE]) {
    if (await isFirstRunFile(file)) return file;
  }

  const config = (await isFirstRunFile(".mcp.json"))
    ? await readFile(".mcp.json", "utf8").catch((error: unknown) => {
        if (errorCode(error) === "ENOENT") return undefined;
        fail(
          "Cannot read .mcp.json.",
          `Run npx is-mcp-ok ${SAVED_LIST_EXAMPLE} with a saved tools/list file.`,
        );
      })
    : undefined;
  const commands: string[] = [];
  if (config !== undefined) {
    const parsed: unknown = parseInput(
      config,
      () => fail(".mcp.json is not valid JSON.", "Fix the file and run npx is-mcp-ok again."),
      (input) => input,
    );
    if (isRecord(parsed) && isRecord(parsed.mcpServers)) {
      for (const server of Object.values(parsed.mcpServers)) {
        if (!isRecord(server) || typeof server.url !== "string" || server.headers) continue;
        const url = parseMcpEndpoint(server.url);
        if (!url || url.username || url.password || url.search || url.hash) continue;
        if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) continue;
        // Even loopback servers can use a secret path as a credential.
        const target = ["/", "/mcp", "/mcp/", "/sse", "/sse/"].includes(url.pathname)
          ? url.href
          : `${url.origin}/<path-from-.mcp.json>`;
        commands.push(`npx is-mcp-ok ${quote(target)}`);
      }
    }
  }
  if (commands.length)
    fail(
      "Choose an MCP server from .mcp.json.",
      `Run ${commands.map((command) => `\`${command}\``).join(" or ")}.`,
    );
  fail(
    "Pass an MCP server URL or a saved tools/list JSON file.",
    `Save a tools/list response as ${SAVED_LIST_EXAMPLE} and run \`npx is-mcp-ok ${SAVED_LIST_EXAMPLE}\`.`,
  );
}

const PAGE_GRACE_MS = 2_000;

async function checkReport(
  out: Out<Report | McpAnswer>,
  values: Values,
  positionals: string[],
  argv: string[],
  closeSignal: AbortSignal,
) {
  const [target] = positionals;
  if (positionals.length !== 1 || target === undefined)
    fail(`Expected one MCP server URL or tools/list file, got ${positionals.length}`);

  const rerunArgs = argv.length ? argv : [target];
  const clients = parseClients(values.client);
  const standard = values["copilot-studio-standard"];
  if (standard && clients && !clients.includes("copilot-studio"))
    fail("--copilot-studio-standard requires Copilot Studio to be among the checked clients");
  const maxWarnings = values["max-warnings"];
  if (maxWarnings !== undefined && !/^\d+$/u.test(maxWarnings))
    fail(`--max-warnings takes a whole number, got ${maxWarnings}`);
  const maxTokens = values["max-tokens"];
  if (maxTokens !== undefined && !/^\d+$/u.test(maxTokens))
    fail(`--max-tokens takes a whole number, got ${maxTokens}`);
  const maxIncrease = values["max-increase"];
  if (maxIncrease !== undefined && !/^\d+(?:\.\d+)?%?$/u.test(maxIncrease))
    fail(
      `--max-increase takes a number of tokens or a percentage, such as 200 or 5%, got ${maxIncrease}`,
    );
  if (maxIncrease !== undefined && values.baseline === undefined)
    fail("--max-increase compares with a baseline; add --baseline <file>");

  const url = isUrl(target);
  if (!url && values.header) fail("--header is sent to a server; a file has none");
  if (!url && values.login) fail("--login signs in to a server; a file has none");
  if (!url && values.call !== undefined)
    fail("--call calls a server's tools; a file records its calls in `calls`");
  if (!url && values.save !== undefined)
    fail("--save writes what it reads from a server; a file is saved already");
  const headers = parseHeaders(values);

  // Read before the server, so a missing baseline stops the run before any request.
  const baseline =
    values.baseline === undefined
      ? undefined
      : { file: values.baseline, session: await readSession(values.baseline, "--baseline") };

  // Messages and output name the origin only: a path or query can hold a token.
  const endpoint = url ? mcpEndpointLabel(target) : undefined;
  // Alongside the read, so the page costs no extra round trip, but after its first request: Node 26
  // holds a second request to a new host until the first one's connection is open.
  const pageCheck = new AbortController();
  const reading = Promise.withResolvers<void>();
  const page = url
    ? reading.promise
        .then(() => import("../browser-check.ts"))
        .then(({ checkMcpBrowser }) => checkMcpBrowser(target, { signal: pageCheck.signal }))
    : undefined;
  const { session: list, refused } =
    endpoint === undefined
      ? { session: await readSession(target, undefined, argv.length === 0), refused: undefined }
      : await readServer(target, endpoint, headers, values, closeSignal, reading.resolve).catch(
          (error: unknown) => {
            pageCheck.abort();
            throw error;
          },
        );
  // A finished report waits this much longer for the page, then goes without its advice.
  const pageGrace = setTimeout(() => pageCheck.abort(), PAGE_GRACE_MS);
  if (values.save !== undefined) {
    const saved = {
      ...(list.initialize ? { initialize: list.initialize } : {}),
      tools: list.tools,
    };
    await writeText(values.save, `${JSON.stringify(saved, null, 2)}\n`);
  }

  const [{ mcpReport }, { mcpBudget, mcpBudgetCost, mcpBudgetDiff }] = await Promise.all([
    import("../report.ts"),
    import("../budget.ts"),
  ]);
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
  if (page) report.advice.push(...(await page));
  clearTimeout(pageGrace);
  if (baseline)
    report.budgetDiff = mcpBudgetDiff(
      mcpBudget(baseline.session, report.budget.ratio),
      report.budget,
    );
  out.set(report);

  const file = url ? undefined : target;
  const sorted = [...report.diagnostics].sort((a, b) => a.code.localeCompare(b.code));
  const records: DiagnosticRecord[] = [
    ...sorted.map((d) => diagnosticRecord(d, file)),
    ...adviceRecords(report.advice.map((advice) => ({ advice }))),
  ];
  for (const answer of report.answers) {
    const about = `${answer.tool} (call ${answer.call + 1})`;
    records.push(...answer.clientFindings.map((finding) => findingRecord(finding, about)));
    records.push(...adviceRecords(answer.advice.map((advice) => ({ advice, about }))));
  }
  for (const record of records) out.diagnostic(record);
  logSections(out, [
    ...sections(report),
    baseline && report.budgetDiff ? renderBudgetDiff(report.budgetDiff, baseline.file) : [],
  ]);
  if (report.diagnostics.length && !out.profile.full)
    out.next(rerunWith(rerunArgs, "--full"), `adds each code's link to ${DOCS}`);
  if (report.copilotStudioStandardBreaks && !standard)
    out.next(
      rerunWith(rerunArgs, "--copilot-studio-standard"),
      "fails on what breaks Copilot Studio's standard harness",
    );
  if (
    url &&
    values.call === undefined &&
    list.tools.some((tool) => tool.annotations?.readOnlyHint === true)
  )
    out.next(
      rerunWith(rerunArgs, "--call <samples.json>"),
      "calls the read-only tools in samples.json and checks their answers",
    );
  if (!url && list.calls?.length)
    out.next(rerunWith([target], "--web"), "prints a link that opens this report on ismcpok.dev");

  const errors = report.diagnostics.filter((d) => d.severity === "error").length;
  const warnings = report.diagnostics.filter((d) => d.severity === "warn").length;
  const answerFailures = report.answers.some(answerFails);
  const overLimit = maxWarnings !== undefined && warnings > Number(maxWarnings);
  const cost = mcpBudgetCost(report.budget);
  const overTokens = maxTokens !== undefined && cost > Number(maxTokens);
  const diff = report.budgetDiff;
  const increaseLimit = maxIncrease?.replace(/%$/u, "");
  const overIncrease =
    diff &&
    increaseLimit !== undefined &&
    (maxIncrease?.endsWith("%")
      ? overPercentIncrease(diff, increaseLimit)
      : diff.delta > Number(increaseLimit));
  const name = [report.server?.name, report.server?.version].filter(Boolean).join(" ");
  const over = [
    overLimit && `more warnings than --max-warnings ${maxWarnings}`,
    overTokens && `budget ${cost} Claude tokens, over --max-tokens ${maxTokens}`,
    overIncrease && `budget ${change(diff)}, over --max-increase ${maxIncrease}`,
  ].filter(Boolean);
  const status: SummaryInput["status"] =
    errors > 0 || answerFailures || over.length ? "failed" : "ok";
  const verdict = `for ${name ? `MCP server ${name} at ` : ""}${endpoint ?? target}: ${plural(report.toolCount, "tool")}, ${plural(report.clients.length, "client")} checked${over.map((reason) => `, ${reason}`).join("")}`;
  const markdown =
    values.summary === undefined
      ? undefined
      : (await import("./summary.ts")).summaryMarkdown({
          status,
          verdict,
          records,
          budget: report.budget,
          ...(diff && baseline ? { budgetDiff: diff, baseline: baseline.file } : {}),
        });
  return { status, verdict, markdown };
}

/** The `--header "Name: value"` pairs, by name. */
function parseHeaders(values: Values): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const header of values.header ?? []) {
    const colon = header.indexOf(":");
    const name = colon === -1 ? "" : header.slice(0, colon).trim();
    if (!isMcpHeaderName(name)) fail('--header takes "Name: value" with a valid header name');
    headers[name] = header.slice(colon + 1).trim();
  }
  if (values.login && Object.keys(headers).some((name) => name.toLowerCase() === "authorization"))
    fail("--login gets its own token; drop the Authorization --header or --login");
  return headers;
}

/**
 * Reads the server at `target`, signing in first with `--login` and calling the `--call` samples.
 * A failure is exit 3, its message naming the server by `endpoint`, its origin. `onSent` runs once
 * the first request is on its way.
 */
async function readServer(
  target: string,
  endpoint: string,
  headers: Record<string, string>,
  values: Values,
  closeSignal: AbortSignal,
  onSent?: () => void,
): Promise<{ session: McpSession; refused?: McpRefusedCall[] }> {
  if (!parseMcpEndpoint(target)) fail(`${endpoint} is not an http or https URL`);
  const samples = values.call === undefined ? undefined : await readSamples(values.call);
  const { fetchMcpSession, fetchMcpToolList, McpFetchError } = await import("../fetch.ts");
  const options = (extra: Record<string, string>) => ({
    headers: { ...headers, ...extra },
    clientInfo: { name: "is-mcp-ok", version: pkg.version },
    // No Worker's subrequest budget here, so read more pages than ismcpok.dev does.
    maxPages: 100,
    // Print without waiting; the pending DELETE keeps the process alive until it settles or `run` stops it.
    waitUntil: () => {},
    signal: closeSignal,
  });
  const read = async (extra: Record<string, string> = {}) => {
    const result = samples
      ? // Tools do real work, so give each call and the whole read more time than a list needs.
        fetchMcpSession(target, {
          ...options(extra),
          calls: samples,
          timeout: 30_000,
          deadline: 120_000,
        })
      : fetchMcpToolList(target, options(extra)).then((session) => ({ session }));
    onSent?.();
    return result;
  };
  try {
    if (!values.login) return await read();
    const { readWithLogin } = await import("./login.ts");
    return await readWithLogin(target, read);
  } catch (error) {
    if (values.login) {
      const [{ McpLoginError }, { McpAuthError }] = await Promise.all([
        import("./login.ts"),
        import("../oauth.ts"),
      ]);
      if (error instanceof McpLoginError) throw unreadable(error.message);
      if (error instanceof McpAuthError)
        throw unreadable(
          `Cannot sign in to ${endpoint}: ${error.message}`,
          ["no-oauth", "no-s256", "no-registration", "issuer-mismatch"].includes(error.code)
            ? `Pass a token instead with ${TOKEN_HINT}.`
            : undefined,
        );
    }
    if (!(error instanceof McpFetchError)) throw error;
    throw unreadable(
      `Cannot read the MCP server at ${endpoint}: ${error.message}`,
      (error.status === 401 || error.status === 403) && !values.login
        ? `The server wants a token: sign in with --login, or pass one with ${TOKEN_HINT}.`
        : undefined,
    );
  }
}

/** What `--tool` leaves no meaning for: each reads a server or a tools/list. */
const LIST_FLAGS = [
  "header",
  "login",
  "call",
  "copilot-studio-standard",
  "max-warnings",
  "save",
  "baseline",
  "max-increase",
  "max-tokens",
  "summary",
  "web",
] as const;

/** `is-mcp-ok <file | -> --tool <name>`: one tools/call result, checked as one of a report's answers. */
async function checkResult(
  out: Out<Report | McpAnswer>,
  values: Values,
  positionals: string[],
  argv: string[],
  name: string,
) {
  if (!name) fail("--tool names the tool that answered");
  const flag = LIST_FLAGS.find((flag) => values[flag] !== undefined);
  if (flag) fail(`--${flag} checks a server or a tools/list; --tool checks one tools/call result`);
  const [source] = positionals;
  if (positionals.length !== 1 || source === undefined)
    fail(`Expected one tools/call result file, or - for stdin, got ${positionals.length}`);
  if (isUrl(source)) fail("--tool checks a saved tools/call result: pass its file, or - for stdin");
  const clients = parseClients(values.client);

  const tools =
    values.tools === undefined ? undefined : (await readSession(values.tools, "--tools")).tools;
  const tool = tools?.find((entry) => entry.name === name);
  let text: string;
  if (source === "-") {
    if (process.stdin.isTTY) fail("Pipe one tools/call result as JSON on stdin");
    text = await readStream(process.stdin);
  } else {
    text = await readInputFile(source);
  }
  const result = parseInput(
    text,
    (message) =>
      fail(`${source === "-" ? "stdin" : source} is not a tools/call result: ${message}`),
    normalizeToolResult,
  );
  const { checkMcpAnswer } = await import("../answer.ts");
  const answer = checkMcpAnswer(
    { name, result },
    tools ? { ...(tool ? { tool } : {}), tools } : {},
    clients ? { clients } : {},
  );
  out.set(answer);
  const records = [
    ...answer.clientFindings.map((finding) => findingRecord(finding, name)),
    ...adviceRecords(answer.advice.map((advice) => ({ advice, about: name }))),
  ];
  for (const record of records)
    out.diagnostic(source === "-" ? record : { ...record, file: source });
  logSections(out, [
    answerLines(answer, name),
    tools && !tool ? [`${name} is not in ${values.tools}.`] : [],
  ]);
  if (!tools)
    out.next(rerunWith(argv, "--tools <tools.json>"), "adds the checks that need the tools list");
  return {
    status: answerFails(answer) ? ("failed" as const) : ("ok" as const),
    summary: `for the answer of ${name}${tools ? "" : ", checked without the tools list"}`,
  };
}

/** An answer's client checks top out at warn, and a warning means the client loses part of it. */
const answerFails = (answer: McpAnswer) =>
  answer.clientFindings.some((finding) => finding.severity !== "info");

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
  for (const line of textTable(header, rows)) lines.push(line);
  if (budget.outputSchemas)
    lines.push(
      `  output schemas: ${plural(budget.outputSchemas, "token")}, outside the total; whether clients send them to the model is unverified`,
    );
  return lines;
}

/** Indented rows with the first column left-aligned and the counts after it right-aligned. */
function textTable(header: string[], rows: string[][]): string[] {
  // Not a spread, here and where the lines are added: a server can list more tools than a call takes arguments.
  const widths = header.map((cell, column) =>
    rows.reduce((width, row) => Math.max(width, row[column]!.length), cell.length),
  );
  return [header, ...rows].map((row) =>
    `  ${row.map((cell, column) => (column ? cell.padStart(widths[column]!) : cell.padEnd(widths[column]!))).join("  ")}`.trimEnd(),
  );
}

/** Compare the exact decimal limit against the token counts, not the floating-point share. */
function overPercentIncrease(diff: McpBudgetDiff, limit: string): boolean {
  if (diff.delta <= 0) return false;
  if (diff.before === 0) return true;
  const [whole, fraction = ""] = limit.split(".");
  const scale = 10n ** BigInt(fraction.length);
  return BigInt(diff.delta) * 100n * scale > BigInt(diff.before) * BigInt(`${whole}${fraction}`);
}

function renderBudgetDiff(diff: McpBudgetDiff, baseline: string): string[] {
  const lines = [`budget vs ${baseline}: ${diff.before} → ${diff.after}, ${change(diff)}`];
  const rows = diff.tools.map((tool) => budgetRow(tool.tool, tool));
  if (diff.instructions.delta) rows.push(budgetRow("instructions", diff.instructions));
  if (rows.length)
    for (const line of textTable(["", "before", "after", "change"], rows)) lines.push(line);
  if (diff.unchanged) lines.push(`  ${plural(diff.unchanged, "tool")} unchanged`);
  if (
    diff.delta !==
    diff.instructions.delta + diff.tools.reduce((sum, tool) => sum + tool.delta, 0)
  )
    lines.push("  Tool rows round separately; they may not add up to the total change.");
  return lines;
}

/** A tools/list or session file, as `is-mcp-ok <file>` reads it. */
async function readSession(path: string, flag?: string, discovered = false): Promise<McpSession> {
  const named = flag ? `${flag} ${path}` : path;
  const invalid = (message: string): never =>
    fail(
      `${named} is not a tools/list or session: ${message}`,
      discovered ? `Fix the file and run npx is-mcp-ok ${path}.` : undefined,
    );
  const checked = parseInput(await readInputFile(path, named), invalid, checkMcpSession);
  if (!checked.ok) return invalid(checked.errors.join(" "));
  return checked.session;
}

/**
  `--web`: the session as a link to ismcpok.dev, from a file or from a server read with `--call`. It prints the link
  alone on stdout, so an agent can hand it on, and never opens a browser.
*/
async function printLink(
  values: Values,
  positionals: string[],
  closeSignal: AbortSignal,
): Promise<number> {
  const [target] = positionals;
  if (positionals.length !== 1 || target === undefined)
    fail(`Expected one session file, or a URL with --call, got ${positionals.length}`);
  for (const flag of [
    "client",
    "copilot-studio-standard",
    "save",
    "baseline",
    "summary",
    "max-increase",
    "max-tokens",
    "max-warnings",
  ] as const)
    if (values[flag] !== undefined) fail(`--web prints a link, not a report; drop --${flag}`);
  const url = isUrl(target);
  if (url && values.call === undefined)
    fail("--web links a session with answers: add --call <samples.json>, or pass a session file");
  if (!url && (values.header || values.login || values.call !== undefined))
    fail("--header, --login and --call read a server; a file has its session already");
  const session = url
    ? (
        await readServer(
          target,
          mcpEndpointLabel(target),
          parseHeaders(values),
          values,
          closeSignal,
        )
      ).session
    : await readSession(target);
  const { MCP_SESSION_PAGE, mcpSessionLink } = await import("../session-link.ts");
  const made = await mcpSessionLink(session);
  if ("link" in made) {
    process.stdout.write(`${made.link}\n`);
    process.stderr.write(
      "The link holds the server's answers. Share it only with people who may see them.\n",
    );
    return 0;
  }
  if ("tooLargeBytes" in made) {
    process.stdout.write(
      "The session is too large for a browser link or file drop. Run the same command with --json instead.\n",
    );
    return 0;
  }
  const instead = url
    ? `Run the same command with --json instead.`
    : `Open ${MCP_SESSION_PAGE} and drop ${target} onto the page, or run is-mcp-ok ${target} --json.`;
  process.stdout.write(
    `The session is too long for a link: ${made.tooLong} characters, over ${MCP_SESSION_LINK_MAX}. ${instead}\n`,
  );
  return 0;
}

async function readInputFile(path: string, named = path, unreadable?: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    const message =
      errorCode(error) === "ENOENT" ? "no such file" : (unreadable ?? errorMessage(error));
    fail(`Cannot read ${named}: ${message}`);
  }
}

function parseClients(ids: string[] | undefined): McpClient[] | undefined {
  return ids?.map((id) => {
    if (!isMcpClient(id)) fail(`Unknown client ${id}; expected one of ${MCP_CLIENTS.join(", ")}`);
    return id;
  });
}

/**
 * Parses JSON input and normalizes it, reporting a failure through `onError` without quoting the
 * input: JSON.parse's own message holds a slice of it, and a server's error text can be private.
 */
function parseInput<T>(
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
  return parseInput(
    await readInputFile(path, path, "not readable"),
    (message) => fail(`--call ${path}: ${message}`),
    (input) => {
      if (!Array.isArray(input)) throw new TypeError("expected an array of { name, arguments }");
      return input.map((call: unknown, index) => {
        if (!isRecord(call) || typeof call.name !== "string")
          throw new TypeError(`entry ${index} needs a string \`name\``);
        if (call.arguments !== undefined && !isRecord(call.arguments))
          throw new TypeError(`entry ${index}'s \`arguments\` must be an object`);
        return {
          name: call.name,
          ...(call.arguments === undefined ? {} : { arguments: call.arguments }),
        };
      });
    },
  );
}
