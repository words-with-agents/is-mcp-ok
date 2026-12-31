import {
  CODEX_SCHEMA_MAX_BYTES,
  DEFINITION_TABLES,
  type CodexSchemaReduction,
} from "../codex-schema.ts";
import { isRecord } from "../json.ts";
import { escapePointer } from "../schema.ts";
import type { McpClientRule, McpTool } from "../types.ts";
import { codexResultRules } from "./result-rules.ts";
import {
  assumedNote,
  cachedCodexReduction,
  serverName,
  source,
  droppedConstraintsHit,
} from "./shared.ts";

const CODEX =
  "https://github.com/openai/codex/blob/ebd0765aafa255d63ebf690ebdffe0164dc14a0c/codex-rs";
// Codex 0.172.0, where the name-length and structured-content claims were measured.
const CODEX_0_172 =
  "https://github.com/openai/codex/blob/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs";
const OBSERVED = "2026-11-26";
const NAME_LIMIT = 128;

// Keywords outside the JsonSchema struct (types.rs) that constrain a value; Codex drops them all.
const DROPPED_CONSTRAINTS = new Set([
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "maxItems",
  "uniqueItems",
  "minProperties",
  "maxProperties",
  "default",
  "not",
  "if",
  "then",
  "else",
  "prefixItems",
  "additionalItems",
  "unevaluatedItems",
  "contains",
  "minContains",
  "maxContains",
  "patternProperties",
  "propertyNames",
  "unevaluatedProperties",
  "dependentRequired",
  "dependentSchemas",
  "dependencies",
]);
const KEPT_STRUCTURE = new Set([
  "properties",
  "items",
  "additionalProperties",
  "anyOf",
  "oneOf",
  "allOf",
  "$defs",
  "definitions",
]);

const PASS_EFFECTS = {
  "strip-descriptions": "strips every description from the schema",
  "drop-definitions": "drops `$defs` and `definitions`, replacing references with `{}`",
  "collapse-deep-objects": "replaces objects nested deeper than three levels with `{}`",
  "prune-compositions": "replaces every `anyOf`, `oneOf` and `allOf` with `{}`",
} as const;

const schemaSize: McpClientRule = {
  client: "codex",
  rule: "codex/schema-size",
  scope: "tool",
  effect: "stripped",
  severity: "warn",
  confidence: "high",
  source: source(
    `${CODEX}/tools/src/json_schema/compaction.rs#L16-L46`,
    "// Measure compact normalized JSON in UTF-8 bytes.\npub(crate) const DEFAULT_COMPACT_TOOL_SCHEMA_BYTES: usize = 5_000;",
  ),
  check(tool, context) {
    const reduction = cachedCodexReduction(tool.inputSchema, context);
    if (!reduction?.passes.length) return;
    const effects = reduction.passes.map((pass) => PASS_EFFECTS[pass]).join(", then ");
    return {
      message: `Codex ${effects} for \`${tool.name}\`: its input schema is ${reduction.bytes} bytes of compact JSON after Codex's reduction, over the 5,000-byte default.`,
      fix: "Shrink the input schema below 5,000 bytes: shorter property descriptions, fewer nested objects, details in the tool description.",
      pointer: "/inputSchema",
      measured: { value: reduction.bytes, limit: CODEX_SCHEMA_MAX_BYTES, unit: "bytes" },
    };
  },
};

/** Pointers of the root definitions Codex removes because nothing refers to them. */
function unusedDefinitions(tool: McpTool, reduction: CodexSchemaReduction | undefined) {
  const unused = new Set<string>();
  if (!reduction) return unused;
  for (const table of DEFINITION_TABLES) {
    const definitions = tool.inputSchema?.[table];
    if (!isRecord(definitions)) continue;
    const kept = reduction.schema[table];
    for (const name of Object.keys(definitions))
      if (!isRecord(kept) || !Object.hasOwn(kept, name))
        unused.add(`/${table}/${escapePointer(name)}`);
  }
  return unused;
}

const droppedConstraints: McpClientRule = {
  client: "codex",
  rule: "codex/dropped-constraints",
  scope: "tool",
  effect: "stripped",
  severity: "info",
  confidence: "high",
  source: source(
    `${CODEX}/tools/src/json_schema_tests.rs#L226-L241`,
    'let schema = parse_tool_input_schema(&serde_json::json!({\n        "minimum": 1\n    }))\n    .expect("parse schema");\n\n    assert_eq!(schema, JsonSchema::number(/*description*/ None));',
  ),
  check(tool, context) {
    const reduction = cachedCodexReduction(tool.inputSchema, context);
    return droppedConstraintsHit(
      "Codex drops",
      tool,
      DROPPED_CONSTRAINTS,
      KEPT_STRUCTURE,
      !reduction?.passes.includes("strip-descriptions"),
      context,
      unusedDefinitions(tool, reduction),
    );
  },
};

const nameCharacters: McpClientRule = {
  client: "codex",
  rule: "codex/name-characters",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${CODEX}/codex-mcp/src/mcp/mod.rs#L655-L672`,
    "/// MCP server/tool names are user-controlled, so sanitize the fully-qualified\n/// name we expose to the model by replacing any disallowed character with `_`.",
  ),
  check(tool) {
    if (/^[A-Za-z0-9_]+$/.test(tool.name)) return;
    const rewritten = tool.name.replace(/[^A-Za-z0-9_]/g, "_");
    return {
      message: `Codex shows \`${tool.name}\` to the model as \`${rewritten}\`, replacing characters outside \`A-Z\`, \`a-z\`, \`0-9\` and \`_\`.`,
      fix: "Use only letters, digits and `_` in the tool name if the model should see it unchanged.",
      pointer: "/name",
    };
  },
};

const nameLength: McpClientRule = {
  client: "codex",
  rule: "codex/name-length",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "high",
  source: source(
    `${CODEX_0_172}/codex-mcp/src/tools.rs#L267-L273`,
    'const MAX_TOOL_NAME_LENGTH: usize = 128;\nconst CALLABLE_NAME_HASH_LEN: usize = 12;\nfn callable_namespace_with_prefix(namespace: &str, prefix_mcp_tool_names: bool) -> String {\n    if !prefix_mcp_tool_names || namespace.starts_with(LEGACY_MCP_TOOL_NAME_PREFIX) {\n        namespace.to_string()\n    } else {\n        format!("{LEGACY_MCP_TOOL_NAME_PREFIX}{namespace}")',
    OBSERVED,
  ),
  check(tool, context) {
    const server = serverName(context);
    // Codex replaces each disallowed character with one `_`, so sanitizing keeps the length.
    const length = Array.from(`mcp__${server.name}__${tool.name}`).length;
    if (length <= NAME_LIMIT) return;
    return {
      message: `Codex cuts the name of \`${tool.name}\` to 128 characters, ending in a 12-character hash: \`mcp__<server>__${tool.name}\` is ${length} characters${assumedNote(server)}.`,
      fix: "Shorten the tool name so `mcp__<server>__<tool>` stays within 128 characters.",
      pointer: "/name",
      measured: { value: length, limit: NAME_LIMIT, unit: "characters" },
    };
  },
};

export const codexRules: McpClientRule[] = [
  schemaSize,
  droppedConstraints,
  nameCharacters,
  nameLength,
  ...codexResultRules,
];
