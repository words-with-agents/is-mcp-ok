import { answerChars } from "./answers/answer.ts";
import { answerCauses } from "./answers/causes.ts";
import { answerDetailsAdvice } from "./answers/details.ts";
import { answerErrorAdvice } from "./answers/errors.ts";
import { answerMismatchAdvice } from "./answers/mismatch.ts";
import { mcpBudget } from "./budget.ts";
import { listAdvice } from "./list-rules.ts";
import { checkMcpToolResult } from "./result.ts";
import { worse } from "./severity.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "./tokens.ts";
import { checkMcpToolList, MCP_CLIENT_LABELS, MCP_CLIENTS } from "./tool-list.ts";
import type {
  McpAdvice,
  McpAnswer,
  McpAnswerContext,
  McpBudget,
  McpCall,
  McpClient,
  McpCode,
  McpDiagnostic,
  McpFinding,
  McpSession,
} from "./types.ts";

export type McpCellStatus = "ok" | McpFinding["severity"];

/** What one client does to one tool, or to the server as a whole. */
export interface McpMatrixCell {
  status: McpCellStatus;
  codes: McpCode[];
}

/**
 * `checkMcpToolList`'s diagnostics for one server, with the server, its size and a client-by-tool
 * matrix, then loadsheet's own advice: the token budget, the `list/*` rules and each call's answer.
 */
export interface McpReport {
  /** The server's `initialize` result, when the list had one. */
  server?: { name?: string; version?: string; protocolVersion?: string };
  toolCount: number;
  clients: { id: McpClient; label: string }[];
  diagnostics: McpDiagnostic[];
  /** The targeted harness, when Copilot Studio was explicitly scoped to the standard harness. */
  copilotStudioHarness?: "standard";
  /** An unscoped report found a break specific to Copilot Studio's standard harness. */
  copilotStudioStandardBreaks?: true;
  /** Per client: what happens to the server as a whole (instructions, tool count), then to each tool, in list order. */
  matrix: {
    server: Record<string, McpMatrixCell>;
    tools: { tool: string; clients: Record<string, McpMatrixCell> }[];
  };
  /** What `initialize` and `tools/list` cost in Claude tokens. */
  budget: McpBudget;
  /** The `list/*` rules' advice on the tools list. */
  advice: McpAdvice[];
  /** One per entry of the session's `calls`, in order; empty without calls. */
  answers: McpAnswer[];
}

export interface McpReportOptions {
  /** The clients to check. @default every client */
  clients?: McpClient[];
  /** Check Copilot Studio specifically on its standard harness. */
  copilotStudioStandard?: boolean;
  /** The client-configured server alias used to prefix tool names. */
  serverName?: string;
  /** The endpoint the list was read from, which the diagnostics' messages name. */
  url?: string;
}

/**
 * Checks a server's `tools/list`, and each recorded call's answer when the session has calls, and
 * lays the result out per client: what ismcpok.dev and `is-mcp-ok` print.
 */
export function mcpReport(list: McpSession, options: McpReportOptions = {}): McpReport {
  const diagnostics = checkMcpToolList(list, {
    ...(options.clients ? { clients: options.clients } : {}),
    ...(options.serverName ? { serverName: options.serverName } : {}),
    ...(options.copilotStudioStandard ? { copilotStudioStandard: true } : {}),
    ...(options.url ? { url: options.url } : {}),
  });
  const ids = options.clients ?? MCP_CLIENTS;
  const standard = options.copilotStudioStandard && ids.includes("copilot-studio");
  const standardBreaks =
    !standard &&
    diagnostics.some((diagnostic) =>
      diagnostic.findings.some((finding) => finding.standardHarnessSeverity === "error"),
    );
  const row = () => {
    const cells: Record<string, McpMatrixCell> = {};
    for (const id of ids) cells[id] = { status: "ok", codes: [] };
    return cells;
  };
  const server = row();
  const tools = new Map(list.tools.map((tool) => [tool.name, row()]));
  const byName = new Map(list.tools.map((tool) => [tool.name, tool]));
  for (const diagnostic of diagnostics) {
    const cells = diagnostic.tool === undefined ? server : tools.get(diagnostic.tool);
    if (!cells) continue;
    for (const finding of backing(diagnostic))
      mark(cells[finding.client], diagnostic.code, finding.severity);
  }
  const info = list.initialize;
  const serverInfo = {
    ...(typeof info?.serverInfo?.name === "string" ? { name: info.serverInfo.name } : {}),
    ...(typeof info?.serverInfo?.version === "string" ? { version: info.serverInfo.version } : {}),
    ...(typeof info?.protocolVersion === "string" ? { protocolVersion: info.protocolVersion } : {}),
  };
  return {
    ...(Object.keys(serverInfo).length ? { server: serverInfo } : {}),
    toolCount: list.tools.length,
    clients: ids.map((id) => ({ id, label: MCP_CLIENT_LABELS[id] })),
    diagnostics,
    ...(standard ? { copilotStudioHarness: "standard" } : {}),
    ...(standardBreaks ? { copilotStudioStandardBreaks: true } : {}),
    matrix: { server, tools: [...tools].map(([tool, cells]) => ({ tool, clients: cells })) },
    budget: mcpBudget(list),
    advice: listAdvice(list),
    answers: (list.calls ?? []).map((call, index) => {
      const tool = byName.get(call.name);
      return checkMcpAnswer(
        call,
        { ...(tool ? { tool } : {}), tools: list.tools },
        { index, ...(options.clients ? { clients: options.clients } : {}) },
      );
    }),
  };
}

