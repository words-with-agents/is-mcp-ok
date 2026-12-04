// What the CLI prints through readerly: it picks text for a person, CI or a pipe, the agent
// format for a coding agent, and json or jsonl when asked. `--json` stays the report's own shape.
import {
  createOut,
  failure,
  FailureError,
  type DiagnosticRecord,
  type Out,
  type Renderer,
  readerFlags,
  resolveProfile,
  withFlag,
} from "readerly";
import {
  isMcpHeaderName,
  mcpDocsUrl,
  type McpAdvice,
  type McpAnswer,
  type McpBudgetDiff,
  type McpBudgetDiffTool,
  type McpDiagnostic,
  type McpFinding,
} from "../index.ts";
import pkg from "../../package.json" with { type: "json" };

const TOOL = "is-mcp-ok";

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** One row of a budget comparison: its name, tokens before and after (a dash when absent), and the change. */
export const budgetRow = (
  name: string,
  row: Pick<McpBudgetDiffTool, "before" | "after" | "delta">,
): [string, string, string, string] => [
  `${name}${row.before === null ? " (new)" : row.after === null ? " (removed)" : ""}`,
  row.before === null ? "–" : String(row.before),
  row.after === null ? "–" : String(row.after),
  signed(row.delta),
];

/** A budget's change in tokens and, when the baseline costs anything, in percent. */
export const change = (diff: McpBudgetDiff) =>
  `${signed(diff.delta)} Claude tokens${diff.share === null ? "" : ` (${diff.share > 0 ? "+" : ""}${(diff.share * 100).toFixed(1)}%)`}`;

/**
 * `--json` prints the result itself: the report `POST /api/mcp` answers, or one of its answers.
 * A failure keeps readerly's document, so stdout holds JSON either way.
 */
function json<Result extends object>(): Renderer<Result> {
  return {
    render(run) {
      if (!run.failure) return { stdout: `${JSON.stringify(run.result, null, 2)}\n` };
      const { schema, status, error, missing, rerun } = run.failure;
      const document = {
        schema: schema ?? run.schema,
        status,
        error,
        ...(missing ? { missing } : {}),
        ...(rerun ? { rerun } : {}),
      };
      return { stdout: `${JSON.stringify(document, null, 2)}\n` };
    },
  };
}

export function startOut<Result extends object>(argv: readonly string[]): Out<Result> {
  return createOut<Result>({
    tool: TOOL,
    version: pkg.version,
    argv: redact(argv),
    renderers: { json: json<Result>() },
  });
}

/**
 * Throws the usage failure for a bad `--format` or `--max-chars`, which readerly only reports at
 * the end, so a command stops before it reads input or makes a request.
 */
export function checkReaderFlags(argv: readonly string[]) {
  resolveProfile({ tool: TOOL, argv: redact(argv) });
}

const URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//iu;

/**
 * The arguments readerly builds rerun commands from, such as `hidden: … rerun: is-mcp-ok <url>
 * --full`. A URL's path or query and a header's value can hold a token, so neither is kept.
 */
