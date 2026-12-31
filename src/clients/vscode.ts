import { isRecord } from "../json.ts";
import { escapePointer } from "../schema.ts";
import type { McpClientRule, McpListContext, McpTool } from "../types.ts";
import { draft07Errors } from "../validate-draft07.ts";
import { declaresDraft2020OrNothing, draft2020Errors } from "../validate-draft2020.ts";
import { vscodeResultRules } from "./result-rules.ts";
import {
  assumedNote,
  docs,
  inputPointer,
  listPointers,
  schemaNodesVia,
  sameEntry,
  source,
  droppedConstraintsHit,
  firstName,
  toolsSharingName,
  UNIQUE_NAME_FIX,
} from "./shared.ts";

const VSCODE = "https://github.com/microsoft/vscode/blob/24bc9d5278687dbdd90e8013b93e1daac453ae2b";
const MCP_SERVER = `${VSCODE}/src/vs/workbench/contrib/mcp/common/mcpServer.ts`;
const NORMALIZER = `${VSCODE}/extensions/copilot/src/extension/tools/common/toolSchemaNormalizer.ts`;
const TOOL_LIMIT = 128;
const GPT4_DESCRIPTION_LIMIT = 1_024;
const ID_LIMIT = 64;
const ID_PREFIX = "mcp_";
const MAX_PREFIX = 18;
const INVALID_NAME_CHARACTERS = /[^a-z0-9_-]/gi;
const ROOT_KEYWORDS = ["oneOf", "anyOf", "allOf", "not", "if", "then", "else"];

// forEachSchemaNode in toolSchemaNormalizer.ts; it never enters `$defs`.
const NORMALIZED_STRUCTURE = new Set([
  "properties",
  "items",
  "patternProperties",
  "dependencies",
  "additionalProperties",
  "anyOf",
  "allOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "contains",
]);

// gpt4oUnsupportedSchemaKeywords in toolSchemaNormalizer.ts.
const GPT4_DROPPED_CONSTRAINTS = new Set([
  "minLength",
  "maxLength",
  "pattern",
  "default",
  "format",
  "minimum",
  "maximum",
  "multipleOf",
  "patternProperties",
  "unevaluatedProperties",
  "propertyNames",
  "minProperties",
  "maxProperties",
  "unevaluatedItems",
  "contains",
  "minContains",
  "maxContains",
  "minItems",
  "maxItems",
  "uniqueItems",
]);

// Where draft-07 has subschemas, so where VS Code's JSON language service checks regular expressions.
const DRAFT_07_STRUCTURE = new Set([
  ...NORMALIZED_STRUCTURE,
  "definitions",
  "additionalItems",
  "propertyNames",
]);
const DRAFT_2019_09 = "https://json-schema.org/draft/2019-09/schema";

/** Whether the JSON language service can compile it: with the `u` flag, or else without. */
function isRegularExpression(pattern: string): boolean {
  return ["u", ""].some((flags) => {
    try {
      return new RegExp(pattern, flags) instanceof RegExp;
    } catch {
      // Not a regular expression with these flags.
      return false;
    }
  });
}

function regularExpressionErrors(tool: McpTool, context: McpListContext): string[] {
  const errors: string[] = [];
  const check = (pattern: unknown, pointer: string) => {
    if (typeof pattern === "string" && !isRegularExpression(pattern))
      errors.push(`${pointer} must be a JavaScript regular expression`);
  };
  for (const { schema, pointer } of schemaNodesVia(tool, DRAFT_07_STRUCTURE, context)) {
    check(schema.pattern, `${pointer}/pattern`);
    if (!isRecord(schema.patternProperties)) continue;
    for (const pattern of Object.keys(schema.patternProperties))
      check(pattern, `${pointer}/patternProperties/${escapePointer(pattern)}`);
  }
  return errors;
}

