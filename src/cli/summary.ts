// `--summary <file>`: the run as Markdown, appended to a file such as $GITHUB_STEP_SUMMARY or one a
// sticky pull request comment posts. It holds what the text output does, never more.
import { countsText, type DiagnosticRecord } from "readerly";
import { mcpBudgetCost, type McpBudget, type McpBudgetDiff } from "../index.ts";
import { change, plural, signed } from "./output.ts";

export const SUMMARY_ROWS = 50;
const SUMMARY_FIELD_LENGTH = 512;

export const failedSummaryMarkdown =
  "### ❌ is-mcp-ok failed\n\nNo report was generated. See the CLI output for details.\n\n";

export interface SummaryInput {
  status: "ok" | "failed";
  /** The verdict after its counts, as `out.end` gets it: `for MCP server … : 3 tools, …`. */
  verdict: string;
  records: readonly DiagnosticRecord[];
  budget: McpBudget;
  budgetDiff?: McpBudgetDiff;
  baseline?: string;
}

const SEVERITIES = ["error", "warn", "info"] as const;

/** Text from a server, such as a tool name, kept to one table cell and out of HTML. */
function cell(text: string): string {
  const capped =
    text.length > SUMMARY_FIELD_LENGTH
      ? `${text.slice(0, SUMMARY_FIELD_LENGTH - 1).toWellFormed()}…`
      : text;
  return capped
    .replace(/\s+/gu, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\\", "&#92;")
    .replaceAll("|", "\\|");
}

const table = (header: string[], align: string[], rows: string[][]) => [
  `| ${header.join(" | ")} |`,
  `| ${align.join(" | ")} |`,
  ...rows.map((row) => `| ${row.join(" | ")} |`),
];

const more = (hidden: number, what: string) =>
  hidden > 0
    ? [``, `…and ${plural(hidden, what)} more. Run is-mcp-ok locally to see them all.`]
    : [];

export function summaryMarkdown(input: SummaryInput): string {
  const counts = { error: 0, warn: 0, info: 0 };
  for (const record of input.records) counts[record.severity]++;
  const lines = [
    `### ${input.status === "ok" ? "✅" : "❌"} is-mcp-ok ${input.status === "ok" ? "passed" : "failed"}`,
    "",
    cell(`${countsText(counts)} ${input.verdict}`),
  ];

  const records = [...input.records].sort(
    (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity),
  );
  if (records.length) {
    const rows = records.slice(0, SUMMARY_ROWS).map((record) => {
      const code = cell(record.code ?? "");
      return [
        record.severity,
        record.docs ? `[${code}](${record.docs})` : `\`${code}\``,
        cell(record.message),
      ];
    });
    lines.push("", ...table(["", "Code", "Finding"], ["---", "---", "---"], rows));
    lines.push(...more(records.length - SUMMARY_ROWS, "finding"));
  }

  const { budget } = input;
  lines.push(
    "",
    `**Budget:** ${plural(mcpBudgetCost(budget), "Claude token")} before any call: ${budget.total} for the tools list, ${budget.instructions} for the instructions.`,
  );

  const diff = input.budgetDiff;
  if (diff) {
    lines.push(
      "",
      `**Budget vs \`${cell(input.baseline ?? "baseline")}\`:** ${diff.before} → ${diff.after}, ${change(diff)}`,
    );
    const count = (n: number | null) => (n === null ? "–" : String(n));
    const instructionsChanged = diff.instructions.delta !== 0;
    const rowCount = diff.tools.length + Number(instructionsChanged);
    const rows = diff.tools
      .slice(0, SUMMARY_ROWS - Number(instructionsChanged))
      .map((tool) => [
        `${cell(tool.tool)}${tool.before === null ? " (new)" : tool.after === null ? " (removed)" : ""}`,
        count(tool.before),
        count(tool.after),
        signed(tool.delta),
      ]);
    if (instructionsChanged)
      rows.unshift([
        "_instructions_",
        String(diff.instructions.before),
        String(diff.instructions.after),
        signed(diff.instructions.delta),
      ]);
    if (rows.length) {
      lines.push(
        "",
        ...table(["", "Before", "After", "Change"], ["---", "--:", "--:", "--:"], rows),
      );
      lines.push(...more(rowCount - SUMMARY_ROWS, "change"));
    }
    if (diff.unchanged) lines.push("", `${plural(diff.unchanged, "tool")} unchanged.`);
  }
  return `${lines.join("\n")}\n\n`;
}
