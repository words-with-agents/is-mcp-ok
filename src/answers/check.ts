import { checkToolResult } from "../result.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "../tokens.ts";
import type { McpAnswer, McpAnswerContext, McpCall, McpClient } from "../types.ts";
import { answerChars, answerTexts } from "./answer.ts";
import { answerParts, type IdLookup, measureCauses } from "./causes.ts";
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
  const isError = call.result.isError === true;
  // Parse the answer's JSON text once and share it across causes, error, mismatch, details and client checks.
  const parts = isError ? undefined : answerParts(call);
  const singleText =
    parts !== undefined &&
    answerTexts(call.result).length === 1 &&
    parts[0]?.text !== undefined &&
    parts[0].text.charCodeAt(0) !== 0xfeff;
  const parsedSingle = singleText ? parts[0]!.data : undefined;
  const { causes, removable } = measureCauses(call, takesIds, parts);
  return {
    tool: call.name,
    call: index,
    isError,
    chars,
    tokens,
    causes,
    removable: { ...removable, share: tokens ? removable.tokens / tokens : 0 },
    advice: [
      ...answerErrorAdvice(call, context, parsedSingle),
      ...answerMismatchAdvice(call, context, singleText ? [parsedSingle] : undefined),
      ...answerDetailsAdvice(call, parts),
    ],
    clientFindings: checkToolResult(
      call.result,
      {
        ...(clients ? { clients } : {}),
        ...(context.tool ? { tool: context.tool } : {}),
      },
      singleText ? [parsedSingle] : undefined,
    ),
  };
}
