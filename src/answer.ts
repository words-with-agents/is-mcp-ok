import { idLookup } from "./answers/causes.ts";
import { checkAnswer } from "./answers/check.ts";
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
  return checkAnswer(call, context, index, clients, idLookup(context.tools));
}
