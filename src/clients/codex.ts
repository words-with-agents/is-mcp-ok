import {
  CODEX_SCHEMA_MAX_BYTES,
  DEFINITION_TABLES,
  codexParseFailure,
  type CodexSchemaReduction,
} from "../codex-schema.ts";
import { isRecord } from "../json.ts";
import { escapePointer, type IndexedSchemaNode } from "../schema.ts";
import { describeShape, SHAPE_FIX, toolShapeProblems } from "../tool-shape.ts";
import type { McpClientRule, McpTool } from "../types.ts";
import { codexResultRules } from "./result-rules.ts";
import {
  assumedNote,
  UNIQUE_NAME_FIX,
  duplicateNameHit,
  cachedCodexReduction,
  inputPointer,
  listPointers,
  schemaNodesVia,
  serverName,
  source,
  droppedConstraintsHit,
  firstName,
  toolsSharingName,
} from "./shared.ts";

const CODEX =
  "https://github.com/openai/codex/blob/ebd0765aafa255d63ebf690ebdffe0164dc14a0c/codex-rs";
// Codex 0.172.0, where the name-length and structured-content claims were measured.
const CODEX_0_172 =
  "https://github.com/openai/codex/blob/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs";
const OBSERVED = "2026-11-26";
// Codex 0.180.0, where the untyped, assumed-string, duplicate-name, invalid-tool and
// unsupported-schema rules were measured.
const CODEX_0_180 =
  "https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs";
const OBSERVED_0_180 = "2026-12-31";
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

/** What Codex made of the subschema at `pointer`, or undefined when it removed it. */
function sentAt(schema: unknown, pointer: string): unknown {
  let sent = schema;
  for (const token of pointer.split("/").slice(1)) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(sent)) sent = sent[Number(key)];
    else if (isRecord(sent) && Object.hasOwn(sent, key)) sent = sent[key];
    else return undefined;
  }
  return sent;
}

const untypedSchema: McpClientRule = {
  client: "codex",
  rule: "codex/untyped-schema",
  scope: "tool",
  effect: "stripped",
  severity: "warn",
  confidence: "high",
  source: source(
    `${CODEX_0_180}/tools/src/json_schema.rs#L237`,
    'map.retain(|key, value| key == "encrypted" && value.as_bool() == Some(true));',
    OBSERVED_0_180,
  ),
  check(tool, context) {
    const reduction = cachedCodexReduction(tool.inputSchema, context);
    // Compaction strips every description, which `codex/schema-size` reports.
    if (!reduction || reduction.passes.includes("strip-descriptions")) return;
    const pointers: string[] = [];
    for (const { schema, pointer } of schemaNodesVia(tool, KEPT_STRUCTURE, context)) {
      if (typeof schema.description !== "string" || !schema.description.trim()) continue;
      const sent = sentAt(reduction.schema, pointer);
      if (isRecord(sent) && Object.keys(sent).length === 0)
        pointers.push(inputPointer(`${pointer}/description`));
    }
    if (!pointers.length) return;
    return {
      message: `Codex clears each schema of \`${tool.name}\` that has no type it knows, so the model never sees these descriptions: ${listPointers(pointers)}.`,
      fix: 'Give the schema a `type`. If it takes any value, list them all and add `items`: `"type": ["string", "number", "boolean", "object", "array", "null"], "items": {}`.',
      pointer: pointers[0],
      affectedPointers: pointers,
    };
  },
};

/** Whether Codex reads this schema as a string, or as an array of strings, though it isn't one. */
function assumesString(schema: Record<string, unknown>, sent: unknown): boolean {
  if (!isRecord(sent)) return false;
  if (isRecord(sent.items) && !("items" in schema)) return true;
  const values = "const" in schema ? [schema.const] : schema.enum;
  return (
    sent.type === "string" &&
    schema.type === undefined &&
    Array.isArray(values) &&
    values.some((value) => typeof value !== "string")
  );
}

/** Pointers of the `true` and `false` schemas directly under a node. */
function booleanSchemas({ schema, pointer }: IndexedSchemaNode): string[] {
  const pointers: string[] = [];
  for (const keyword of KEPT_STRUCTURE) {
    // Codex keeps a boolean `additionalProperties`.
    if (keyword === "additionalProperties") continue;
    const value = schema[keyword];
    if (typeof value === "boolean") pointers.push(`${pointer}/${keyword}`);
    else if (keyword !== "items" && typeof value === "object" && value !== null)
      for (const [key, child] of Object.entries(value))
        if (typeof child === "boolean")
          pointers.push(`${pointer}/${keyword}/${escapePointer(key)}`);
  }
  return pointers;
}

