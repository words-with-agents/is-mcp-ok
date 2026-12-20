import { isRecord, parseJson } from "../json.ts";
import { answerTexts, contentItems } from "../answers/answer.ts";
import { walkSchema, type SchemaNode } from "../schema.ts";
import type { McpListContext, McpSource, McpTool, McpToolResult } from "../types.ts";

const CHECKED = "2026-11-25";

export function docs(url: string, quote: string, checked = CHECKED): McpSource {
  return { url, checked, quote, kind: "docs" };
}

export function source(url: string, quote: string, checked = CHECKED): McpSource {
  return { url, checked, quote, kind: "source" };
}

export function forum(url: string, quote: string): McpSource {
  return { url, checked: CHECKED, quote, kind: "forum" };
}

/**
 * The server name a client prefixes to tool names. Without one, assume a single character so
 * name-length findings only fire when every possible name breaks the limit.
 */
export function serverName(context: McpListContext): { name: string; assumed: boolean } {
  return context.serverName
    ? { name: context.serverName, assumed: false }
    : { name: "s", assumed: true };
}

export function assumedNote(server: { assumed: boolean }): string {
  return server.assumed ? " even with a one-character server name" : "";
}

/** Subschemas of a tool's `inputSchema` reached only through the given keywords, root first. */
export function* schemaNodesVia(
  tool: McpTool,
  keywords: ReadonlySet<string>,
): Generator<SchemaNode & { ancestors: SchemaNode[] }> {
  const root = tool.inputSchema;
  if (!isRecord(root)) return;
  const byPointer = new Map<string, SchemaNode>();
  for (const node of walkSchema(root)) {
    byPointer.set(node.pointer, node);
    const path = keywordPath(root, node.pointer);
    if (!path || !path.every((keyword) => keywords.has(keyword))) continue;
    const ancestors: SchemaNode[] = [];
    for (let pointer = parentPointer(node.pointer); pointer !== undefined;) {
      const ancestor = byPointer.get(pointer);
      if (ancestor) ancestors.push(ancestor);
      pointer = parentPointer(pointer);
    }
    yield { ...node, ancestors };
  }
}

/** The schema keywords a walkSchema pointer passes through, such as `["properties", "items"]`. */
function keywordPath(root: unknown, pointer: string): string[] | undefined {
  const tokens = pointer
    .split("/")
    .slice(1)
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"))
    .values();
  const keywords: string[] = [];
  let node: unknown = root;
  for (const keyword of tokens) {
    if (!isRecord(node)) return undefined;
    keywords.push(keyword);
    const value = node[keyword];
    const indexed = Array.isArray(value) || (isRecord(value) && MAP_KEYWORDS.has(keyword));
    // A list or map keyword is followed by the item's index or the entry's name.
    const entry = indexed ? tokens.next() : undefined;
    node = entry === undefined ? value : entry.done ? undefined : memberOf(value, entry.value);
  }
  return keywords;
}

function memberOf(container: unknown, key: string): unknown {
  if (Array.isArray(container)) return container[Number(key)];
  return isRecord(container) ? container[key] : undefined;
}

const MAP_KEYWORDS = new Set([
  "properties",
  "patternProperties",
  "dependencies",
  "$defs",
  "definitions",
  "dependentSchemas",
]);

function parentPointer(pointer: string): string | undefined {
  if (!pointer) return undefined;
  return pointer.slice(0, pointer.lastIndexOf("/"));
}

export function inputPointer(pointer: string): string {
  return `/inputSchema${pointer}`;
}

export function listPointers(pointers: string[], limit = 5): string {
  const shown = pointers.slice(0, limit).map((pointer) => `\`${pointer}\``);
  const rest = pointers.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
}

export interface DroppedConstraint {
  pointer: string;
  keyword: string;
}

/**
 * Constraint keywords the client removes before the model sees the schema, skipping those whose
 * value the tool description or a description on the way to the keyword already states.
 */
export function undescribedConstraints(
  tool: McpTool,
  dropped: ReadonlySet<string>,
  traversed: ReadonlySet<string>,
  descriptionsReachModel = true,
): DroppedConstraint[] {
  const found: DroppedConstraint[] = [];
  for (const node of schemaNodesVia(tool, traversed)) {
    const texts: unknown[] = [tool.description];
    if (descriptionsReachModel)
      texts.push(
        node.schema.description,
        ...node.ancestors.filter((a) => a.pointer).map((a) => a.schema.description),
      );
    const prose = texts.filter((text): text is string => typeof text === "string").join("\n");
    for (const keyword of Object.keys(node.schema)) {
      if (!dropped.has(keyword)) continue;
      if (node.schema.type === "integer" && isSafeIntegerBound(keyword, node.schema[keyword]))
        continue;
      if (isVacuousSizeMinimum(keyword, node.schema[keyword])) continue;
      if (mentions(prose, keyword, node.schema[keyword])) continue;
      found.push({ pointer: inputPointer(`${node.pointer}/${keyword}`), keyword });
    }
  }
  return found;
}

// Zod's `.int()` emits these bounds; they reject nothing a model would send.
function isSafeIntegerBound(keyword: string, value: unknown): boolean {
  return (
    (keyword === "minimum" && value === Number.MIN_SAFE_INTEGER) ||
    (keyword === "maximum" && value === Number.MAX_SAFE_INTEGER)
  );
}

