/**
 * Codex's reduction of an MCP tool's input schema to the JSON Schema subset it sends the model,
 * ported from codex-rs/tools/src/json_schema.rs, json_schema/types.rs, json_schema/traversal.rs,
 * json_schema/compaction.rs and mcp_tool.rs at openai/codex@ebd0765. Keep the pass order and byte
 * accounting identical to the Rust code: Codex measures the subset, not the server's schema.
 */

import { escapePointer } from "./schema.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export const CODEX_SCHEMA_MAX_BYTES = 5_000;
const MAX_COMPACT_DEPTH = 3;
export const DEFINITION_TABLES = ["$defs", "definitions"] as const;
const CHILD_KEYS = ["items", "anyOf", "oneOf", "allOf"] as const;
const COMPOSITION_KEYS = ["anyOf", "oneOf", "allOf"] as const;
const PRIMITIVE_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "integer",
  "object",
  "array",
  "null",
]);

type CodexCompactionPass =
  | "strip-descriptions"
  | "drop-definitions"
  | "collapse-deep-objects"
  | "prune-compositions";

export interface CodexSchemaReduction {
  /** The subset Codex would send before compaction. */
  schema: JsonObject;
  /** UTF-8 bytes of `schema` as compact JSON. */
  bytes: number;
  /** Compaction passes Codex runs because the subset is over budget, in order. */
  passes: CodexCompactionPass[];
  /** The schema the model finally sees. */
  compacted: JsonObject;
}

/**
 * Returns what Codex does to `inputSchema`, or undefined when Codex can't parse it and drops the
 * tool; `codexParseFailure` then says where.
 */
export function reduceCodexInputSchema(
  inputSchema: unknown,
  maxBytes = CODEX_SCHEMA_MAX_BYTES,
): CodexSchemaReduction | undefined {
  let working = sanitized(inputSchema);
  if (working === undefined) return undefined;

  const passes: CodexCompactionPass[] = [];
  try {
    let schema = toSubset(working);
    let bytes = jsonBytes(schema);
    const first = { schema, bytes };
    for (const [name, pass] of COMPACTION_PASSES) {
      if (bytes <= maxBytes) break;
      passes.push(name);
      working = pass(working);
      schema = toSubset(working);
      bytes = jsonBytes(schema);
    }
    return { ...first, passes, compacted: schema };
  } catch {
    // `toSubset` throws when Codex couldn't parse the schema, so it drops the tool.
    return undefined;
  }
}

/** Where Codex fails to parse `inputSchema`, as a JSON Pointer, or undefined when it can. */
export function codexParseFailure(inputSchema: unknown): string | undefined {
  const working = sanitized(inputSchema);
  if (working === undefined) return undefined;
  try {
    toSubset(working);
    return undefined;
  } catch (error) {
    if (error instanceof UnsupportedSchema) return error.pointer;
    throw error;
  }
}

/** The schema as Codex deserializes it: rewritten to its subset, without unused definitions. */
function sanitized(inputSchema: unknown): Json | undefined {
  if (!isJsonObject(inputSchema)) return undefined;
  const value = cloneJsonObject(inputSchema);
  if (value.properties === undefined || value.properties === null) value.properties = {};
  let working: Json = value;
  sanitize(working, (next) => (working = next));
  pruneUnreachableDefinitions(working);
  return working;
}

function cloneJson(value: Json): Json {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(cloneJson);
  return cloneJsonObject(value);
}

function cloneJsonObject(source: JsonObject): JsonObject {
  const copy: JsonObject = Object.create(null);
  for (const key in source) {
    if (Object.hasOwn(source, key)) copy[key] = cloneJson(source[key]!);
  }
  return copy;
}

// JSON.stringify escapes every byte below 0x20, so printable ASCII matches every 1-byte output.
const NON_ASCII = /[^\u0020-\u007E]/;

function jsonBytes(value: unknown): number {
  const text = JSON.stringify(value);
  if (!NON_ASCII.test(text)) return text.length;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes++;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** Sanitizes the member `key` of `map`, when it has one. */
function sanitizeMember(map: JsonObject, key: string): void {
  const child = map[key];
  if (child !== undefined) sanitize(child, (next) => (map[key] = next));
}

// sanitize_json_schema: rewrites in place; `replace` swaps the current node.
function sanitize(value: Json, replace: (next: Json) => void): void {
  if (typeof value === "boolean") {
    replace({ type: "string" });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => sanitize(item, (next) => (value[index] = next)));
    return;
  }
  if (!isJsonObject(value)) return;
  const map = value;
  if (isJsonObject(map.properties))
    for (const key of Object.keys(map.properties)) sanitizeMember(map.properties, key);
  sanitizeMember(map, "items");
  if (typeof map.additionalProperties !== "boolean") sanitizeMember(map, "additionalProperties");
  sanitizeMember(map, "prefixItems");
  for (const key of COMPOSITION_KEYS) sanitizeMember(map, key);
  for (const table of DEFINITION_TABLES) {
    if (!(table in map)) continue;
    const definitions = map[table];
    if (!isJsonObject(definitions)) {
      delete map[table];
      continue;
    }
    for (const key of Object.keys(definitions)) sanitizeMember(definitions, key);
  }

  const constant = map.const;
  if (constant !== undefined) {
    map.enum = [constant];
    delete map.const;
  }

  const types = normalizedTypes(map);
  if (types.length === 0 && ("$ref" in map || COMPOSITION_KEYS.some((key) => key in map))) return;
  if (types.length === 0) {
    if ("properties" in map || "required" in map || "additionalProperties" in map)
      types.push("object");
    else if ("items" in map || "prefixItems" in map) types.push("array");
    else if ("enum" in map || "format" in map) types.push("string");
    else if (
      ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"].some(
        (key) => key in map,
      )
    )
      types.push("number");
    else {
      for (const key of Object.keys(map)) delete map[key];
      return;
    }
  }
  const [only, ...others] = types;
  map.type = only !== undefined && others.length === 0 ? only : types;
  if (types.includes("object") && !("properties" in map)) map.properties = {};
  if (types.includes("array") && !("items" in map)) map.items = { type: "string" };
}