const assumedString: McpClientRule = {
  client: "codex",
  rule: "codex/assumed-string",
  scope: "tool",
  effect: "rewritten",
  severity: "warn",
  confidence: "high",
  source: source(
    `${CODEX_0_180}/tools/src/json_schema.rs#L163-L165`,
    '// JSON Schema boolean form: true/false. Coerce to an accept-all string.\n            *value = json!({ "type": "string" });',
    OBSERVED_0_180,
  ),
  check(tool, context) {
    const sent = cachedCodexReduction(tool.inputSchema, context)?.compacted;
    if (!sent) return;
    const pointers: string[] = [];
    for (const node of schemaNodesVia(tool, KEPT_STRUCTURE, context)) {
      if (assumesString(node.schema, sentAt(sent, node.pointer)))
        pointers.push(inputPointer(node.pointer));
      for (const pointer of booleanSchemas(node))
        if (sentAt(sent, pointer) !== undefined) pointers.push(inputPointer(pointer));
    }
    if (!pointers.length) return;
    return {
      message: `Codex fills in \`type: "string"\` where the schema of \`${tool.name}\` leaves the type or an array's \`items\` open, so the model sends strings: ${listPointers(pointers)}.`,
      fix: "Declare the `type` of the values, and `items` on every array.",
      pointer: pointers[0],
      affectedPointers: pointers,
    };
  },
};
const shownName = (name: string) => name.replace(/[^A-Za-z0-9_]/g, "_");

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
  check(tool, context) {
    if (!firstName(context, "codex", tool.name)) return;
    const shown = shownName(tool.name);
    const other = toolsSharingName("codex", tool, context, shownName).find(
      ({ name }) => name !== tool.name,
    );
    if (other)
      return {
        message: `Codex shows \`${tool.name}\` to the model as \`${shown}\` followed by a 12-character hash, because \`${other.name}\` gets the same name once characters outside \`A-Z\`, \`a-z\`, \`0-9\` and \`_\` become \`_\`.`,
        fix: UNIQUE_NAME_FIX,
        pointer: "/name",
      };
    if (shown === tool.name) return;
    return {
      message: `Codex shows \`${tool.name}\` to the model as \`${shown}\`, replacing characters outside \`A-Z\`, \`a-z\`, \`0-9\` and \`_\`.`,
      fix: "Use only letters, digits and `_` in the tool name if the model should see it unchanged.",
      pointer: "/name",
    };
  },
};

const duplicateName: McpClientRule = {
  client: "codex",
  rule: "codex/duplicate-name",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    `${CODEX_0_180}/codex-mcp/src/tools.rs#L200-L203`,
    'if !seen_raw_names.insert(raw_tool_identity.clone()) {\n            warn!("skipping duplicated tool {}", tool.tool.name);\n            continue;',
    OBSERVED_0_180,
  ),
  check(tool, context) {
    const group = toolsSharingName("raw", tool, context, (name) => name);
    return duplicateNameHit(context, "Codex", "first", tool, group, tool.name);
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

// rmcp accepts any object as the input schema, so the rest of it is left to unsupported-schema, and
// it ignores `execution` it can't read.
const PARSED_BY_RMCP = /^\/(title|description|inputSchema|outputSchema|icons.*|_meta)$/;

const invalidTool: McpClientRule = {
  client: "codex",
  rule: "codex/invalid-tool",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    "https://github.com/modelcontextprotocol/rust-sdk/blob/3a03a8418e431cea9329c0956e4f680c99e6047b/crates/rmcp/src/model/tool.rs#L17-L40",
    "pub struct Tool",
    "2026-12-31",
  ),
  check(tool) {
    const problems = toolShapeProblems(tool).filter(
      (problem) => !problem.omittable && PARSED_BY_RMCP.test(problem.pointer),
    );
    const [first] = problems;
    if (!first) return;
    return {
      message: `Codex fails to list this server's tools, so none of them load: in \`${tool.name}\`, ${describeShape(problems)}, and its MCP client rejects the whole \`tools/list\` result.`,
      fix: SHAPE_FIX,
      pointer: first.pointer,
      affectedPointers: problems.map((problem) => problem.pointer),
    };
  },
};

const unsupportedSchema: McpClientRule = {
  client: "codex",
  rule: "codex/unsupported-schema",
  scope: "tool",
  effect: "excluded",
  severity: "error",
  confidence: "high",
  source: source(
    `${CODEX_0_180}/core/src/mcp_tool_exposure.rs#L207-L210`,
    'warn!("Skipping MCP tool `{tool_name}`: failed to build tool spec: {err}");',
    OBSERVED_0_180,
  ),
  check(tool, context) {
    if (!isRecord(tool.inputSchema) || cachedCodexReduction(tool.inputSchema, context)) return;
    const failure = codexParseFailure(tool.inputSchema);
    if (failure === undefined) return;
    const pointer = `/inputSchema${failure}`;
    return {
      message: `Codex leaves \`${tool.name}\` out: it can't read \`${pointer}\`, whose value has the wrong type.`,
      fix: "Give each keyword of the input schema the type JSON Schema defines, and write each property as a schema object.",
      pointer,
    };
  },
};

export const codexRules: McpClientRule[] = [
  schemaSize,
  droppedConstraints,
  untypedSchema,
  assumedString,
  nameCharacters,
  duplicateName,
  nameLength,
  invalidTool,
  unsupportedSchema,
  ...codexResultRules,
];