function redact(argv: readonly string[]): string[] {
  const header = (value: string) => {
    const name = value.slice(0, value.indexOf(":")).trim();
    return isMcpHeaderName(name) ? `${name}: <value>` : "<header>";
  };
  return argv.map((arg, index) => {
    if (argv[index - 1] === "--header" && !arg.startsWith("--")) return header(arg);
    if (arg.startsWith("--header=")) return `--header=${header(arg.slice("--header=".length))}`;
    if (!/[a-z][a-z\d+.-]*:\/\//iu.test(arg)) return arg;
    const flag = /^--[^=]+=/u.exec(arg)?.[0];
    return `${flag ?? ""}<url>`;
  });
}

export const isUrl = (value: string) => URL_PATTERN.test(value);

const quote = (arg: string) =>
  /^[\w@%+=:,./-]+$/u.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`;

/**
 * This run's command with `flags` added, for a `next:` line: the arguments as readerly's own rerun
 * line has them, without reader flags, with every URL and header value replaced.
 */
export function rerunWith(argv: readonly string[], flags: string) {
  const rest = readerFlags(redact(argv)).rest.map(quote);
  return withFlag([TOOL, ...rest].join(" "), flags);
}

/** A bad flag or input: exit 2, printed in the reader's format. */
export function usageError(message: string): never {
  throw new FailureError(
    failure("usage", message, { fix: `Run ${TOOL} --help for every option.` }),
  );
}

const subject = (tool: string | undefined) => tool ?? "server";

/** One Diagnostic Code on one tool: its brief as the message, the full message as why. */
export function diagnosticRecord(d: McpDiagnostic, file?: string): DiagnosticRecord {
  return {
    severity: d.severity,
    code: d.code,
    message: `${subject(d.tool)}: ${d.brief}`,
    why: d.message,
    fix: d.fix,
    docs: mcpDocsUrl(d.code),
    ...(file ? { file } : {}),
  };
}

/** What one client does with an answer, about `about`: the tool, and in a report its call. */
export function findingRecord(f: McpFinding, about: string | undefined): DiagnosticRecord {
  const at = [about, f.pointer && `at ${f.pointer}`].filter(Boolean).join(" ");
  return {
    severity: f.severity,
    code: f.rule,
    message: at ? `${at}: ${f.message}` : f.message,
    fix: f.fix,
    docs: f.source.url,
  };
}

/** Advice as info, one record per rule and fix, naming every tool or answer it applies to. */
export function adviceRecords(
  items: readonly { advice: McpAdvice; about?: string }[],
): DiagnosticRecord[] {
  const groups = new Map<string, { advice: McpAdvice; subjects: string[] }>();
  for (const { advice, about } of items) {
    const key = JSON.stringify([advice.rule, advice.message, advice.fix]);
    const group = groups.get(key) ?? { advice, subjects: [] };
    const name = about ?? subject(advice.tool);
    if (!group.subjects.includes(name)) group.subjects.push(name);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ advice, subjects }) => ({
    severity: "info",
    code: advice.rule,
    message: `${subjects.join(", ")}: ${advice.message}`,
    fix: advice.fix,
  }));
}

/** One answer's size, removable share and causes: never a value from it. */
export function answerLines(answer: McpAnswer, about: string): string[] {
  const lines = [
    `${about}${answer.isError ? ", an error" : ""}: ${plural(answer.tokens, "token")}, ${answer.removable.tokens} removable (${percent(answer.removable.share)})`,
  ];
  if (answer.causes.length)
    lines.push(
      `  causes: ${[...answer.causes]
        .sort((a, b) => b.tokens - a.tokens)
        .map(
          (cause) =>
            `${cause.cause} ${cause.tokens} (${percent(cause.share)})${cause.keys?.length ? ` in ${cause.keys.join(", ")}` : ""}`,
        )
        .join("; ")}`,
    );
  return lines;
}

/**
 * What a run read besides findings, such as the budget table, one log line each. readerly decides
 * where they go: text prints them before the verdict and leaves them out with `--quiet`, the agent
 * format cuts them first, and json keeps them only in the result.
 */
export function logSections<Result extends object>(
  out: Out<Result>,
  sections: readonly (readonly string[])[],
): void {
  for (const line of sections.flat()) out.log(line);
}

/** The reader flags readerly reads, for the help after `--json`. */
export const OUTPUT_HELP = `  --format <name>         text, agent, json or jsonl. Without it, a coding agent gets agent, a
                          compact report of at most 8,000 characters, and anyone else text; on
                          GitHub Actions, text adds an annotation for each finding in a file
  --full                  Print every finding with its docs link, past any limit
  --max-chars <n>         Cut the agent report at <n> characters instead of 8,000
  --quiet                 Leave the info findings, the budget and the answers out of text
  --verbose               Print on stderr why each output setting was picked
  --color, --no-color     Color text, or don't
`;
