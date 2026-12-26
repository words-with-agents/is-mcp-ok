import { checkToolResult } from "../result.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "../tokens.ts";
import type { McpAnswer, McpAnswerContext, McpCall, McpClient } from "../types.ts";
import { answerChars, answerTexts } from "./answer.ts";
import { answerParts, type IdLookup, measureCauses } from "./causes.ts";
import { detailsAdvice } from "./details.ts";
import { errorAdvice } from "./errors.ts";
import { mismatchAdvice } from "./mismatch.ts";

/** Whether any leading or trailing whitespace is exclusively JSON whitespace (`JSON.parse` rejects BOM/NBSP). */
function hasStrictJsonMargins(text: string): boolean {
  let start = 0;
  while (start < text.length && isJsonWhitespace(text.charCodeAt(start))) start++;
  let end = text.length;
  while (end > start && isJsonWhitespace(text.charCodeAt(end - 1))) end--;
  if (start === end) return true;
  return text[start]!.trim().length > 0 && text[end - 1]!.trim().length > 0;
}

function isJsonWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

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
    hasStrictJsonMargins(parts[0].text);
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
      ...errorAdvice(call, context, parsedSingle),
      ...mismatchAdvice(call, context, singleText ? [parsedSingle] : undefined),
      ...detailsAdvice(call, parts),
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