const schemaDraft07: McpClientRule = {
  client: "vscode",
  rule: "vscode/schema-draft-07",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    `${MCP_SERVER}#L1114-L1160`,
    "this._logger.warn(`${tools.length - validated.length} tools have invalid JSON schemas and will be omitted`);",
  ),
  check(tool, context) {
    if (!isRecord(tool.inputSchema)) return;
    // VS Code adds an empty `properties` before validating.
    const schema = tool.inputSchema.properties
      ? tool.inputSchema
      : { ...tool.inputSchema, properties: {} };
    // It validates against draft 2020-12, without checking regular expressions, only when `$schema` names it.
    const declares2020 = schema.$schema !== undefined && declaresDraft2020OrNothing(schema);
    const errors = declares2020 ? draft2020Errors(schema) : draft07Errors(schema);
    if (!declares2020 && schema.$schema !== DRAFT_2019_09)
      errors.push(...regularExpressionErrors(tool, context));
    if (!errors.length) return;
    return {
      message: `VS Code omits \`${tool.name}\`: its input schema is invalid against the JSON Schema ${declares2020 ? "draft 2020-12" : "draft-07"} meta-schema (${errors.slice(0, 3).join("; ")}).`,
      fix: "Make the input schema valid draft-07 as well as 2020-12: avoid keywords whose shape changed, such as numeric `exclusiveMinimum` alongside draft-04 booleans, and write each `pattern` as a JavaScript regular expression, without `(?i)` or `(?P<name>…)`.",
      pointer: "/inputSchema",
    };
  },
};

const rootCombinator: McpClientRule = {
  client: "vscode",
  rule: "vscode/root-combinator",
  scope: "tool",
  effect: "stripped",
  severity: "warn",
  confidence: "high",
  source: source(
    `${NORMALIZER}#L130-L138`,
    "// validated this fails both for claude and 4o\n\t\tconst unsupported = ['oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else'];",
  ),
  check(tool) {
    const schema = tool.inputSchema;
    if (!isRecord(schema)) return;
    const keywords = ROOT_KEYWORDS.filter((keyword) => Object.hasOwn(schema, keyword));
    if (!keywords.length) return;
    return {
      message: `VS Code's Copilot Chat deletes the root \`${keywords.join("`, `")}\` from the schema of \`${tool.name}\` before sending it to the model.`,
      fix: "Declare one root object schema and keep combinators inside `properties`.",
      pointer: `/inputSchema/${keywords[0]}`,
      affectedPointers: keywords.map((keyword) => `/inputSchema/${keyword}`),
    };
  },
};

const missingDescription: McpClientRule = {
  client: "vscode",
  rule: "vscode/missing-description",
  scope: "tool",
  effect: "rewritten",
  severity: "warn",
  confidence: "high",
  source: source(
    `${MCP_SERVER}#L1094-L1098`,
    "this._logger.warn(`Tool ${tool.name} does not have a description. Tools must be accurately described to be called`);\n\t\t\ttool.description = '<empty>';",
  ),
  check(tool) {
    if (tool.description) return;
    return {
      message: `VS Code gives \`${tool.name}\` the description \`<empty>\` because it has none, so the model has only the name to go on.`,
      fix: "Describe what the tool does and when to call it.",
      pointer: "/description",
    };
  },
};

const toolCount: McpClientRule = {
  client: "vscode",
  rule: "vscode/tool-count",
  scope: "server",
  effect: "context",
  severity: "warn",
  confidence: "high",
  source: docs(
    "https://code.visualstudio.com/docs/agents/run/tools",
    "If a Local request reports Cannot have more than 128 tools per request, select Configure Tools and deselect unneeded tools or MCP servers.",
  ),
  check(list) {
    const count = list.tools.length;
    if (count <= TOOL_LIMIT) return;
    return {
      message: `VS Code sends at most 128 tools per request and this server alone has ${count}, so users must deselect tools or the request fails unless Copilot Chat groups them for on-demand discovery.`,
      fix: "Expose fewer tools, for example by merging related tools or splitting the server by task.",
      measured: { value: count, limit: TOOL_LIMIT, unit: "tools" },
    };
  },
};

