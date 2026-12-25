import { reportableKeys } from "./keys.ts";
import { isRecord } from "./json.ts";
import { indexSchema, type SchemaNode } from "./schema.ts";
import type { McpAdvice, McpJsonSchema, McpTool, McpToolList } from "./types.ts";

/**
 * Phrases that tell the model when to pick a tool: "use this when", "call it before", "if you
 * need", "when the user asks". A precondition such as "you must call X first" doesn't count.
 */
const WHEN =
  /\bwhen to use\b|^(use (this|it|when|to|for)|call (this|when|it)|when |if you|for (questions|requests|when)|best for|prefer)|\b(use|call) (this|it)( tool| function)? (when|to|for|before|after|instead|if|first)\b|\buse when\b|\b(must|should) (call|use) (this|it)( tool| function)? (before|after|first|when)\b|\bmust call\b[^.]{0,80}\bbefore\b|\buse [^.]{1,40} (instead|first)\b|\bif you need\b|\bwhen (you|the user|users) (need|want|ask)/i;

/** Below this many characters a description has no room for what the tool does and when to use it. */
const SHORT_DESCRIPTION = 40;

/** Above this many tools, clients that load the full catalog up front carry more schemas. */
const MAX_TOOLS = 30;

/** Capitals the model reads as pressure: the boosters written for models that under-triggered. */
const SHOUTS = /\b(MUST|NEVER|ALWAYS|IMPORTANT|CRITICAL)\b/;

/**
 * An example block, or a call written out, which the model copies literally. The indent excludes
 * line breaks, or each blank line would rescan every one after it.
 */
const EXAMPLE =
  /<example|```|^[^\S\n\r\u2028\u2029]*(example|examples|usage|sample)( calls?| invocations?| usage)?\s*:|\bexample (calls?|invocations?|usage)\b/im;

/** The `list/*` rules on a server's `initialize` and `tools/list`, such as `list/description-no-when`. */
export function listAdvice(list: McpToolList): McpAdvice[] {
  const advice: McpAdvice[] = [];
  if (list.initialize && !list.initialize.instructions?.trim()) {
    advice.push({
      rule: "list/no-instructions",
      severity: "info",
      message: "The server's initialize result has no instructions.",
      fix: "Add `instructions` to the initialize result: what the server is for, and which tool to call first.",
    });
  }
  if (list.tools.length > MAX_TOOLS) {
    advice.push({
      rule: "list/too-many-tools",
      severity: "info",
      message: `The server lists ${list.tools.length} tools, more than ${MAX_TOOLS}.`,
      fix: "Merge tools that overlap, or split the server by task, so each client loads fewer than 30 tools.",
      count: list.tools.length,
    });
  }
  for (const tool of list.tools) {
    const description = typeof tool.description === "string" ? tool.description : "";
    const outputNodes = indexSchema(tool.outputSchema);
    pushDescriptionNoWhen(advice, tool, description);
    pushDescriptionShort(advice, tool, description);
    pushDescriptionShouts(advice, tool, description);
    pushDescriptionExample(advice, tool, description);
    pushParameterNoDescription(advice, tool);
    pushOutputKeyAdvice(advice, tool, outputNodes);
    pushOutputOpenObject(advice, tool, outputNodes);
  }
  pushConceptSpellings(advice, list.tools);
  return advice;
}

function pushDescriptionNoWhen(advice: McpAdvice[], tool: McpTool, description: string): void {
  if (WHEN.test(description)) return;
  advice.push({
    rule: "list/description-no-when",
    severity: "info",
    tool: tool.name,
    pointer: "/description",
    message: "The description never says when to use the tool.",
    fix: 'Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.',
  });
}

function pushDescriptionShort(advice: McpAdvice[], tool: McpTool, description: string): void {
  const length = description.trim().length;
  // A missing description is `list/description-no-when`'s and the client rules' to report.
  if (length === 0 || length >= SHORT_DESCRIPTION) return;
  advice.push({
    rule: "list/description-short",
    severity: "info",
    tool: tool.name,
    pointer: "/description",
    message: `The description is under ${SHORT_DESCRIPTION} characters, too short to say what the tool does and when to use it.`,
    fix: "Write a few sentences: what the tool does, when to use it and when not to, what it returns, and what its limits are.",
  });
}

function pushDescriptionShouts(advice: McpAdvice[], tool: McpTool, description: string): void {
  if (!SHOUTS.test(description)) return;
  advice.push({
    rule: "list/description-shouts",
    severity: "info",
    tool: tool.name,
    pointer: "/description",
    message:
      "The description uses capitals for emphasis, such as MUST or NEVER, which makes current models over-apply it.",
    fix: "State the rule once in plain case, with the reason, or drop it when the tool's behavior already enforces it.",
  });
}

