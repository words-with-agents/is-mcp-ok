import { isRecord, parseJson } from "../json.ts";
import { answerTexts, contentItems } from "../answers/answer.ts";
import { reduceCodexInputSchema, type CodexSchemaReduction } from "../codex-schema.ts";
import { indexSchema, type IndexedSchemaNode } from "../schema.ts";
import type {
  McpClient,
  McpJsonSchema,
  McpListContext,
  McpResultContext,
  McpSource,
  McpTool,
  McpToolResult,
} from "../types.ts";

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

export const UNIQUE_NAME_FIX =
  "Give each tool its own name, one that stays different when only letters, digits and `_` are left.";

type NameIndex = McpClient | "raw";

/** Codex disambiguates distinct names only after dropping repeated raw names. */
export function toolsSharingName(
  client: NameIndex,
  tool: McpTool,
  context: McpListContext,
  nameOf: (name: string) => string,
): readonly McpTool[] {
  const cache = runCaches.get(context)?.names;
  let byName = cache?.get(client);
  if (!byName) {
    byName = new Map();
    const seen = client === "codex" ? new Set<string>() : undefined;
    for (const listed of context.tools ?? []) {
      if (seen?.has(listed.name)) continue;
      seen?.add(listed.name);
      const name = nameOf(listed.name);
      const group = byName.get(name);
      if (group) group.push(listed);
      else byName.set(name, [listed]);
    }
    cache?.set(client, byName);
  }
  return byName.get(nameOf(tool.name)) ?? [];
}

export function firstName(
  context: McpListContext,
  client: "codex" | "vscode",
  name: string,
): boolean {
  const seen = runCaches.get(context)?.seen[client];
  if (seen?.has(name)) return false;
  seen?.add(name);
  return true;
}

/** Whether a client can drop one of the two without losing anything. */
export function sameEntry(context: McpListContext, left: McpTool, right: McpTool): boolean {
  return jsonEqual(left, right, runCaches.get(context)?.keyCounts);
}

/** The hit for a tool a client drops because it keeps one tool per name. */
export function duplicateNameHit(
  context: McpListContext,
  label: string,
  keeps: "first" | "last",
  tool: McpTool,
  group: readonly McpTool[],
  shown: string,
) {
  const kept = group.at(keeps === "first" ? 0 : -1);
  if (!kept || sameEntry(context, kept, tool)) return;
  return {
    message:
      tool.name === kept.name
        ? `${label} loads only the ${keeps} of the tools named \`${tool.name}\`.`
        : `${label} gives \`${tool.name}\` and \`${kept.name}\` the same name, \`${shown}\`, and loads only \`${kept.name}\`, the ${keeps} one listed.`,
    fix: UNIQUE_NAME_FIX,
    pointer: "/name",
  };
}

interface SchemaRunCache {
  readonly nodes: Map<McpJsonSchema, readonly IndexedSchemaNode[]>;
  readonly codex: Map<McpJsonSchema, CodexSchemaReduction | undefined>;
  readonly seen: Record<"codex" | "vscode", Set<string>>;
  readonly keyCounts: WeakMap<object, number>;
  readonly names: Map<NameIndex, Map<string, McpTool[]>>;
}

const EMPTY_NODES: readonly IndexedSchemaNode[] = [];
const runCaches = new WeakMap<McpListContext, SchemaRunCache>();

/** Attaches a per-run schema cache to `context` so rules checking the same tool walk its schema once. */
export function beginSchemaRunCache(context: McpListContext): void {
  runCaches.set(context, {
    nodes: new Map(),
    codex: new Map(),
    seen: { codex: new Set(), vscode: new Set() },
    keyCounts: new WeakMap(),
    names: new Map(),
  });
}

export function cachedSchemaNodes(
  schema: unknown,
  context?: McpListContext,
): readonly IndexedSchemaNode[] {
  if (!isRecord(schema)) return EMPTY_NODES;
  const cache = context ? runCaches.get(context)?.nodes : undefined;
  const cached = cache?.get(schema);
  if (cached) return cached;
  const nodes = indexSchema(schema);
  cache?.set(schema, nodes);
  return nodes;
}

export function cachedCodexReduction(
  schema: unknown,
  context?: McpListContext,
): CodexSchemaReduction | undefined {
  if (!isRecord(schema)) return undefined;
  const cache = context ? runCaches.get(context)?.codex : undefined;
  if (cache?.has(schema)) return cache.get(schema);
  const reduction = reduceCodexInputSchema(schema);
  cache?.set(schema, reduction);
  return reduction;
}

/** Subschemas of a tool's `inputSchema` reached only through the given keywords, root first. */
export function* schemaNodesVia(
  tool: McpTool,
  keywords: ReadonlySet<string>,
  context?: McpListContext,
): Generator<IndexedSchemaNode> {
  const nodes = cachedSchemaNodes(tool.inputSchema, context);
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index]!;
    if (node.keyword !== undefined && !keywords.has(node.keyword)) {
      index = node.subtreeEnd;
      continue;
    }
    yield node;
    index++;
  }
}