const arrayWithoutItems: McpClientRule = {
  client: "vscode",
  rule: "vscode/array-without-items",
  scope: "tool",
  effect: "excluded",
  severity: "warn",
  // The source throws; that the request then fails is inferred.
  confidence: "medium",
  source: source(
    `${NORMALIZER}#L100-L106`,
    "if (n && 'type' in n && n.type === 'array' && !(n as ArrayJsonSchema).items) {\n\t\t\t\tthrow new Error('tool parameters array type must have items');",
  ),
  check(tool, context) {
    const pointers: string[] = [];
    for (const node of schemaNodesVia(tool, NORMALIZED_STRUCTURE, context))
      if (node.schema.type === "array" && !node.schema.items)
        pointers.push(inputPointer(node.pointer));
    if (!pointers.length) return;
    return {
      message: `VS Code's Copilot Chat throws "tool parameters array type must have items" for \`${tool.name}\` (${listPointers(pointers)}), so requests that include it likely fail.`,
      fix: 'Give every `type: "array"` schema an `items` schema.',
      pointer: pointers[0],
      affectedPointers: pointers,
    };
  },
};

const gpt4DescriptionLength: McpClientRule = {
  client: "vscode",
  rule: "vscode/gpt-4-description-length",
  scope: "tool",
  effect: "truncated",
  severity: "warn",
  confidence: "high",
  source: source(
    `${NORMALIZER}#L108-L117`,
    "if (n && 'description' in n && n.description && n.description.length > gpt4oMaxStringLength) {\n\t\t\t\tn.description = n.description.substring(0, gpt4oMaxStringLength);",
  ),
  check(tool, context) {
    const hits = [];
    for (const node of schemaNodesVia(tool, NORMALIZED_STRUCTURE, context)) {
      const description = node.schema.description;
      if (typeof description !== "string" || description.length <= GPT4_DESCRIPTION_LIMIT) continue;
      const pointer = inputPointer(`${node.pointer}/description`);
      hits.push({
        message: `With gpt-4* models, VS Code's Copilot Chat cuts the description at \`${pointer}\` of \`${tool.name}\` (${description.length} characters) to 1,024 characters.`,
        fix: "Keep schema descriptions within 1,024 characters; move longer guidance to the tool description.",
        pointer,
        measured: {
          value: description.length,
          limit: GPT4_DESCRIPTION_LIMIT,
          unit: "characters" as const,
        },
      });
    }
    return hits;
  },
};

const gpt4DroppedConstraints: McpClientRule = {
  client: "vscode",
  rule: "vscode/gpt-4-dropped-constraints",
  scope: "tool",
  effect: "stripped",
  severity: "info",
  confidence: "high",
  source: source(
    `${NORMALIZER}#L119-L128`,
    "if (gpt4oUnsupportedSchemaKeywords.has(key)) {\n\t\t\t\t\tdelete (n as any)[key];\n\t\t\t\t\tonFix(`object has unsupported schema keyword '${key}'`);",
  ),
  check(tool, context) {
    return droppedConstraintsHit(
      "With gpt-4* models, VS Code's Copilot Chat deletes",
      tool,
      GPT4_DROPPED_CONSTRAINTS,
      NORMALIZED_STRUCTURE,
      true,
      context,
    );
  },
};

const nameCharacters: McpClientRule = {
  client: "vscode",
  rule: "vscode/name-characters",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${MCP_SERVER}#L1100-L1103`,
    "this._logger.warn(`Tool ${JSON.stringify(tool.name)} is invalid. Tools names may only contain [a-z0-9_-]`);\n\t\t\ttool.name = tool.name.replace(toolInvalidCharRe, '_');",
  ),
  check(tool) {
    if (!tool.name.match(INVALID_NAME_CHARACTERS)) return;
    const rewritten = tool.name.replace(INVALID_NAME_CHARACTERS, "_");
    return {
      message: `VS Code renames \`${tool.name}\` to \`${rewritten}\` and logs a warning, replacing characters outside \`a-z\`, \`0-9\`, \`_\` and \`-\`.`,
      fix: "Use only letters, digits, `_` and `-` in the tool name.",
      pointer: "/name",
    };
  },
};

/** The id VS Code gives a tool, before it cuts it to 64 characters. */
function toolId(tool: string, context: McpListContext): { id: string; assumed: boolean } {
  // VS Code prefixes tools with the server's announced title or name before the mcp.json key.
  const info = context.initialize?.serverInfo;
  const announced = info?.title || info?.name || context.serverName;
  const slug = (announced || "s")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_")
    .slice(0, MAX_PREFIX - ID_PREFIX.length - 1);
  const name = tool.replace(INVALID_NAME_CHARACTERS, "_");
  return { id: `${ID_PREFIX}${slug}_${name}`.replaceAll(".", "_"), assumed: !announced };
}