function pushDescriptionExample(advice: McpAdvice[], tool: McpTool, description: string): void {
  const ownCall =
    tool.name !== "" &&
    description.includes(tool.name) &&
    new RegExp(`(?<![\\w.-])${escapeRegExp(tool.name)}\\s*\\(`).test(description);
  if (!ownCall && !EXAMPLE.test(description)) return;
  advice.push({
    rule: "list/description-example",
    severity: "info",
    tool: tool.name,
    pointer: "/description",
    message:
      "The description has an example call, which the model copies literally and which costs tokens when the description is loaded.",
    fix: "Describe each parameter in its schema, and use enums or formats that carry the intent, instead of showing a call.",
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pushParameterNoDescription(advice: McpAdvice[], tool: McpTool): void {
  const properties = tool.inputSchema?.properties;
  if (!isRecord(properties)) return;
  const bare: string[] = [];
  for (const name of Object.keys(properties)) {
    const schema = properties[name];
    if (!isRecord(schema) || typeof schema.description !== "string" || !schema.description.trim())
      bare.push(name);
  }
  if (bare.length === 0) return;
  advice.push({
    rule: "list/parameter-no-description",
    severity: "info",
    tool: tool.name,
    pointer: "/inputSchema/properties",
    message:
      bare.length === 1
        ? "An input parameter has no description."
        : `${bare.length} input parameters have no description.`,
    fix: "Add a `description` to each parameter: what it means, its format or unit, and what happens when it is left out.",
    ...keyFields(bare),
  });
}

type KeyStyle = "dotted" | "snake" | "camel" | "kebab";

function keyStyle(key: string): KeyStyle | undefined {
  if (key.includes(".")) return "dotted";
  // `_meta` or `__typename` is one word with a marker, not snake_case.
  const word = key.replace(/^[_$]+|_+$/g, "");
  if (word.includes("_")) return "snake";
  if (/[a-z\d][A-Z]/.test(word)) return "camel";
  if (word.includes("-")) return "kebab";
  return undefined;
}

/** Every property name declared anywhere in a schema, in walk order, without duplicates. */
function propertyNames(nodes: Iterable<SchemaNode>): string[] {
  const names = new Set<string>();
  for (const node of nodes) {
    if (isRecord(node.schema.properties))
      for (const key of Object.keys(node.schema.properties)) names.add(key);
  }
  return [...names];
}

/** `keys` when every name may appear in a report, and always `count`. */
function keyFields(names: string[]): Pick<McpAdvice, "keys" | "count"> {
  const keys = reportableKeys(names);
  return keys ? { keys, count: keys.length } : { count: new Set(names).size };
}

function pushOutputKeyAdvice(
  advice: McpAdvice[],
  tool: McpTool,
  outputNodes: readonly SchemaNode[],
): void {
  const byStyle = new Map<KeyStyle, string[]>();
  for (const key of propertyNames(outputNodes)) {
    const style = keyStyle(key);
    if (!style) continue;
    let list = byStyle.get(style);
    if (!list) byStyle.set(style, (list = []));
    list.push(key);
  }
  const dotted = byStyle.get("dotted");
  if (dotted)
    advice.push({
      rule: "list/output-dotted-keys",
      severity: "info",
      tool: tool.name,
      pointer: "/outputSchema",
      message:
        "The output schema has property names with dots, which read like paths into nested objects.",
      fix: "Nest the object instead of joining its keys with dots, or rename the keys without dots.",
      ...keyFields(dotted),
    });
  const styles = [...byStyle].filter(([style]) => style !== "dotted");
  if (styles.length > 1)
    advice.push({
      rule: "list/output-mixed-keys",
      severity: "info",
      tool: tool.name,
      pointer: "/outputSchema",
      message: `The output schema mixes ${styles.length} key casing styles (${styles
        .map(([style]) => style)
        .join(", ")}).`,
      fix: "Spell every output key in one style, the one the input parameters use.",
      ...keyFields(styles.flatMap(([, keys]) => keys)),
    });
}

/** An object schema that says nothing about its keys: no properties and no typed map. */
function isOpenObject(schema: McpJsonSchema): boolean {
  const type = schema.type;
  if (type !== "object" && !(Array.isArray(type) && type.includes("object"))) return false;
  if (isRecord(schema.properties) && Object.keys(schema.properties).length > 0) return false;
  if (isRecord(schema.patternProperties) && Object.keys(schema.patternProperties).length > 0)
    return false;
  for (const keyword of ["$ref", "anyOf", "oneOf", "allOf", "if"])
    if (schema[keyword] !== undefined) return false;
  const extra = schema.additionalProperties;
  return (
    extra === undefined || extra === true || (isRecord(extra) && Object.keys(extra).length === 0)
  );
}

function pushOutputOpenObject(
  advice: McpAdvice[],
  tool: McpTool,
  outputNodes: readonly SchemaNode[],
): void {
  const pointers: string[] = [];
  for (const node of outputNodes)
    if (isOpenObject(node.schema)) pointers.push(`/outputSchema${node.pointer}`);
  if (pointers.length === 0) return;
  advice.push({
    rule: "list/output-open-object",
    severity: "info",
    tool: tool.name,
    pointer: pointers[0],
    message:
      pointers.length === 1
        ? "The output schema has an object with no properties, so the model can't know its shape."
        : `The output schema has ${pointers.length} objects with no properties, so the model can't know their shape.`,
    fix: "List the object's `properties`, or type its values with `additionalProperties` when it is a map.",
    count: pointers.length,
  });
}

/** A key's words, lowercased: `organizationId`, `organization_id` and `OrganizationID` give `organization id`. */
function concept(key: string): string {
  return key
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[\s_.-]+/)
    .filter(Boolean)
    .join(" ");
}

const WALK_MAPS = [
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
  "dependencies",
];
const WALK_LISTS = ["anyOf", "oneOf", "allOf", "prefixItems"];
const WALK_VALUES = [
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
const WALK_CONTAINERS = new Set<string>([...WALK_MAPS, ...WALK_LISTS, ...WALK_VALUES]);

/** Collects every property name in `root` in DFS order without building JSON pointers or labels. */
function collectSchemaPropertyNames(root: unknown, out: Set<string>): void {
  if (!isRecord(root)) return;
  const stack: McpJsonSchema[] = [root];
  for (let schema = stack.pop(); schema; schema = stack.pop()) {
    let hasContainer = false;
    for (const key in schema) {
      if (Object.hasOwn(schema, key) && WALK_CONTAINERS.has(key)) {
        hasContainer = true;
        break;
      }
    }
    if (!hasContainer) continue;
    const start = stack.length;
    for (const keyword of WALK_MAPS) {
      const map = schema[keyword];
      if (!isRecord(map)) continue;
      const isProps = keyword === "properties";
      for (const key of Object.keys(map)) {
        if (isProps) out.add(key);
        const child = map[key];
        if (isRecord(child)) stack.push(child);
      }
    }
    for (const keyword of WALK_LISTS) {
      const list = schema[keyword];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const child = list[i];
        if (isRecord(child)) stack.push(child);
      }
    }
    for (const keyword of WALK_VALUES) {
      const value = schema[keyword];
      if (Array.isArray(value) && keyword === "items") {
        for (let i = 0; i < value.length; i++) {
          const child = value[i];
          if (isRecord(child)) stack.push(child);
        }
      } else if (isRecord(value)) {
        stack.push(value);
      }
    }
    for (let left = start, right = stack.length - 1; left < right; left++, right--) {
      const temp = stack[left]!;
      stack[left] = stack[right]!;
      stack[right] = temp;
    }
  }
}

function pushConceptSpellings(advice: McpAdvice[], tools: readonly McpTool[]): void {
  const concepts = new Map<string, Map<string, Set<string>>>();
  const conceptCache = new Map<string, string>();
  const toolKeys = new Set<string>();
  for (const tool of tools) {
    toolKeys.clear();
    collectSchemaPropertyNames(tool.inputSchema, toolKeys);
    for (const key of toolKeys) {
      let words = conceptCache.get(key);
      if (words === undefined) {
        words = concept(key);
        conceptCache.set(key, words);
      }
      if (!words) continue;
      let spellings = concepts.get(words);
      if (!spellings) concepts.set(words, (spellings = new Map()));
      let toolNames = spellings.get(key);
      if (!toolNames) spellings.set(key, (toolNames = new Set()));
      toolNames.add(tool.name);
    }
  }
  for (const spellings of concepts.values()) {
    if (spellings.size < 2) continue;
    const seenTools = new Set<string>();
    for (const names of spellings.values()) for (const name of names) seenTools.add(name);
    if (seenTools.size < 2) continue;
    advice.push({
      rule: "list/concept-spellings",
      severity: "info",
      message: `${seenTools.size} tools spell one input parameter ${spellings.size} different ways.`,
      fix: "Give the parameter one spelling in every tool, so the model doesn't have to guess which one each tool takes.",
      ...keyFields([...spellings.keys()]),
    });
  }
}