function isVacuousSizeMinimum(keyword: string, value: unknown): boolean {
  return (
    (keyword === "minLength" || keyword === "minItems" || keyword === "minProperties") &&
    value === 0
  );
}

// Known date patterns described by `YYYY-MM-DD`.
const DATE_PATTERNS = new Set([
  String.raw`^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))$`,
  String.raw`^\d{4}-\d{2}-\d{2}$`,
  String.raw`^(?:\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9])))$`,
]);

function mentions(prose: string, keyword: string, value: unknown): boolean {
  if (!prose) return false;
  if (keyword === "default") return mentionsDefault(prose, value);
  if (typeof value === "number")
    return new RegExp(`(?<![\\d.])${escapeRegExp(String(value))}(?![\\d])`).test(prose);
  if (typeof value === "boolean")
    return keyword === "uniqueItems" && /unique|duplicate/i.test(prose);
  if (typeof value === "string") {
    if (keyword === "pattern")
      return prose.includes(value) || (DATE_PATTERNS.has(value) && /\bYYYY-MM-DD\b/.test(prose));
    return prose.toLowerCase().includes(value.toLowerCase());
  }
  return prose.includes(JSON.stringify(value));
}

function isLocallyNegated(prose: string, start: number): boolean {
  const prefix = prose.slice(prose.lastIndexOf("\n", start - 1) + 1, start);
  if (/\bor\s+not\s*\(\s*$/i.test(prefix)) return false;
  return /(?:\b(?:not|never|no|neither|nor)|n['’]t)\s+(?:(?:actually|always|necessarily|the|set\s+to)\s+)*(?:\(\s*)?`?$/i.test(
    prefix,
  );
}

function mentionsDefault(prose: string, value: unknown): boolean {
  for (const declaration of prose.matchAll(
    /\bdefault(?:s?\s+to\b|\s+is\b|\s*:|(?<numericShorthand>\s+(?=`?-?\d)))\s*`?/gi,
  )) {
    if (declaration.groups?.numericShorthand && typeof value !== "number") continue;
    if (isLocallyNegated(prose, declaration.index)) continue;
    const literal = prose.slice(declaration.index + declaration[0].length);
    if (typeof value === "boolean" && new RegExp(`^${value}\\b`, "i").test(literal)) return true;
    if (jsonEqual(readDefaultLiteral(literal), value)) return true;
    if (
      typeof value === "string" &&
      value !== "" &&
      new RegExp(`^${escapeRegExp(value)}(?=$|[\\s\x60.,;!?)])`).test(literal)
    )
      return true;
  }
  for (const match of prose.matchAll(/(?<=\()[ \t]*default[ \t]+([^\r\n)]+)\)/gi)) {
    if (isLocallyNegated(prose, match.index)) continue;
    // The pattern's one group takes part in every match.
    const literal = match[1]!.trim().replace(/^`(.*)`$/, "$1");
    if (literal === value || jsonEqual(readDefaultLiteral(literal, true), value)) return true;
  }
  if (typeof value === "string") {
    for (const match of prose.matchAll(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\(default\)/gi))
      if (!isLocallyNegated(prose, match.index) && readDefaultLiteral(match[0]) === value)
        return true;
  }
  if (typeof value !== "boolean") return false;
  const reverse = new RegExp(`\\b${value}\`?\\s+by\\s+default\\b`, "gi");
  return Array.from(prose.matchAll(reverse)).some((match) => !isLocallyNegated(prose, match.index));
}

function readDefaultLiteral(text: string, whole = false): unknown {
  const tokens =
    /\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[[\]{}:,]|(?:true|false|null)\b|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?!\w|\.\d))/gy;
  let depth = 0;
  const json = [];
  for (const match of text.matchAll(tokens)) {
    const matched = match[0];
    // The pattern's one group takes part in every match.
    const token = match[1]!;
    if (token === "[" || token === "{") depth++;
    if (token === "]" || token === "}") depth--;
    json.push(
      token.startsWith("'")
        ? `"${token.slice(1, -1).replace(/\\.|"/g, (part) => (part === "\\'" ? "'" : part === '"' ? '\\"' : part))}"`
        : token,
    );
    if (depth === 0)
      return whole && match.index + matched.length !== text.length
        ? undefined
        : parseJson(json.join(""));
  }
  return undefined;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function textLength(result: McpToolResult): number {
  return answerTexts(result).reduce((sum, text) => sum + text.length, 0);
}

export function hasImage(result: McpToolResult): boolean {
  return contentItems(result).some((item) => item?.type === "image");
}

/** Whether a nonblank text item differs from `structuredContent`. */
export function structuredContentHidesText(result: McpToolResult): boolean {
  return answerTexts(result).some(
    (text) => text.trim() !== "" && !jsonEqual(parseJson(text), result.structuredContent),
  );
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || !left || !right) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftEntries = Object.entries(left);
  const rightEntries = new Map(Object.entries(right));
  if (leftEntries.length !== rightEntries.size) return false;
  return leftEntries.every(
    ([key, value]) => rightEntries.has(key) && jsonEqual(value, rightEntries.get(key)),
  );
}
