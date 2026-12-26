import { answerText, contentItems } from "../answers/answer.ts";
import type { McpClientRule, McpToolResult } from "../types.ts";
import { docs, forum, hasImage, source, structuredContentHidesText, textLength } from "./shared.ts";

const CLAUDE_CODE_DOCS = "https://code.claude.com/docs/en/mcp";
// Claude Code ships minified; these claims were measured against this release.
const CLAUDE_CODE_RELEASE = "https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.332";
const OBSERVED = "2026-11-26";
const RESULT_CHARS = 50_000;
const RESULT_CHARS_CEILING = 500_000;
const ERROR_CHARS = 11_024;
const ERROR_KEPT = 5_000;
const TOKEN_WARNING = 10_000;
const IMAGE_TOKENS = 1_600;
const CLAUDE_RESULT_CHARS = 150_000;
// Codex 0.172.0, where the name-length and structured-content claims were measured.
const CODEX_0_172 =
  "https://github.com/openai/codex/blob/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs";
const VSCODE = "https://github.com/microsoft/vscode/blob/24bc9d5278687dbdd90e8013b93e1daac453ae2b";

const resultSavedToFile: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/result-saved-to-file",
  scope: "result",
  effect: "context",
  severity: "warn",
  confidence: "high",
  // A declared limit below 50,000 lowers the threshold too: a declared 20,000 saved a 30,000-character result.
  source: source(
    CLAUDE_CODE_RELEASE,
    "function l3(e,n,r=mw,o=!1){if(!Number.isFinite(n))return n;if(o)return Math.min(n,r);",
    OBSERVED,
  ),
  check(result, context) {
    if (result.isError || hasImage(result)) return;
    const declared = context.tool?._meta?.["anthropic/maxResultSizeChars"];
    const honored = typeof declared === "number" && Number.isFinite(declared) && declared > 0;
    const limit = honored ? Math.min(declared, RESULT_CHARS_CEILING) : RESULT_CHARS;
    const length = textLength(result);
    if (length <= limit) return;
    const over = honored
      ? `the tool's \`anthropic/maxResultSizeChars\` of ${limit.toLocaleString("en-US")}`
      : `${limit.toLocaleString("en-US")} characters`;
    return {
      message: `Since this ${length}-character result exceeds ${over}, Claude Code replaces the full result with a file reference and may also give Claude a preview.`,
      fix:
        limit < RESULT_CHARS_CEILING
          ? `Return less text, paginate, or ${honored ? "raise" : "set"} \`_meta["anthropic/maxResultSizeChars"]\` on the tool (up to 500,000).`
          : "Return less text or paginate.",
      pointer: "/content",
      measured: { value: length, limit, unit: "characters" },
    };
  },
};

const errorResultTruncated: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/error-result-truncated",
  scope: "result",
  effect: "truncated",
  severity: "warn",
  confidence: "high",
  source: docs(
    `${CLAUDE_CODE_DOCS}#mcp-output-limits-and-warnings`,
    "Error text longer than about 11,000 characters keeps only its first 5,000 and last 5,000 characters, with a marker between them that says how many characters were removed",
    OBSERVED,
  ),
  check(result) {
    if (!result.isError) return;
    const length = textLength(result);
    if (length <= ERROR_CHARS) return;
    return {
      message: `Claude Code keeps the first 5,000 and last 5,000 characters of this ${length}-character error, with a \`... [${length - 2 * ERROR_KEPT} characters truncated] ...\` marker between them.`,
      fix: "Put the cause and the next step in the first 5,000 characters of the error text.",
      pointer: "/content",
      measured: { value: length, limit: ERROR_CHARS, unit: "characters" },
    };
  },
};

/** Claude Code's estimate: a quarter of each text item's length, rounded, and 1,600 per image. */
function estimatedTokens(result: McpToolResult): number {
  let tokens = 0;
  for (const item of contentItems(result)) {
    if (item?.type === "text" && typeof item.text === "string")
      tokens += Math.round(item.text.length / 4);
    else if (item?.type === "image") tokens += IMAGE_TOKENS;
  }
  return tokens;
}

const resultTokenWarning: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/result-token-warning",
  scope: "result",
  effect: "context",
  severity: "info",
  confidence: "high",
  source: source(CLAUDE_CODE_RELEASE, "var y=0.5,B=4,h=1600,E=25000;", OBSERVED),
  check(result) {
    const tokens = estimatedTokens(result);
    if (tokens <= TOKEN_WARNING) return;
    return {
      message: `Claude Code estimates this result at ${tokens} tokens (characters ÷ 4, plus 1,600 per image) and, since that is over 10,000, shows a warning in its transcript UI. Claude doesn't see the warning.`,
      fix: "Return less text or paginate.",
      pointer: "/content",
      measured: { value: tokens, limit: TOKEN_WARNING, unit: "tokens" },
    };
  },
};

