import { isRecord } from "./json.ts";
import type {
  McpCall,
  McpInitializeResult,
  McpSession,
  McpTool,
  McpToolList,
  McpToolResult,
} from "./types.ts";

/**
 * Accepts a bare tools array, `{ tools }`, `{ initialize, tools }`, or a raw JSON-RPC
 * `tools/list` response, so callers can pass whatever their MCP client or test captured.
 */
export function normalizeToolList(input: unknown): McpToolList {
  return orThrow((errors) => readToolList(input, errors));
}

/**
 * Accepts what `normalizeToolList` accepts, plus `calls: [{ name, arguments?, result }]` on an
 * object, where each `result` may be a `tools/call` result or the JSON-RPC response carrying it.
 * Throws one TypeError that names every problem `checkMcpSession` finds.
 */
export function normalizeSession(input: unknown): McpSession {
  return orThrow((errors) => readSession(input, errors));
}

/** What `checkMcpSession` finds: the session, or every problem with it. */
export type McpSessionCheck = { ok: true; session: McpSession } | { ok: false; errors: string[] };

/** The most problems `checkMcpSession` lists; past it, a last line counts the rest. */
const MAX_ERRORS = 20;

/**
 * `normalizeSession` without throwing: the session, or every problem it has, each a JSON path and
 * what is wrong there. A message never quotes a value from the input, so it is safe to print, send
 * back from an API or show beside a shared session.
 */
export function checkMcpSession(input: unknown): McpSessionCheck {
  const errors: string[] = [];
  const session = readSession(input, errors);
  if (!errors.length && session) return { ok: true, session };
  const shown = errors.slice(0, MAX_ERRORS);
  if (errors.length > MAX_ERRORS) shown.push(`…and ${errors.length - MAX_ERRORS} more.`);
  return { ok: false, errors: shown };
}

function orThrow<T>(read: (errors: string[]) => T | undefined): T {
  const errors: string[] = [];
  const value = read(errors);
  if (errors.length || value === undefined) throw new TypeError(errors.join(" "));
  return value;
}

/** Runs one validator, adding its TypeError to `errors` instead of throwing. */
function attempt<T>(errors: string[], validate: () => T): T | undefined {
  try {
    return validate();
  } catch (error) {
    // The validators here throw only TypeErrors.
    if (!(error instanceof TypeError)) throw error;
    errors.push(error.message);
    return undefined;
  }
}

function readToolList(input: unknown, errors: string[]): McpToolList | undefined {
  if (Array.isArray(input)) return { tools: readTools(input, errors) };
  if (isRecord(input)) {
    const before = errors.length;
    attempt(errors, () => rejectJsonRpcError(input, "tools/list"));
    if (errors.length > before) return undefined;
    if (Array.isArray(input.tools)) {
      const initialize =
        input.initialize === undefined
          ? undefined
          : attempt(errors, () => validateInitialize(input.initialize));
      return { ...(initialize ? { initialize } : {}), tools: readTools(input.tools, errors) };
    }
    if ("jsonrpc" in input && isRecord(input.result) && Array.isArray(input.result.tools))
      return { tools: readTools(input.result.tools, errors) };
  }
  errors.push(
    "Expected a tools array, `{ tools }`, `{ initialize, tools }`, or a JSON-RPC tools/list response.",
  );
  return undefined;
}

function readSession(input: unknown, errors: string[]): McpSession | undefined {
  const list = readToolList(input, errors);
  if (!list || !isRecord(input) || input.calls === undefined) return list;
  if (!Array.isArray(input.calls)) {
    errors.push("`calls` must be an array.");
    return undefined;
  }
  const calls = input.calls.map((call, index) => attempt(errors, () => validateCall(call, index)));
  return { ...list, calls: calls.filter((call) => call !== undefined) };
}

function readTools(tools: unknown[], errors: string[]): McpTool[] {
  const valid: McpTool[] = [];
  for (const [index, tool] of tools.entries()) {
    if (isMcpTool(tool)) valid.push(tool);
    else errors.push(`tools[${index}] is not an MCP tool with a string \`name\`.`);
  }
  return valid;
}

function validateCall(call: unknown, index: number): McpCall {
  if (!isRecord(call) || typeof call.name !== "string")
    throw new TypeError(`calls[${index}] is not a tools/call with a string \`name\`.`);
  if (call.arguments !== undefined && !isRecord(call.arguments))
    throw new TypeError(`calls[${index}].arguments must be an object.`);
  let result: McpToolResult;
  try {
    result = normalizeToolResult(call.result);
  } catch (error) {
    // `normalizeToolResult` throws only TypeErrors.
    if (!(error instanceof TypeError)) throw error;
    throw new TypeError(`calls[${index}].result: ${error.message}`);
  }
  return {
    name: call.name,
    ...(call.arguments === undefined ? {} : { arguments: call.arguments }),
    result,
  };
}

export function validateInitialize(value: unknown): McpInitializeResult {
  if (!isRecord(value)) throw new TypeError("`initialize` must be an object.");
  for (const field of ["instructions", "protocolVersion"] as const) {
    if (value[field] !== undefined && typeof value[field] !== "string")
      throw new TypeError(`\`initialize.${field}\` must be a string.`);
  }
  const { serverInfo } = value;
  if (serverInfo !== undefined) {
    if (!isRecord(serverInfo)) throw new TypeError("`initialize.serverInfo` must be an object.");
    for (const field of ["name", "title", "version"] as const) {
      if (serverInfo[field] !== undefined && typeof serverInfo[field] !== "string")
        throw new TypeError(`\`initialize.serverInfo.${field}\` must be a string.`);
    }
  }
  return value; // Every named field is checked above; the rest is open.
}

function isToolResult(value: unknown): value is McpToolResult {
  return isRecord(value) && (value.content === undefined || Array.isArray(value.content));
}

/** Accepts a `tools/call` result or the raw JSON-RPC response that carries it. */
export function normalizeToolResult(input: unknown): McpToolResult {
  if (isRecord(input)) {
    rejectJsonRpcError(input, "tools/call");
    const isEnvelope =
      "jsonrpc" in input && ("id" in input || "result" in input || "error" in input);
    const result = isEnvelope ? input.result : input;
    if (isToolResult(result)) return result;
  }
  throw new TypeError("Expected a tools/call result or a JSON-RPC tools/call response.");
}

// An error response has no result to check; reading it as an empty result would pass every check.
// The message keeps only the numeric code: the server's error text can be private, and callers
// print this message.
function rejectJsonRpcError(input: Record<string, unknown>, method: string): void {
  if (!("jsonrpc" in input) || !isRecord(input.error)) return;
  const { code } = input.error;
  throw new TypeError(
    `Expected a JSON-RPC ${method} result, got an error response${typeof code === "number" ? ` ${code}` : ""}.`,
  );
}

function isMcpTool(tool: unknown): tool is McpTool {
  return isRecord(tool) && typeof tool.name === "string";
}

export function validateTools(tools: unknown[]): McpTool[] {
  return orThrow((errors) => readTools(tools, errors));
}