type Counts = Record<"error" | "warn" | "info", number>;

/** A report's counts for clients to read: no tool name, URL, argument or answer value. */
export interface McpClientSummary {
  /** Distinct tool names, the same unit used for call coverage and client counts. */
  toolCount: number;
  /** Tools with at least one recorded call, and tools whose answers were never measured. */
  calls: { sampled: number; untested: number };
  /** Findings no client limit backs, such as MCP0010: the tools and codes, never against a client. */
  protocol: { tools: number; codes: McpCode[] };
  clients: {
    id: McpClient;
    label: string;
    /** The worst of the server, tool and answer findings the report holds for this client. */
    status: McpCellStatus;
    /** Tools by the status of their cell; tools at `ok` are not counted. */
    tools: Counts;
    /** Calls by their worst finding for this client; calls without one are not counted. */
    answers: Counts;
    codes: McpCode[];
  }[];
}

/**
 * Projects a report to counts per client. `matrix` stays the per-tool evidence; this adds what it
 * can't show: protocol-level findings apart from clients, and which tools have a measured answer.
 */
export function mcpClientSummary(report: McpReport): McpClientSummary {
  const sampled = new Set(report.answers.map((answer) => answer.tool));
  const unbacked = report.diagnostics.filter((diagnostic) => diagnostic.findings.length === 0);
  return {
    toolCount: report.matrix.tools.length,
    calls: {
      sampled: report.matrix.tools.filter((row) => sampled.has(row.tool)).length,
      untested: report.matrix.tools.filter((row) => !sampled.has(row.tool)).length,
    },
    protocol: {
      tools: new Set(unbacked.map((diagnostic) => diagnostic.tool)).size,
      codes: [...new Set(unbacked.map((diagnostic) => diagnostic.code))],
    },
    clients: report.clients.map(({ id, label }) => {
      const toolCells = report.matrix.tools.flatMap((row) => row.clients[id] ?? []);
      const serverCell = report.matrix.server[id];
      const cells = serverCell ? [...toolCells, serverCell] : toolCells;
      const tools: Counts = { error: 0, warn: 0, info: 0 };
      const answers: Counts = { error: 0, warn: 0, info: 0 };
      let status: McpCellStatus = "ok";
      for (const cell of toolCells) if (cell.status !== "ok") tools[cell.status]++;
      for (const cell of cells) status = worse(status, cell.status);
      for (const answer of report.answers) {
        let worst: McpCellStatus = "ok";
        for (const finding of answer.clientFindings)
          if (finding.client === id) worst = worse(worst, finding.severity);
        if (worst === "ok") continue;
        answers[worst]++;
        status = worse(status, worst);
      }
      return {
        id,
        label,
        status,
        tools,
        answers,
        codes: [...new Set(cells.flatMap((cell) => cell.codes))],
      };
    }),
  };
}

export interface CheckMcpAnswerOptions {
  /** The call's index in its session's `calls`. @default 0 */
  index?: number;
  /** The clients to check the result against. @default every client */
  clients?: readonly McpClient[];
}

/**
 * Checks one call's answer: its size, its causes, the `answer/*` advice and what each client does
 * with it. `mcpReport` runs it on each call of a session; without `context.tools`, the rules that
 * need the tools list, such as the UUID cause, are skipped.
 */
export function checkMcpAnswer(
  call: McpCall,
  context: McpAnswerContext = {},
  { index = 0, clients }: CheckMcpAnswerOptions = {},
): McpAnswer {
  const chars = answerChars(call.result);
  const tokens = claudeTokens(chars, MCP_CHARS_PER_TOKEN.answer);
  const { causes, removable } = answerCauses(call, context);
  return {
    tool: call.name,
    call: index,
    isError: call.result.isError === true,
    chars,
    tokens,
    causes,
    removable: { ...removable, share: tokens ? removable.tokens / tokens : 0 },
    advice: [
      ...answerErrorAdvice(call, context),
      ...answerMismatchAdvice(call, context),
      ...answerDetailsAdvice(call),
    ],
    clientFindings: checkMcpToolResult(call.result, {
      ...(clients ? { clients } : {}),
      ...(context.tool ? { tool: context.tool } : {}),
    }),
  };
}

/** Where a Diagnostic Code is documented. */
export function mcpDocsUrl(code: string): string {
  return `https://ismcpok.dev/docs/reference/mcp#${code.toLowerCase()}`;
}

/** A diagnostic's client findings; MCP0003 and MCP0010 can have none, and then count against each client they name. */
function backing(diagnostic: McpDiagnostic): Pick<McpFinding, "client" | "severity">[] {
  if (diagnostic.findings.length) return diagnostic.findings;
  return diagnostic.clients.map((client) => ({ client, severity: diagnostic.severity }));
}

function mark(cell: McpMatrixCell | undefined, code: McpCode, severity: McpFinding["severity"]) {
  if (!cell) return;
  cell.status = worse(cell.status, severity);
  if (!cell.codes.includes(code)) cell.codes.push(code);
}
