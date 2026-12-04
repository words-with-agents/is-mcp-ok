import type { McpContentItem, McpToolResult } from "../types.ts";

/** A result's `content` as a server sent it: nothing checked it, so an item can be `null`. */
export function contentItems(result: McpToolResult): (McpContentItem | null | undefined)[] {
  return result.content ?? [];
}

/** The answer's text items, in order. */
export function answerTexts(result: McpToolResult): string[] {
  return contentItems(result).flatMap((item) =>
    item?.type === "text" && typeof item.text === "string" ? [item.text] : [],
  );
}

/** The answer's text items joined by line breaks, as a client puts them in the model's context. */
export function answerText(result: McpToolResult): string {
  return answerTexts(result).join("\n");
}

/** The answer's text length, or its structured content's when it has no text. */
export function answerChars(result: McpToolResult): number {
  const text = answerText(result);
  if (text) return text.length;
  if (result.structuredContent === undefined || result.structuredContent === null) return 0;
  return JSON.stringify(result.structuredContent).length;
}
