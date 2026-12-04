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
  if (Array.isArray(input)) return { tools: validateTools(input) };
  if (isRecord(input)) {
    rejectJsonRpcError(input, "tools/list");
    if (Array.isArray(input.tools)) {
      const initialize =
        input.initialize === undefined ? undefined : validateInitialize(input.initialize);
      return { ...(initialize ? { initialize } : {}), tools: validateTools(input.tools) };
    }
    if ("jsonrpc" in input && isRecord(input.result) && Array.isArray(input.result.tools))
      return { tools: validateTools(input.result.tools) };
  }
  throw new TypeError(
    "Expected a tools array, `{ tools }`, `{ initialize, tools }`, or a JSON-RPC tools/list response.",
  );
}

/**
 * Accepts what `normalizeToolList` accepts, plus `calls: [{ name, arguments?, result }]` on an
 * object, where each `result` may be a `tools/call` result or the JSON-RPC response carrying it.
 */
export function normalizeSession(input: unknown): McpSession {
  const list = normalizeToolList(input);
  if (!isRecord(input) || input.calls === undefined) return list;
  if (!Array.isArray(input.calls)) throw new TypeError("`calls` must be an array.");
  return { ...list, calls: input.calls.map(validateCall) };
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
  // Each field the type names was checked above; the rest is open (`[field: string]: unknown`).
  return value as McpInitializeResult;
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
  const valid: McpTool[] = [];
  for (const [index, tool] of tools.entries()) {
    if (!isMcpTool(tool))
      throw new TypeError(`tools[${index}] is not an MCP tool with a string \`name\`.`);
    valid.push(tool);
  }
  return valid;
}