const claudeResultSize: McpClientRule = {
  client: "claude",
  rule: "claude/result-size",
  scope: "result",
  effect: "truncated",
  severity: "warn",
  // The docs give the limit, not what happens past it.
  confidence: "medium",
  source: docs(
    "https://claude.com/docs/connectors/building#design-within-the-size-and-timeout-limits",
    "| Maximum tool result size | \\~150,000 characters | 25,000 tokens, configurable with `MAX_MCP_OUTPUT_TOKENS` |",
  ),
  check(result) {
    const length = answerText(result).length;
    if (length <= CLAUDE_RESULT_CHARS) return;
    return {
      message: `This ${length}-character result is over the ~150,000-character tool result limit of claude.ai and Claude Desktop, so Claude likely doesn't get all of it.`,
      fix: "Return less text or paginate.",
      pointer: "/content",
      measured: { value: length, limit: CLAUDE_RESULT_CHARS, unit: "characters" },
    };
  },
};

const codexStructuredContentOnly: McpClientRule = {
  client: "codex",
  rule: "codex/structured-content-replaces-text",
  scope: "result",
  effect: "stripped",
  severity: "warn",
  // Only direct tool calls lose the text; code mode, the default for newer models, keeps both.
  confidence: "medium",
  variant: "direct-calls",
  source: source(
    `${CODEX_0_172}/protocol/src/models.rs#L2500-L2506`,
    "if let Some(structured_content) = &self.structured_content\n            && !structured_content.is_null()\n        {\n            match serde_json::to_string(structured_content) {\n                Ok(serialized_structured_content) => {\n                    return FunctionCallOutputPayload {\n                        body: FunctionCallOutputBody::Text(serialized_structured_content),",
    OBSERVED,
  ),
  check(result, context) {
    if (result.structuredContent === null || result.structuredContent === undefined) return;
    if (!structuredContentHidesText(result, context)) return;
    return {
      message:
        "When Codex calls MCP tools directly (models without code mode, such as gpt-5.5), it sends the model only `structuredContent` as JSON, so the text in `content`, which says something else, never reaches it. In code mode, the default for gpt-5.6 and gpt-6 models, the script gets both.",
      fix: "Put everything the model needs in `structuredContent`, or make the text content the same JSON.",
      pointer: "/structuredContent",
    };
  },
};

const cursorStructuredContentWithoutContent: McpClientRule = {
  client: "cursor",
  rule: "cursor/structured-content-without-content",
  scope: "result",
  effect: "stripped",
  severity: "warn",
  confidence: "medium",
  source: forum(
    "https://forum.cursor.com/t/mcp-tool-results-containing-only-structuredcontent-are-silently-dropped/167346/6",
    "When a tool result has an empty content array and the payload only in structuredContent, Cursor can show the JSON in the tool card but still deliver an empty result to the model.",
  ),
  check(result) {
    if (result.structuredContent === undefined || result.structuredContent === null) return;
    if (result.content?.length) return;
    return {
      message:
        "Cursor can deliver this result to the model as empty: it has `structuredContent` but an empty `content` array.",
      fix: "Also return the JSON as a text item in `content`, as the MCP spec recommends.",
      pointer: "/content",
    };
  },
};

const vscodeStructuredContentOnly: McpClientRule = {
  client: "vscode",
  rule: "vscode/structured-content-replaces-text",
  scope: "result",
  effect: "stripped",
  severity: "warn",
  confidence: "high",
  source: source(
    `${VSCODE}/src/vs/workbench/contrib/mcp/common/mcpLanguageModelToolContribution.ts#L331-L337`,
    "// structured content 'represents the result of the tool call', so take\n\t\t\t\t// that in place of any textual description when present.",
  ),
  check(result, context) {
    if (!result.structuredContent || !structuredContentHidesText(result, context)) return;
    return {
      message:
        "VS Code gives the model `structuredContent` in place of the text in `content`, which says something else, so that text never reaches it.",
      fix: "Put everything the model needs in `structuredContent`, or make the text content the same JSON.",
      pointer: "/structuredContent",
    };
  },
};

export const claudeCodeResultRules: readonly McpClientRule[] = [
  resultSavedToFile,
  errorResultTruncated,
  resultTokenWarning,
];
export const claudeResultRules: readonly McpClientRule[] = [claudeResultSize];
export const codexResultRules: readonly McpClientRule[] = [codexStructuredContentOnly];
export const cursorResultRules: readonly McpClientRule[] = [cursorStructuredContentWithoutContent];
export const vscodeResultRules: readonly McpClientRule[] = [vscodeStructuredContentOnly];

/** Every result-scoped client rule, in `mcpClientRules` order, without pulling tool-list validators. */
export const mcpResultRules: readonly McpClientRule[] = [
  ...claudeCodeResultRules,
  ...claudeResultRules,
  ...codexResultRules,
  ...cursorResultRules,
  ...vscodeResultRules,
];
