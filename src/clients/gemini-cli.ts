import { describeShape, SHAPE_FIX, toolShapeProblems } from "../tool-shape.ts";
import type { McpClientRule } from "../types.ts";
import { assumedNote, duplicateNameHit, serverName, source, toolsSharingName } from "./shared.ts";

const MCP_TOOL =
  "https://github.com/google-gemini/gemini-cli/blob/08e9a20f749aefcbda38622ac757899c3d6216e0/packages/core/src/tools/mcp-tool.ts";
const TOOL_REGISTRY =
  "https://github.com/google-gemini/gemini-cli/blob/b562fd5bb55fe49ecd85f68a8d96c9e14d81f2a0/packages/core/src/tools/tool-registry.ts";
const SAFE_LIMIT = 63;
const INVALID_CHARACTERS = /[^a-zA-Z0-9_\-.:]/g;

/** `generateValidName` in mcp-tool.ts applied to `<server>_<tool>`, before its middle cut. */
function qualifiedName(server: string, tool: string): string {
  const qualified = `${server}_${tool}`;
  const name = (qualified.startsWith("mcp_") ? qualified : `mcp_${qualified}`).replace(
    INVALID_CHARACTERS,
    "_",
  );
  return /^[^a-zA-Z_]/.test(name) ? `_${name}` : name;
}

function cutName(name: string): string {
  return name.length <= SAFE_LIMIT ? name : `${name.slice(0, 30)}...${name.slice(-30)}`;
}

const nameCharacters: McpClientRule = {
  client: "gemini-cli",
  rule: "gemini-cli/name-characters",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${MCP_TOOL}#L725-L734`,
    "// Replace invalid characters with underscores to conform to Gemini API:\n  // ^[a-zA-Z_][a-zA-Z0-9_\\-.:]{0,63}$\n  validToolname = validToolname.replace(/[^a-zA-Z0-9_\\-.:]/g, '_');",
  ),
  check(tool) {
    if (!tool.name.match(INVALID_CHARACTERS)) return;
    return {
      message: `Gemini CLI shows \`${tool.name}\` to the model as \`${tool.name.replace(INVALID_CHARACTERS, "_")}\`, replacing characters outside \`A-Z\`, \`a-z\`, \`0-9\`, \`_\`, \`-\`, \`.\` and \`:\`.`,
      fix: "Use only letters, digits, `_`, `-`, `.` and `:` in the tool name if the model should see it unchanged.",
      pointer: "/name",
    };
  },
};

const nameLength: McpClientRule = {
  client: "gemini-cli",
  rule: "gemini-cli/name-length",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${MCP_TOOL}#L738-L747`,
    "// If longer than the API limit, replace middle with '...'\n  // Note: We use 63 instead of 64 to be safe, as some environments have off-by-one behaviors.\n  const safeLimit = MAX_FUNCTION_NAME_LENGTH - 1;",
  ),
  check(tool, context) {
    const server = serverName(context);
    const name = qualifiedName(server.name, tool.name);
    if (name.length <= SAFE_LIMIT) return;
    return {
      message: `Gemini CLI replaces the middle of \`mcp_<server>_${tool.name}\` (${name.length} characters${assumedNote(server)}) with \`...\`, keeping the first and last 30 characters (\`${cutName(name)}\`), and warns that the tool may require user approval.`,
      fix: "Shorten the tool name so `mcp_<server>_<tool>` stays within 63 characters.",
      pointer: "/name",
      measured: { value: name.length, limit: SAFE_LIMIT, unit: "characters" },
    };
  },
};

const duplicateName: McpClientRule = {
  client: "gemini-cli",
  rule: "gemini-cli/duplicate-name",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    `${TOOL_REGISTRY}#L287-L295`,
    '`Tool with name "${tool.name}" is already registered. Overwriting.`,\n      );\n    }\n    this.allKnownTools.set(tool.name, tool);',
    "2026-12-31",
  ),
  check(tool, context) {
    const server = serverName(context).name;
    const nameOf = (name: string) => cutName(qualifiedName(server, name));
    const group = toolsSharingName("gemini-cli", tool, context, nameOf);
    return duplicateNameHit(context, "Gemini CLI", "last", tool, group, nameOf(tool.name));
  },
};

const INVALID_TOOL_SOURCE =
  "https://github.com/google-gemini/gemini-cli/blob/b562fd5bb55fe49ecd85f68a8d96c9e14d81f2a0/packages/core/src/tools/mcp-client.ts#L1469";

const invalidTool: McpClientRule = {
  client: "gemini-cli",
  rule: "gemini-cli/invalid-tool",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    INVALID_TOOL_SOURCE,
    "const response = await mcpClient.listTools({}, options);",
    "2026-12-31",
  ),
  check(tool) {
    const problems = toolShapeProblems(tool);
    const [first] = problems;
    if (!first) return;
    return {
      message: `Gemini CLI fails to list this server's tools, so none of them load: in \`${tool.name}\`, ${describeShape(problems)}, and the MCP SDK it uses rejects the whole \`tools/list\` result.`,
      fix: SHAPE_FIX,
      pointer: first.pointer,
      affectedPointers: problems.map((problem) => problem.pointer),
    };
  },
};

export const geminiCliRules: McpClientRule[] = [
  nameCharacters,
  nameLength,
  duplicateName,
  invalidTool,
];
