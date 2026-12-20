import { isRecord } from "../json.ts";
import type { McpClientRule } from "../types.ts";
import { declaresDraft2020OrNothing, draft2020Errors } from "../validate-draft2020.ts";
import { claudeCodeResultRules } from "./result-rules.ts";
import { assumedNote, docs, serverName, source } from "./shared.ts";

const DOCS = "https://code.claude.com/docs/en/mcp";
const MCP_SDK =
  "https://github.com/modelcontextprotocol/typescript-sdk/blob/3b73021a0a2272c0c04c3917bcdb03398b3ec63f/src/types.ts";
const OBSERVED = "2026-11-26";
const DESCRIPTION_LIMIT = 4_096;
const DEFERRED_DESCRIPTION_LIMIT = 16_384;
const PROPERTY_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

const toolNameLength: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/tool-name-length",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: docs(
    `${DOCS}#tools-with-names-longer-than-128-characters`,
    "Claude Code leaves an MCP tool out of the tools it sends to Claude when its full name is over 128 characters.",
  ),
  check(tool, context) {
    const server = serverName(context);
    const length = `mcp__${server.name}__${tool.name}`.length;
    if (length <= 128) return;
    return {
      message: `Claude Code leaves \`${tool.name}\` out of the tools it sends to Claude: its full name \`mcp__<server>__${tool.name}\` is ${length} characters${assumedNote(server)}, over 128.`,
      fix: "Shorten the tool name so `mcp__<server>__<tool>` stays within 128 characters.",
      pointer: "/name",
      measured: { value: length, limit: 128, unit: "characters" },
    };
  },
};

const propertyName: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/property-name",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: docs(
    `${DOCS}#tools-with-invalid-input-schemas`,
    "Top-level property names must be 1 to 64 characters long and use only ASCII letters and digits, `_`, `.`, and `-`",
  ),
  check(tool) {
    const properties = tool.inputSchema?.properties;
    if (!isRecord(properties)) return;
    return Object.keys(properties)
      .filter((name) => !PROPERTY_NAME.test(name))
      .map((name) => ({
        message: `Claude Code excludes \`${tool.name}\`: the top-level property name ${JSON.stringify(name)} is not 1 to 64 ASCII letters, digits, \`_\`, \`.\` or \`-\`.`,
        fix: "Rename the property to 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_`, `.` and `-`.",
        pointer: `/inputSchema/properties/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
      }));
  },
};

const schemaDraft2020: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/schema-draft-2020-12",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: docs(
    `${DOCS}#tools-with-invalid-input-schemas`,
    "The schema must be valid against the JSON Schema draft 2020-12 meta-schema. Claude Code applies this check to schemas that declare no `$schema` and schemas that declare draft 2020-12.",
  ),
  check(tool) {
    const schema = tool.inputSchema;
    if (!isRecord(schema) || !declaresDraft2020OrNothing(schema)) return;
    const errors = draft2020Errors(schema);
    if (!errors.length) return;
    return {
      message: `Claude Code excludes \`${tool.name}\`: its input schema is invalid against the JSON Schema draft 2020-12 meta-schema (${errors.slice(0, 3).join("; ")}).`,
      fix: "Make the input schema valid draft 2020-12, for example `items` takes one schema and tuples use `prefixItems`.",
      pointer: "/inputSchema",
    };
  },
};

const ROOT_COMBINATORS = ["anyOf", "oneOf", "allOf"];

function rootCombinators(schema: Record<string, unknown>): string[] {
  return ROOT_COMBINATORS.filter((keyword) => keyword in schema);
}

const rootCombinatorWithoutType: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/root-combinator-without-type",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    `${MCP_SDK}#L1389-L1393`,
    "* Must have type: 'object' at the root level per MCP spec.\n     */\n    inputSchema: z\n        .object({\n            type: z.literal('object'),",
    OBSERVED,
  ),
  check(tool) {
    const schema = tool.inputSchema;
    if (!isRecord(schema) || schema.type === "object") return;
    const keywords = rootCombinators(schema);
    if (!keywords.length) return;
    return {
      message: `Claude Code fails to list this server's tools, so none of them load: the input schema of \`${tool.name}\` has a root \`${keywords.join("`, `")}\` without \`type: "object"\`, and the MCP SDK rejects the whole \`tools/list\` result. The server still shows as connected, with no error.`,
      fix: 'Add `type: "object"` at the root of the input schema.',
      pointer: "/inputSchema",
      affectedPointers: keywords.map((keyword) => `/inputSchema/${keyword}`),
    };
  },
};