function normalizedTypes(map: JsonObject): string[] {
  const type = map.type;
  if (typeof type === "string") return PRIMITIVE_TYPES.has(type) ? [type] : [];
  if (Array.isArray(type))
    return type.filter(
      (item): item is string => typeof item === "string" && PRIMITIVE_TYPES.has(item),
    );
  return [];
}

// for_each_schema_child: properties values, items/anyOf/oneOf/allOf, schema-valued additionalProperties.
function schemaChildren(map: JsonObject, includeDefinitions: boolean): [JsonObject, string][] {
  const children: [JsonObject, string][] = [];
  if (isJsonObject(map.properties))
    for (const key of Object.keys(map.properties)) children.push([map.properties, key]);
  for (const key of CHILD_KEYS) if (key in map) children.push([map, key]);
  if ("additionalProperties" in map && typeof map.additionalProperties !== "boolean")
    children.push([map, "additionalProperties"]);
  if (includeDefinitions)
    for (const table of DEFINITION_TABLES) {
      const definitions = map[table];
      if (isJsonObject(definitions))
        for (const key of Object.keys(definitions)) children.push([definitions, key]);
    }
  return children;
}

function visitJson(
  value: Json,
  replace: (next: Json) => void,
  onObject: (map: JsonObject, replace: (next: Json) => void) => boolean,
  includeDefinitions: boolean,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      visitJson(item, (next) => (value[index] = next), onObject, includeDefinitions),
    );
    return;
  }
  if (!isJsonObject(value)) return;
  if (!onObject(value, replace)) return;
  for (const [parent, key] of schemaChildren(value, includeDefinitions)) {
    const child = parent[key];
    if (child !== undefined)
      visitJson(child, (next) => (parent[key] = next), onObject, includeDefinitions);
  }
}

function pruneUnreachableDefinitions(value: Json): void {
  if (!isJsonObject(value)) return;
  const reachable = new Set<string>();
  const pending: [string, string][] = [];
  const collectOutside = (node: Json): void => {
    visitJson(
      node,
      () => {},
      (map) => {
        const ref = definitionRef(map.$ref);
        if (ref) pending.push(ref);
        return true;
      },
      false,
    );
  };
  collectOutside(value);
  for (let ref = pending.pop(); ref; ref = pending.pop()) {
    const [table, name] = ref;
    const id = `${table}\0${name}`;
    if (reachable.has(id)) continue;
    reachable.add(id);
    const definitions = value[table];
    const definition = isJsonObject(definitions) ? definitions[name] : undefined;
    if (definition !== undefined) collectAllRefs(definition, pending);
  }
  for (const table of DEFINITION_TABLES) {
    const definitions = value[table];
    if (!isJsonObject(definitions)) continue;
    for (const name of Object.keys(definitions))
      if (!reachable.has(`${table}\0${name}`)) delete definitions[name];
    if (Object.keys(definitions).length === 0) delete value[table];
  }
}

function collectAllRefs(value: Json, refs: [string, string][]): void {
  if (Array.isArray(value)) for (const item of value) collectAllRefs(item, refs);
  else if (isJsonObject(value)) {
    const ref = definitionRef(value.$ref);
    if (ref) refs.push(ref);
    for (const child of Object.values(value)) collectAllRefs(child, refs);
  }
}

// parse_local_definition_ref: `#/$defs/<name>/...` or `#/definitions/<name>/...`, percent-decoded.
function definitionRef(ref: Json | undefined): [string, string] | undefined {
  if (typeof ref !== "string" || !ref.startsWith("#")) return undefined;
  let pointer: string;
  try {
    pointer = decodeURIComponent(ref.slice(1));
  } catch {
    // A malformed escape is not a reference to a local definition.
    return undefined;
  }
  if (!pointer.startsWith("/")) return undefined;
  const tokens = pointer
    .slice(1)
    .split("/")
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
  const [head, name] = tokens;
  const table = DEFINITION_TABLES.find((candidate) => candidate === head);
  if (!table || name === undefined) return undefined;
  return [table, name];
}

