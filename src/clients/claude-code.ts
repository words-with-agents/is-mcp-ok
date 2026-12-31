import { isRecord } from "../json.ts";
import { escapePointer } from "../schema.ts";
import { describeShape, SHAPE_FIX, toolShapeProblems } from "../tool-shape.ts";
import type { McpClientRule } from "../types.ts";
import { declaresDraft2020OrNothing, draft2020Errors } from "../validate-draft2020.ts";
import { claudeCodeResultRules } from "./result-rules.ts";
import {
  assumedNote,
  cachedSchemaNodes,
  docs,
  duplicateNameHit,
  inputPointer,
  listPointers,
  serverName,
  source,
  toolsSharingName,
} from "./shared.ts";

const DOCS = "https://code.claude.com/docs/en/mcp";
const OBSERVED = "2026-11-26";
// Claude Code ships compiled: the quoted expression is in this package's `claude` binary.
const RELEASE = "https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.358";
// Claude Code 2.1.358, where the schema text and the renamed and duplicate tool names were measured.
const OBSERVED_2_1_358 = "2026-12-31";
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

/** The name Claude Code gives a tool after `mcp__<server>__`. */
const shownName = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, "_");

const nameCharacters: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/name-characters",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: docs(
    `${DOCS}#plugin-provided-mcp-servers`,
    "any character outside `A-Z`, `a-z`, `0-9`, `_`, and `-` is replaced with `_`",
    OBSERVED_2_1_358,
  ),
  check(tool) {
    const shown = shownName(tool.name);
    if (shown === tool.name) return;
    return {
      message: `Claude Code shows \`${tool.name}\` to Claude as \`${shown}\`, replacing characters outside \`A-Z\`, \`a-z\`, \`0-9\`, \`_\` and \`-\`.`,
      fix: "Use only letters, digits, `_` and `-` in the tool name if Claude should see it unchanged.",
      pointer: "/name",
    };
  },
};

const duplicateName: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/duplicate-name",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  // Anthropic publishes nothing about duplicates, so this cites the measurement.
  source: source(
    "https://github.com/words-with-agents/is-mcp-ok/blob/main/src/observations.ts",
    "Of the two tools named `probe_duplicate_name`, Claude Code sent only the first to the API.",
    OBSERVED_2_1_358,
  ),
  check(tool, context) {
    const group = toolsSharingName("claude-code", tool, context, shownName);
    return duplicateNameHit(context, "Claude Code", "first", tool, group, shownName(tool.name));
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
    if (!isRecord(schema)) return;
    // Claude Code removes the root keywords set to `null` before it validates.
    const normalized = Object.fromEntries(
      Object.entries(schema).filter(([, value]) => value !== null),
    );
    if (!declaresDraft2020OrNothing(normalized)) return;
    const errors = draft2020Errors(normalized);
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
  return ROOT_COMBINATORS.filter((keyword) => keyword in schema && schema[keyword] !== null);
}

// Properties and `required` inside the input schema are left to schema-draft-2020-12, and Claude
// Code doesn't look inside the output schema.
const CHECKED_BEFORE_LOADING =
  /^\/(title|description|inputSchema(\/type)?|outputSchema|icons.*|execution.*|_meta)$/;

const invalidTool: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/invalid-tool",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: docs(
    "https://code.claude.com/docs/en/changelog",
    "Fixed an MCP server losing all its tools when one tool is malformed, on Bedrock, Vertex and Foundry, with API keys, and with servers on the newest MCP protocol",
    "2026-12-31",
  ),
  check(tool) {
    const problems = toolShapeProblems(tool).filter(
      (problem) => !problem.omittable && CHECKED_BEFORE_LOADING.test(problem.pointer),
    );
    const [first] = problems;
    if (!first) return;
    return {
      message: `Claude Code leaves \`${tool.name}\` out: ${describeShape(problems)}. Versions before 2.1.349 load no tool from this server, and still show it as connected.`,
      fix: SHAPE_FIX,
      pointer: first.pointer,
      affectedPointers: problems.map((problem) => problem.pointer),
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

// Text the server compares with what Claude sends back; other text only changes how it reads.
const VALUE_KEYWORDS = ["enum", "const", "default", "pattern"];
const NAME_KEYWORDS = [
  "properties",
  "patternProperties",
  "dependentSchemas",
  "dependentRequired",
  "dependencies",
];

/** What Claude Code leaves of a string: its NFKC form, without format, private-use and unassigned characters. */
const normalizedText = (text: string) =>
  text.normalize("NFKC").replace(/[\p{Cf}\p{Co}\p{Cn}]/gu, "");

const normalizedSchemaText: McpClientRule = {
  client: "claude-code",
  rule: "claude-code/normalized-text",
  scope: "tool",
  effect: "rewritten",
  severity: "warn",
  confidence: "high",
  source: source(RELEASE, String.raw`[\p{Cf}\p{Co}\p{Cn}]`, OBSERVED_2_1_358),
  check(tool, context) {
    const pointers: string[] = [];
    function checkNames(names: unknown, path: string) {
      if (!Array.isArray(names)) return;
      names.forEach((name, index) => {
        if (typeof name === "string" && normalizedText(name) !== name)
          pointers.push(inputPointer(`${path}/${index}`));
      });
    }
    for (const { schema, pointer } of cachedSchemaNodes(tool.inputSchema, context)) {
      checkNames(schema.required, `${pointer}/required`);
      for (const keyword of VALUE_KEYWORDS) {
        const text = `${JSON.stringify(schema[keyword])}`;
        if (normalizedText(text) !== text) pointers.push(inputPointer(`${pointer}/${keyword}`));
      }
      for (const keyword of NAME_KEYWORDS) {
        const map = schema[keyword];
        if (!isRecord(map)) continue;
        for (const name of Object.keys(map)) {
          const path = `${pointer}/${keyword}/${escapePointer(name)}`;
          if (normalizedText(name) !== name) pointers.push(inputPointer(path));
          if (keyword === "dependentRequired" || keyword === "dependencies")
            checkNames(map[name], path);
        }
      }
    }
    if (!pointers.length) return;
    return {
      message: `Claude Code rewrites the text in the schema of \`${tool.name}\` to its Unicode NFKC form, such as \`①\` to \`1\`, and removes invisible characters, so Claude sends values the server didn't declare: ${listPointers(pointers)}.`,
      fix: "Use plain characters that NFKC leaves alone in names, `enum`, `const`, `default` and `pattern`, or accept the normalized form on the server too.",
      pointer: pointers[0],
      affectedPointers: pointers,
    };
  },
};

export const claudeCodeRules: McpClientRule[] = [
  toolNameLength,
  propertyName,
  schemaDraft2020,
  invalidTool,
  rootCombinator,
  descriptionLength,
  instructionsLength,
  missingInstructions,
  normalizedSchemaText,
  nameCharacters,
  duplicateName,
  ...claudeCodeResultRules,
];
