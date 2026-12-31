import { isRecord } from "./json.ts";
import type { McpJsonSchema } from "./types.ts";

const SCHEMA_MAPS = [
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
  "dependencies",
];
const SCHEMA_LISTS = ["anyOf", "oneOf", "allOf", "prefixItems"];
const SCHEMA_VALUES = [
  "items",
  "additionalProperties",
  "unevaluatedProperties",
  "additionalItems",
  "unevaluatedItems",
  "contains",
  "propertyNames",
  "not",
  "if",
  "then",
  "else",
];

const CONTAINER_KEYS = new Set<string>([...SCHEMA_MAPS, ...SCHEMA_LISTS, ...SCHEMA_VALUES]);

export interface SchemaNode {
  schema: McpJsonSchema;
  /** JSON Pointer from the schema root, such as `/properties/limit`. */
  pointer: string;
  /** Property names from the root, for messages, such as `filters.limit`. */
  label: string;
}

export interface IndexedSchemaNode extends SchemaNode {
  /** Schema keyword from `parent` to this node (`undefined` at the root). */
  readonly keyword: string | undefined;
  /** Immediate enclosing subschema node (`undefined` at the root). */
  readonly parent: IndexedSchemaNode | undefined;
  /** Exclusive end index of this node's subtree in the pre-order array. */
  readonly subtreeEnd: number;
}

interface MutableIndexedSchemaNode extends SchemaNode {
  readonly keyword: string | undefined;
  readonly parent: IndexedSchemaNode | undefined;
  subtreeEnd: number;
}

const EMPTY_NODES: readonly IndexedSchemaNode[] = [];

/** Every subschema of `root`, root first, without following `$ref`. */
export function* walkSchema(root: unknown): Generator<SchemaNode> {
  if (!isRecord(root)) return;
  const stack: SchemaNode[] = [{ schema: root, pointer: "", label: "" }];
  for (let node = stack.pop(); node; node = stack.pop()) {
    yield node;
    pushChildren(node, stack, (schema, pointer, label) => ({ schema, pointer, label }));
  }
}

/**
 * Walks `root` once in pre-order DFS and records each node's parent, entering keyword, and
 * subtree boundary so rule checks can filter by keyword path and skip subtrees in O(1).
 */
export function indexSchema(root: unknown): readonly IndexedSchemaNode[] {
  if (!isRecord(root)) return EMPTY_NODES;
  const nodes: IndexedSchemaNode[] = [];
  const open: MutableIndexedSchemaNode[] = [];
  const stack: MutableIndexedSchemaNode[] = [
    { schema: root, pointer: "", label: "", keyword: undefined, parent: undefined, subtreeEnd: 0 },
  ];
  for (let node = stack.pop(); node; node = stack.pop()) {
    for (let top = open.at(-1); top && top !== node.parent; top = open.at(-1)) {
      top.subtreeEnd = nodes.length;
      open.pop();
    }
    nodes.push(node);
    open.push(node);
    pushChildren(node, stack, (schema, pointer, label, keyword) => ({
      schema,
      pointer,
      label,
      keyword,
      parent: node,
      subtreeEnd: 0,
    }));
  }
  for (let top = open.pop(); top; top = open.pop()) top.subtreeEnd = nodes.length;
  return nodes;
}

function pushChildren<T>(
  node: SchemaNode,
  stack: T[],
  create: (schema: McpJsonSchema, pointer: string, label: string, keyword: string) => T,
): void {
  const schema = node.schema;
  let hasContainer = false;
  for (const key in schema) {
    if (Object.hasOwn(schema, key) && CONTAINER_KEYS.has(key)) {
      hasContainer = true;
      break;
    }
  }
  if (!hasContainer) return;
  const start = stack.length;
  for (const keyword of SCHEMA_MAPS) {
    const map = schema[keyword];
    if (!isRecord(map)) continue;
    const property = keyword === "properties";
    for (const key of Object.keys(map)) {
      const child = map[key];
      if (!isRecord(child)) continue;
      stack.push(
        create(
          child,
          `${node.pointer}/${keyword}/${escapePointer(key)}`,
          property ? join(node.label, key) : node.label,
          keyword,
        ),
      );
    }
  }
  for (const keyword of SCHEMA_LISTS) {
    const list = schema[keyword];
    if (!Array.isArray(list)) continue;
    for (let index = 0; index < list.length; index++) {
      const child = list[index];
      if (isRecord(child))
        stack.push(create(child, `${node.pointer}/${keyword}/${index}`, node.label, keyword));
    }
  }
  for (const keyword of SCHEMA_VALUES) {
    const value = schema[keyword];
    if (Array.isArray(value) && keyword === "items") {
      for (let index = 0; index < value.length; index++) {
        const child = value[index];
        if (isRecord(child))
          stack.push(
            create(child, `${node.pointer}/items/${index}`, join(node.label, "[]"), keyword),
          );
      }
    } else if (isRecord(value)) {
      stack.push(
        create(
          value,
          `${node.pointer}/${keyword}`,
          keyword === "items" ? join(node.label, "[]") : node.label,
          keyword,
        ),
      );
    }
  }
  for (let left = start, right = stack.length - 1; left < right; left++, right--) {
    const temp = stack[left]!;
    stack[left] = stack[right]!;
    stack[right] = temp;
  }
}

export function escapePointer(key: string): string {
  return key.replaceAll("~", "~0").replaceAll("/", "~1");
}

function join(parent: string, key: string): string {
  if (key === "[]") return `${parent}[]`;
  return parent ? `${parent}.${key}` : key;
}
