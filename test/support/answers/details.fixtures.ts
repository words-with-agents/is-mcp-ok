import type { McpSession } from "../../../src/types.ts";

/** A search whose every match carries a full description and schema. `S` is `MCP_SESSION_SENTINEL`. */
export function answerDetailsFixtures(S: string): Record<string, McpSession> {
  const schema = {
    type: "object",
    properties: { id: { type: "string", description: S.repeat(20) } },
  };
  const matches = Array.from({ length: 40 }, (_, n) => ({
    path: `${S}.tool_${n}`,
    description: S.repeat(20),
    inputSchema: schema,
  }));
  const name = "search_tools";
  return {
    "answer-details": {
      tools: [
        {
          name,
          description: "Use this to find tools by the words in their descriptions.",
          annotations: { readOnlyHint: true },
          inputSchema: { type: "object", properties: { query: { type: "string" } } },
        },
      ],
      calls: [
        {
          name,
          arguments: { query: S },
          result: {
            content: [{ type: "text", text: JSON.stringify(matches) }],
            structuredContent: { matches },
          },
        },
        {
          name,
          arguments: { query: S },
          result: { isError: true, content: [{ type: "text", text: `No index for ${S}.` }] },
        },
      ],
    },
  };
}