const nameLength: McpClientRule = {
  client: "vscode",
  rule: "vscode/name-length",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${MCP_SERVER}#L1347`,
    "this.id = (idPrefix + _definition.name).replaceAll('.', '_').slice(0, McpToolName.MaxLength);",
  ),
  check(tool, context) {
    const { id, assumed } = toolId(tool.name, context);
    if (id.length <= ID_LIMIT) return;
    return {
      message: `VS Code cuts the tool id \`${id}\` to its first 64 characters, \`${id.slice(0, ID_LIMIT)}\`${assumedNote({ assumed })}.`,
      fix: "Shorten the tool name so `mcp_<server>_<tool>` stays within 64 characters.",
      pointer: "/name",
      measured: { value: id.length, limit: ID_LIMIT, unit: "characters" },
    };
  },
};

const duplicateId: McpClientRule = {
  client: "vscode",
  rule: "vscode/duplicate-id",
  scope: "tool",
  effect: "excluded",
  severity: "warn",
  // The source throws; that tools of the server then go missing is inferred.
  confidence: "medium",
  source: source(
    "https://github.com/microsoft/vscode/blob/5333c1dd678257d8b3d71cbd683e0923ad2d3d0d/src/vs/workbench/contrib/chat/browser/tools/languageModelToolsService.ts#L325-L327",
    'if (this._tools.has(toolData.id)) {\n\t\t\tthrow new Error(`Tool "${toolData.id}" is already registered.`);',
    "2026-12-31",
  ),
  check(tool, context) {
    const idOf = (name: string) => toolId(name, context).id.slice(0, ID_LIMIT);
    const group = toolsSharingName("vscode", tool, context, idOf);
    if (group[0] !== tool || !firstName(context, "vscode", idOf(tool.name))) return;
    const other = group.find((entry) => !sameEntry(context, tool, entry));
    if (!other) return;
    const tools =
      tool.name === other.name
        ? `both tools named \`${other.name}\``
        : `\`${tool.name}\` and \`${other.name}\``;
    return {
      message: `VS Code gives ${tools} the id \`${idOf(tool.name)}\` and throws "already registered" for the second, so some of the server's tools likely don't load.`,
      fix: UNIQUE_NAME_FIX,
      pointer: "/name",
    };
  },
};

const rootType: McpClientRule = {
  client: "vscode",
  rule: "vscode/root-type",
  scope: "tool",
  effect: "stripped",
  severity: "warn",
  confidence: "high",
  source: source(
    "https://github.com/microsoft/vscode/blob/5333c1dd678257d8b3d71cbd683e0923ad2d3d0d/extensions/copilot/src/extension/tools/common/toolSchemaNormalizer.ts#L63-L66",
    "if (!n.parameters || (n.parameters as ObjectJsonSchema).type !== 'object') {\n\t\t\tn.parameters = { type: 'object', properties: {} } satisfies ObjectJsonSchema;",
    "2026-12-31",
  ),
  check(tool) {
    const schema = tool.inputSchema;
    if (!isRecord(schema) || schema.type === "object") return;
    const lost = [
      ...Object.keys(isRecord(schema.properties) ? schema.properties : {}).map(
        (name) => `/inputSchema/properties/${escapePointer(name)}`,
      ),
      ...["$ref", ...ROOT_KEYWORDS]
        .filter((keyword) => Object.hasOwn(schema, keyword))
        .map((keyword) => `/inputSchema/${keyword}`),
    ];
    if (!lost.length) return;
    return {
      message: `VS Code's Copilot Chat sends \`${tool.name}\` to the model without its arguments: the root of its input schema doesn't declare \`type: "object"\`, so an empty schema replaces it.`,
      fix: 'Add `type: "object"` at the root of the input schema.',
      pointer: "/inputSchema",
      affectedPointers: lost,
    };
  },
};

export const vscodeRules: McpClientRule[] = [
  schemaDraft07,
  rootCombinator,
  missingDescription,
  toolCount,
  arrayWithoutItems,
  gpt4DescriptionLength,
  gpt4DroppedConstraints,
  nameCharacters,
  nameLength,
  duplicateId,
  rootType,
  ...vscodeResultRules,
];