const COMPACTION_PASSES: [CodexCompactionPass, (value: Json) => Json][] = [
  [
    "strip-descriptions",
    (value) => {
      visitJson(
        value,
        () => {},
        (map) => {
          delete map.description;
          return true;
        },
        true,
      );
      return value;
    },
  ],
  [
    "drop-definitions",
    (value) => {
      let root = value;
      visitJson(
        value,
        (next) => (root = next),
        (map, replace) => {
          if (definitionRef(map.$ref)) {
            replace({});
            return false;
          }
          return true;
        },
        false,
      );
      if (isJsonObject(root)) for (const table of DEFINITION_TABLES) delete root[table];
      return root;
    },
  ],
  [
    "collapse-deep-objects",
    (value) => {
      collapseDeep(value, 0, () => {});
      return value;
    },
  ],
  [
    "prune-compositions",
    (value) => {
      let root = value;
      visitJson(
        value,
        (next) => (root = next),
        (map, replace) => {
          if (COMPOSITION_KEYS.some((key) => key in map)) {
            replace({});
            return false;
          }
          return true;
        },
        false,
      );
      return root;
    },
  ],
];

// The root is depth 0 and an array of schemas keeps its parent's depth, as in the Rust code.
function collapseDeep(value: Json, depth: number, replace: (next: Json) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collapseDeep(item, depth, (next) => (value[index] = next)));
    return;
  }
  if (!isJsonObject(value)) return;
  if (depth >= MAX_COMPACT_DEPTH && isComplex(value)) {
    replace({});
    return;
  }
  for (const [parent, key] of schemaChildren(value, false)) {
    const child = parent[key];
    if (child !== undefined) collapseDeep(child, depth + 1, (next) => (parent[key] = next));
  }
}

function isComplex(map: JsonObject): boolean {
  return (
    CHILD_KEYS.some((key) => key in map) ||
    "properties" in map ||
    "additionalProperties" in map ||
    "$ref" in map
  );
}

class UnsupportedSchema extends Error {
  readonly pointer: string;
  constructor(pointer: string) {
    super(pointer);
    this.pointer = pointer;
  }
}

/** Deserializes into Codex's `JsonSchema` struct and back: unknown keywords vanish, wrong shapes throw. */
function toSubset(value: Json, pointer = ""): JsonObject {
  if (!isJsonObject(value)) throw new UnsupportedSchema(pointer);
  const out: JsonObject = {};
  const string = (key: string) => {
    const field = value[key];
    if (field === undefined || field === null) return;
    if (typeof field !== "string") throw new UnsupportedSchema(`${pointer}/${key}`);
    out[key] = field;
  };
  string("$ref");
  const type = value.type;
  if (type !== undefined && type !== null) {
    const valid = (item: Json) => typeof item === "string" && PRIMITIVE_TYPES.has(item);
    if (Array.isArray(type) ? !type.every(valid) : !valid(type))
      throw new UnsupportedSchema(`${pointer}/type`);
    out.type = type;
  }
  string("description");
  if (value.encrypted !== undefined && value.encrypted !== null) {
    if (typeof value.encrypted !== "boolean") throw new UnsupportedSchema(`${pointer}/encrypted`);
    out.encrypted = value.encrypted;
  }
  if (value.enum !== undefined && value.enum !== null) {
    if (!Array.isArray(value.enum)) throw new UnsupportedSchema(`${pointer}/enum`);
    out.enum = value.enum;
  }
  if (value.items !== undefined && value.items !== null)
    out.items = toSubset(value.items, `${pointer}/items`);
  if (value.minItems !== undefined && value.minItems !== null) {
    if (
      typeof value.minItems !== "number" ||
      !Number.isInteger(value.minItems) ||
      value.minItems < 0
    )
      throw new UnsupportedSchema(`${pointer}/minItems`);
    out.minItems = value.minItems;
  }
  if (value.properties !== undefined && value.properties !== null)
    out.properties = subsetMap(value.properties, `${pointer}/properties`);
  if (value.required !== undefined && value.required !== null) {
    if (!Array.isArray(value.required) || !value.required.every((item) => typeof item === "string"))
      throw new UnsupportedSchema(`${pointer}/required`);
    out.required = value.required;
  }
  const additional = value.additionalProperties;
  if (additional !== undefined && additional !== null)
    out.additionalProperties =
      typeof additional === "boolean"
        ? additional
        : toSubset(additional, `${pointer}/additionalProperties`);
  for (const key of COMPOSITION_KEYS) {
    const list = value[key];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) throw new UnsupportedSchema(`${pointer}/${key}`);
    out[key] = list.map((item, index) => toSubset(item, `${pointer}/${key}/${index}`));
  }
  for (const table of DEFINITION_TABLES)
    if (value[table] !== undefined && value[table] !== null)
      out[table] = subsetMap(value[table], `${pointer}/${table}`);
  return out;
}

function subsetMap(value: Json, pointer: string): JsonObject {
  if (!isJsonObject(value)) throw new UnsupportedSchema(pointer);
  const out: JsonObject = Object.create(null);
  for (const [key, child] of Object.entries(value))
    out[key] = toSubset(child, `${pointer}/${escapePointer(key)}`);
  return out;
}

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