const rootCombinator: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/root-combinator",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: docs(
    `${DOCS}#tool-input-schemas-with-a-root-level-combinator`,
    "Before sending the tool to the API, Claude Code flattens the schema into a single object and prepends a sentence to the tool's description that tells Claude which parameter groups belong together",
    OBSERVED,
  ),
  check(tool) {
    const schema = tool.inputSchema;
    if (!isRecord(schema) || schema.type !== "object") return;
    const keywords = rootCombinators(schema);
    if (!keywords.length) return;
    return {
      message: `Claude Code flattens the root \`${keywords.join("`, `")}\` of \`${tool.name}\` into the schema's properties, allows additional properties, and adds an "Input constraint: …" line to its description that states the branches in prose.`,
      fix: "Declare one root object schema and keep combinators inside `properties`.",
      pointer: `/inputSchema/${keywords[0]}`,
      affectedPointers: keywords.map((keyword) => `/inputSchema/${keyword}`),
    };
  },
};

const descriptionLength: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/description-length",
  scope: "tool",
  effect: "truncated",
  severity: "warn",
  confidence: "high",
  source: docs(
    `${DOCS}#tool-search-for-mcp-server-authors`,
    "Server instructions, and the description of a tool that loads upfront: 4,096 characters",
  ),
  check(tool) {
    const length = tool.description?.length ?? 0;
    if (length <= DESCRIPTION_LIMIT) return;
    const deferred =
      length > DEFERRED_DESCRIPTION_LIMIT
        ? `, and at 16,384 when it loads through tool search`
        : `; through tool search it keeps up to 16,384, but search matches only the first 4,096`;
    return {
      message: `Claude Code cuts the description of \`${tool.name}\` (${length} characters) at 4,096 characters when the tool loads upfront${deferred}.`,
      fix: "Keep the description within 4,096 characters and put the words Claude searches for near the start.",
      pointer: "/description",
      measured: { value: length, limit: DESCRIPTION_LIMIT, unit: "characters" },
    };
  },
};

const instructionsLength: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/instructions-length",
  scope: "server",
  effect: "truncated",
  severity: "warn",
  confidence: "high",
  source: docs(
    `${DOCS}#tool-search-for-mcp-server-authors`,
    "Server instructions, and the description of a tool that loads upfront: 4,096 characters",
  ),
  check(list) {
    const length = list.initialize?.instructions?.length ?? 0;
    if (length <= DESCRIPTION_LIMIT) return;
    return {
      message: `Claude Code cuts the server instructions (${length} characters) at 4,096 characters, and Claude sees only the text before the cut.`,
      fix: "Keep the instructions within 4,096 characters, with the critical details first.",
      pointer: "/initialize/instructions",
      measured: { value: length, limit: DESCRIPTION_LIMIT, unit: "characters" },
    };
  },
};

const missingInstructions: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/missing-instructions",
  scope: "server",
  effect: "context",
  severity: "info",
  confidence: "high",
  source: docs(
    `${DOCS}#scale-with-mcp-tool-search`,
    "Only tool names and server instructions load at session start",
  ),
  check(list) {
    if (!list.initialize || list.initialize.instructions?.trim()) return;
    return {
      message:
        "The server sends no instructions, so with tool search Claude Code shows Claude only the tool names until it searches.",
      fix: "Return `instructions` from `initialize` saying what tasks the tools handle and when to search for them.",
      pointer: "/initialize/instructions",
    };
  },
};

export const claudeCodeRules: McpClientRule[] = [
  toolNameLength,
  propertyName,
  schemaDraft2020,
  rootCombinatorWithoutType,
  rootCombinator,
  descriptionLength,
  instructionsLength,
  missingInstructions,
  ...claudeCodeResultRules,
];