export function inputPointer(pointer: string): string {
  return `/inputSchema${pointer}`;
}

export function listPointers(pointers: string[], limit = 5): string {
  const shown = pointers.slice(0, limit).map((pointer) => `\`${pointer}\``);
  const rest = pointers.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
}

/**
 * Constraint keywords the client removes before the model sees the schema, skipping those whose
 * value the tool description or a description on the way to the keyword already states.
 */
export function droppedConstraintsHit(
  action: string,
  tool: McpTool,
  dropped: ReadonlySet<string>,
  traversed: ReadonlySet<string>,
  descriptionsReachModel = true,
  context?: McpListContext,
  /** Subschemas the client removes whole, by pointer from the schema root. */
  removed?: ReadonlySet<string>,
) {
  const nodes = cachedSchemaNodes(tool.inputSchema, context);
  const memo: MentionMemo = new Map();
  const keywords = new Set<string>();
  const pointers: string[] = [];
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index]!;
    // A dropped keyword is reported itself, so nothing inside it is.
    if (
      (node.keyword !== undefined && (!traversed.has(node.keyword) || dropped.has(node.keyword))) ||
      removed?.has(node.pointer)
    ) {
      index = node.subtreeEnd;
      continue;
    }
    index++;
    let texts: string[] | undefined;
    const schema = node.schema;
    for (const keyword of Object.keys(schema)) {
      if (!dropped.has(keyword)) continue;
      const value = schema[keyword];
      if (schema.type === "integer" && isSafeIntegerBound(keyword, value)) continue;
      if (isVacuousSizeMinimum(keyword, value) || allowsEverything(keyword, value)) continue;
      texts ??= proseTexts(tool, node, descriptionsReachModel);
      if (statedIn(texts, keyword, value, memo)) continue;
      keywords.add(keyword);
      pointers.push(inputPointer(`${node.pointer}/${keyword}`));
    }
  }
  if (!pointers.length) return;
  return {
    message: `${action} \`${[...keywords].join("`, `")}\` from the schema of \`${tool.name}\`: ${listPointers(pointers)}.`,
    fix: "If the model needs these rules to call the tool right, state them in the tool or property description, such as `Between 1 and 100.`, `Defaults to 20.` or `Send url or path, not both.`, and keep validating them on the server.",
    pointer: pointers[0],
    affectedPointers: pointers,
  };
}

function proseTexts(
  tool: McpTool,
  node: IndexedSchemaNode,
  descriptionsReachModel: boolean,
): string[] {
  const texts: string[] = [];
  if (typeof tool.description === "string") texts.push(tool.description);
  if (descriptionsReachModel) {
    if (typeof node.schema.description === "string") texts.push(node.schema.description);
    for (let ancestor = node.parent; ancestor !== undefined; ancestor = ancestor.parent) {
      if (ancestor.pointer && typeof ancestor.schema.description === "string")
        texts.push(ancestor.schema.description);
    }
  }
  return texts;
}

interface MentionText {
  lower?: string;
  hasDefault?: boolean;
  readonly found: Map<string, boolean>;
}
type MentionMemo = Map<string, MentionText>;

// Scanning a short text again costs less than remembering the answer.
function remembered(text: string, memo: MentionMemo): MentionText | undefined {
  if (text.length < 1000) return undefined;
  let entry = memo.get(text);
  if (!entry) memo.set(text, (entry = { found: new Map() }));
  return entry;
}

function saysDefault(text: string, memo: MentionMemo): boolean {
  const entry = remembered(text, memo);
  return entry ? (entry.hasDefault ??= HAS_DEFAULT.test(text)) : HAS_DEFAULT.test(text);
}

// `undefined` when two values could share a key: JSON writes `1e400` as `null`.
function mentionKey(keyword: string, value: unknown): string | undefined {
  // Numbers are keyed by their own text for the same reason.
  const json = typeof value === "number" ? String(value) : JSON.stringify(value);
  if (value !== null && typeof value === "object" && json.includes("null")) return undefined;
  return `${keyword} ${typeof value} ${json}`;
}

