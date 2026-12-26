import { checkMcpToolResult } from "../result.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "../tokens.ts";
import type { McpAnswer, McpAnswerContext, McpCall, McpClient } from "../types.ts";
import { answerChars } from "./answer.ts";
import { type IdLookup, measureCauses } from "./causes.ts";
import { answerDetailsAdvice } from "./details.ts";
import { answerErrorAdvice } from "./errors.ts";
import { answerMismatchAdvice } from "./mismatch.ts";

/** `checkMcpAnswer` with the id lookup that `mcpReport` shares between a session's answers. */
export function checkAnswer(
  call: McpCall,
  context: McpAnswerContext,
  index: number,
  clients: readonly McpClient[] | undefined,
  takesIds: IdLookup,
): McpAnswer {
  const chars = answerChars(call.result);
  const tokens = claudeTokens(chars, MCP_CHARS_PER_TOKEN.answer);
  const { causes, removable } = measureCauses(call, takesIds);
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
