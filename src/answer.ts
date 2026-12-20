import { answerChars } from "./answers/answer.ts";
import { answerCauses } from "./answers/causes.ts";
import { answerDetailsAdvice } from "./answers/details.ts";
import { answerErrorAdvice } from "./answers/errors.ts";
import { answerMismatchAdvice } from "./answers/mismatch.ts";
import { checkMcpToolResult } from "./result.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "./tokens.ts";
import type { McpAnswer, McpAnswerContext, McpCall, McpClient } from "./types.ts";

export { answerChars, answerText } from "./answers/answer.ts";
export { answerCauses, type McpAnswerCauses } from "./answers/causes.ts";
export { answerDetailsAdvice } from "./answers/details.ts";
export { answerErrorAdvice } from "./answers/errors.ts";
export { answerMismatchAdvice } from "./answers/mismatch.ts";
export { checkMcpToolResult, type CheckMcpToolResultOptions } from "./result.ts";
export type {
  McpAdvice,
  McpAmount,
  McpAnswer,
  McpAnswerCause,
  McpAnswerContext,
  McpCall,
  McpClient,
  McpContentItem,
  McpFinding,
  McpTool,
  McpToolResult,
} from "./types.ts";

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