/** Whether the descriptions, read as one text with a line break between them, state the value. */
function statedIn(texts: string[], keyword: string, value: unknown, memo: MentionMemo): boolean {
  // Only a `default` statement or a value with a line break can match across two descriptions, and
  // only an empty value can match the break between empty ones. Everything else is looked up in each
  // description, so a long one isn't copied per schema node.
  const needsJoin =
    keyword === "default"
      ? texts.some((text) => saysDefault(text, memo))
      : typeof value === "string" && (value === "" || value.includes("\n"));
  if (needsJoin && texts.length > 1) return mentions(texts.join("\n"), keyword, value);
  const key = mentionKey(keyword, value);
  return texts.some((text) => {
    const entry = remembered(text, memo);
    let found = key === undefined ? undefined : entry?.found.get(key);
    if (found === undefined) {
      found = mentions(text, keyword, value, () =>
        entry ? (entry.lower ??= text.toLowerCase()) : text.toLowerCase(),
      );
      if (key !== undefined) entry?.found.set(key, found);
    }
    return found;
  });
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

/** Whether a keyword that holds schemas rejects nothing, such as Zod's `propertyNames: { type: "string" }`. */
function allowsEverything(keyword: string, value: unknown): boolean {
  if (!SCHEMA_HOLDERS.has(keyword)) return false;
  if (typeof value !== "object" || value === null) return value === true;
  const keys = Object.keys(value);
  return (
    keys.length === 0 ||
    (keyword === "propertyNames" && keys.length === 1 && isRecord(value) && value.type === "string")
  );
}

const SCHEMA_HOLDERS = new Set([
  "patternProperties",
  "propertyNames",
  "prefixItems",
  "dependentRequired",
  "dependentSchemas",
  "dependencies",
  "unevaluatedProperties",
  "unevaluatedItems",
  "additionalItems",
]);

// Known date patterns described by `YYYY-MM-DD`.
const DATE_PATTERNS = new Set([
  String.raw`^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))$`,
  String.raw`^\d{4}-\d{2}-\d{2}$`,
  String.raw`^(?:\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9])))$`,
]);

const isDigit = (code: number) => code >= 48 && code <= 57;

// The rest of a longer number, such as the `.65` of `0.65`. `1.0` still states 1.
const MORE_DIGITS = /\.(?!0+(?!\.?\d))\d/y;

function mentionsNumber(prose: string, needle: string): boolean {
  const len = needle.length;
  for (let at = prose.indexOf(needle); at !== -1; at = prose.indexOf(needle, at + 1)) {
    const prev = at > 0 ? prose.charCodeAt(at - 1) : -1;
    if (isDigit(prev) || prev === 46) continue;
    const next = at + len < prose.length ? prose.charCodeAt(at + len) : -1;
    if (isDigit(next)) continue;
    MORE_DIGITS.lastIndex = at + len;
    if (MORE_DIGITS.test(prose)) continue;
    return true;
  }
  return false;
}

const HAS_DEFAULT = /default/i;

function mentions(
  prose: string,
  keyword: string,
  value: unknown,
  lowerProse?: () => string,
): boolean {
  if (!prose) return false;
  if (keyword === "default") return mentionsDefault(prose, value);
  if (typeof value === "number") return mentionsNumber(prose, String(value));
  if (typeof value === "boolean")
    return keyword === "uniqueItems" && /unique|duplicate/i.test(prose);
  if (typeof value === "string") {
    if (keyword === "pattern")
      return prose.includes(value) || (DATE_PATTERNS.has(value) && /\bYYYY-MM-DD\b/.test(prose));
    return (lowerProse ? lowerProse() : prose.toLowerCase()).includes(value.toLowerCase());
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
  if (!HAS_DEFAULT.test(prose)) return false;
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
  // `)` is optional in the pattern so an unclosed `(default ` is consumed once, not rescanned.
  for (const match of prose.matchAll(/(?<=\()[ \t]*default[ \t]+([^\r\n)]+)(\)?)/gi)) {
    if (!match[2] || isLocallyNegated(prose, match.index)) continue;
    // Both groups take part in every match.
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

interface ResultCache {
  parsedTexts?: unknown[];
  hidesText?: boolean;
}

const resultCaches = new WeakMap<McpResultContext, ResultCache>();

/** Initializes a per-call cache for one `checkToolResult` context so rules share parsed JSON and equality checks. */
export function initResultCache(context: McpResultContext, parsedTexts?: unknown[]): void {
  resultCaches.set(context, parsedTexts ? { parsedTexts } : {});
}

/** Whether a nonblank text item differs from `structuredContent`. */
export function structuredContentHidesText(
  result: McpToolResult,
  context?: McpResultContext,
): boolean {
  // Only cache contexts created by `checkToolResult`; direct `mcpClientRules` callers may reuse a context object.
  const cache = context ? resultCaches.get(context) : undefined;
  if (cache?.hidesText !== undefined) return cache.hidesText;
  const texts = answerTexts(result);
  const parsedTexts = cache?.parsedTexts;
  const hides = texts.some((text, index) => {
    if (text.trim() === "") return false;
    const parsed = parsedTexts && index < parsedTexts.length ? parsedTexts[index] : parseJson(text);
    return !jsonEqual(parsed, result.structuredContent);
  });
  if (cache) cache.hidesText = hides;
  return hides;
}

function jsonEqual(left: unknown, right: unknown, counts?: WeakMap<object, number>): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || !left || !right) return false;
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) if (!jsonEqual(left[i], right[i], counts)) return false;
    return true;
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  // The retained entry can be much larger than each of its duplicates.
  const keys = Object.keys(right);
  let count = counts?.get(left);
  if (count === undefined) {
    count = Object.keys(left).length;
    counts?.set(left, count);
  }
  if (keys.length !== count) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key)) return false;
    if (!jsonEqual(left[key], right[key], counts)) return false;
  }
  return true;
}
