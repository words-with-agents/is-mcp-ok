import { reportableKeys } from "../keys.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "../tokens.ts";
import type { McpAmount, McpAnswerCause, McpAnswerContext, McpCall, McpTool } from "../types.ts";
import { isRecord, jsonSize, parseJson } from "../json.ts";
import { answerChars, answerTexts } from "./answer.ts";
import { ANSWER_CAUSE_IDS, type McpAnswerCauseId } from "./cause-ids.ts";

/** What an answer's causes add, each on its own, and what all of them remove applied in sequence. */
export interface McpAnswerCauses {
  causes: McpAnswerCause[];
  removable: McpAmount;
}

type DataCause = Exclude<McpAnswerCauseId, "indent">;

/** Characters per Claude token for what each cause removes. */
const RATIO: Record<McpAnswerCauseId, number> = {
  "constant-column": MCP_CHARS_PER_TOKEN.answer,
  null: MCP_CHARS_PER_TOKEN.answer,
  uuid: MCP_CHARS_PER_TOKEN.uuid,
  color: MCP_CHARS_PER_TOKEN.answer,
  "dotted-prefix": MCP_CHARS_PER_TOKEN.dottedPrefix,
  decimals: MCP_CHARS_PER_TOKEN.answer,
  midnight: MCP_CHARS_PER_TOKEN.answer,
  indent: MCP_CHARS_PER_TOKEN.indent,
};

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const COLOR =
  /^(#[\da-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|hsla?\([^)]*\))$/i;
const MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00:00(\.0+)?(Z|[+-]00:?00)?$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T/;
const ID_PROPERTY = /(^|_|[a-z])(id|ids|Id|Ids|ID|uuid)$/;

type JsonObject = { [key: string]: unknown };

/** One step's result: the answer without the cause, and where the cause was. */
interface Removal {
  value: unknown;
  count: number;
  keys: Iterable<string>;
  /** Exact compact JSON character delta when leaf replacements leave structure unchanged. */
  delta?: number;
}

interface FirstHit {
  causeIndex: number;
  value: unknown;
  size: number | undefined;
  delta: number;
}

/**
 * Measures what each cause (indentation, nulls, constant columns, dotted prefixes, …) adds to one
 * answer. Each cause is measured on its own against the compact answer, so causes overlap;
 * `removable` applies every cause in sequence and measures what is left. Error answers and answers
 * that aren't JSON have no causes. The UUID cause needs `context.tools`.
 */
export function answerCauses(call: McpCall, context: McpAnswerContext): McpAnswerCauses {
  return measureCauses(call, idLookup(context.tools));
}

/** Whether a listed tool takes an id, so UUIDs in answers can be sent back. Undefined: no list. */
export type IdLookup = () => boolean | undefined;

/** Reads the schemas on the first ask only: a report's answers share one lookup, not a scan each. */
export function idLookup(tools: readonly McpTool[] | undefined): IdLookup {
  let ids: boolean | undefined;
  return () => (ids ??= tools && acceptsIds(tools));
}

export function measureCauses(
  call: McpCall,
  takesIds: IdLookup,
  preparsed?: AnswerPart[],
): McpAnswerCauses {
  const none: McpAnswerCauses = { causes: [], removable: { chars: 0, tokens: 0 } };
  if (call.result.isError === true) return none;
  const parts = preparsed ?? answerParts(call);
  if (parts.length === 0) return none;
  const total = claudeTokens(answerChars(call.result), MCP_CHARS_PER_TOKEN.answer);
  const ids = takesIds();

  const causes: McpAnswerCause[] = [];
  const indent = indentation(parts);
  const add = (cause: McpAnswerCauseId, chars: number, count: number, keys: Iterable<string>) => {
    if (chars <= 0) return;
    // The answer's tokens are an estimate at one ratio, so a cause can't count for more than all of it.
    const tokens = Math.min(claudeTokens(chars, RATIO[cause]), total);
    const keyList = Array.isArray(keys) ? keys : [...keys];
    const reportable = keyList.length ? reportableKeys(keyList) : undefined;
    causes.push({
      cause,
      chars,
      tokens,
      share: total ? tokens / total : 0,
      count,
      ...(reportable ? { keys: reportable } : {}),
    });
  };

  // Cache each part's compact JSON size lazily and remember the first cause that changes each part
  // so the sequential pass can skip every leading no-op and reuse that first step's result.
  const baseSizes: (number | undefined)[] = Array.from({ length: parts.length });
  const firstHits: (FirstHit | undefined)[] = Array.from({ length: parts.length });
  const partSize = (index: number): number => (baseSizes[index] ??= jsonSize(parts[index]!.data));

  for (let causeIndex = 0; causeIndex < ANSWER_CAUSE_IDS.length; causeIndex++) {
    const cause = ANSWER_CAUSE_IDS[causeIndex]!;
    if (cause === "indent") {
      add(cause, indent.chars, indent.lines, []);
      continue;
    }
    let chars = 0;
    let count = 0;
    const keys = new Set<string>();
    for (let partIndex = 0; partIndex < parts.length; partIndex++) {
      // `decimals` and `midnight` only touch leaves, so their exact delta needs no tree clone.
      const removal = remove(cause, parts[partIndex]!.data, ids);
      if (!removal) continue;
      let delta: number;
      let nextSize: number | undefined;
      if (removal.delta !== undefined) {
        delta = removal.delta;
      } else {
        nextSize = jsonSize(removal.value);
        delta = partSize(partIndex) - nextSize;
      }
      chars += delta;
      count += removal.count;
      for (const key of removal.keys) keys.add(key);
      if (firstHits[partIndex] === undefined) {
        firstHits[partIndex] = { causeIndex, value: removal.value, size: nextSize, delta };
      }
    }
    add(cause, chars, count, keys);
  }

  let chars = 0;
  let tokens = 0;
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const first = firstHits[partIndex];
    if (!first) continue;
    chars += first.delta;
    tokens += first.delta / RATIO[ANSWER_CAUSE_IDS[first.causeIndex]!];
    let value = first.value;
    let currentSize = first.size;
    for (
      let causeIndex = first.causeIndex + 1;
      causeIndex < ANSWER_CAUSE_IDS.length;
      causeIndex++
    ) {
      const cause = ANSWER_CAUSE_IDS[causeIndex]!;
      if (cause === "indent") continue;
      const removal = remove(cause, value, ids);
      if (!removal) continue;
      let delta: number;
      if (removal.delta !== undefined) {
        delta = removal.delta;
        if (currentSize !== undefined) currentSize -= delta;
      } else {
        currentSize ??= jsonSize(value);
        const nextSize = jsonSize(removal.value);
        delta = currentSize - nextSize;
        currentSize = nextSize;
      }
      chars += delta;
      tokens += delta / RATIO[cause];
      value = removal.value;
    }
  }
  chars += indent.chars;
  tokens += indent.chars / RATIO.indent;
  return { causes, removable: { chars, tokens: Math.min(Math.round(tokens), total) } };
}

/** One piece of the answer as data, and its text when it came as text. */
export interface AnswerPart {
  data: unknown;
  text?: string;
}

/**
 * The answer as data, measured the way `answerChars` measures it: each text item that holds a JSON
 * object or array, or the structured content when the answer has no text.
 */
export function answerParts(call: McpCall): AnswerPart[] {
  const texts = answerTexts(call.result);
  if (texts.some((text) => text.length > 0)) {
    const parts: AnswerPart[] = [];
    for (const text of texts) {
      // trim() also drops a BOM or a no-break space, which JSON.parse rejects; `text` stays as sent for measuring.
      const data = parseJson(text.trim());
      if (data !== null && typeof data === "object") parts.push({ data, text });
    }
    return parts;
  }
  const structured = call.result.structuredContent;
  return structured !== null && typeof structured === "object" ? [{ data: structured }] : [];
}

function remove(cause: DataCause, value: unknown, ids: boolean | undefined): Removal | undefined {
  switch (cause) {
    case "constant-column":
      return removeConstantColumns(value);
    case "null":
      return removeFields(value, (_key, field) => isEmpty(field));
    case "uuid":
      if (ids !== false) return undefined;
      return removeFields(value, (_key, field) => isUuidValue(field), uuidCount);
    case "color":
      return removeFields(value, (_key, field) => isColorValue(field));
    case "dotted-prefix":
      return removeDottedPrefixes(value);
    case "decimals":
      return removeDecimals(value);
    case "midnight":
      return removeMidnights(value);
  }
}

function copyObjectUpTo(node: JsonObject, end: number): JsonObject {
  const out: JsonObject = {};
  let index = 0;
  for (const [key, field] of Object.entries(node)) {
    if (index++ >= end) break;
    out[key] = field;
  }
  return out;
}

/** Drops each object field `drop` matches, at any depth. */
function removeFields(
  value: unknown,
  drop: (key: string, field: unknown) => boolean,
  weight: (field: unknown) => number = () => 1,
): Removal | undefined {
  let count = 0;
  const keys = new Set<string>();
  const visitFields = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      let out: unknown[] | undefined;
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        const next = visitFields(item);
        if (next !== item) {
          out ??= node.slice(0, i);
          out.push(next);
        } else if (out) {
          out.push(item);
        }
      }
      return out ?? node;
    }
    if (!isRecord(node)) return node;
    const objectKeys = Object.keys(node);
    let out: JsonObject | undefined;
    for (let i = 0; i < objectKeys.length; i++) {
      const key = objectKeys[i]!;
      const field = node[key];
      if (drop(key, field)) {
        count += weight(field);
        keys.add(key);
        out ??= copyObjectUpTo(node, i);
        continue;
      }
      const next = visitFields(field);
      if (next !== field) {
        out ??= copyObjectUpTo(node, i);
        out[key] = next;
      } else if (out) {
        out[key] = field;
      }
    }
    return out ?? node;
  };
  const next = visitFields(value);
  return count ? { value: next, count, keys } : undefined;
}

/** Measures rounding numbers with more than four decimals without cloning or re-stringifying. */
function removeDecimals(value: unknown): Removal | undefined {
  let count = 0;
  let delta = 0;
  const keys = new Set<string>();
  const visit = (node: unknown, key: string | undefined): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, key);
      return;
    }
    if (isRecord(node)) {
      for (const k of Object.keys(node)) visit(node[k], k);
      return;
    }
    if (typeof node !== "number" || Number.isInteger(node)) return;
    const text = String(node);
    const dot = text.indexOf(".");
    if (dot < 0 || text.length - dot - 1 < 5 || text.includes("e") || text.includes("E")) return;
    const digits =
      Math.abs(node) >= 1 ? 2 : Math.max(2, -Math.floor(Math.log10(Math.abs(node))) + 2);
    const next = Number(node.toFixed(Math.min(digits, 10)));
    if (next !== node) {
      count++;
      delta += text.length - String(next).length;
      if (key !== undefined) keys.add(key);
    }
  };
  visit(value, undefined);
  return count ? { value, count, keys, delta } : undefined;
}

/** Measures midnight timestamp shortening in a single pass; midnight is the final data cause so no clone is needed. */
function removeMidnights(value: unknown): Removal | undefined {
  const stats = new Map<string, { all: number; midnight: number; delta: number }>();
  const visitMidnight = (node: unknown, key: string | undefined) => {
    if (Array.isArray(node)) {
      for (const item of node) visitMidnight(item, key);
    } else if (isRecord(node)) {
      for (const k of Object.keys(node)) visitMidnight(node[k], k);
    } else if (
      typeof node === "string" &&
      key !== undefined &&
      node.length >= 11 &&
      node.charCodeAt(10) === 84 &&
      node.charCodeAt(4) === 45 &&
      TIMESTAMP.test(node)
    ) {
      let stat = stats.get(key);
      if (!stat) {
        stat = { all: 0, midnight: 0, delta: 0 };
        stats.set(key, stat);
      }
      stat.all++;
      if (MIDNIGHT.test(node)) {
        stat.midnight++;
        stat.delta += node.length - 10;
      }
    }
  };
  visitMidnight(value, undefined);
  let count = 0;
  let delta = 0;
  const keys: string[] = [];
  for (const [key, stat] of stats) {
    if (stat.midnight === stat.all && stat.midnight > 0) {
      count += stat.midnight;
      delta += stat.delta;
      keys.push(key);
    }
  }
  return count ? { value, count, keys, delta } : undefined;
}

function isSimplePrimitive(value: unknown): boolean {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/**
 * In each array of three or more objects, a field with the same value in every row is kept in the
 * first row only. Empty columns are left to the null cause.
 */
function removeConstantColumns(value: unknown): Removal | undefined {
  let count = 0;
  const keys: string[] = [];
  const visitColumns = (node: unknown): unknown => {
    if (isRecord(node)) {
      const objectKeys = Object.keys(node);
      let out: JsonObject | undefined;
      for (let i = 0; i < objectKeys.length; i++) {
        const key = objectKeys[i]!;
        const field = node[key];
        const next = visitColumns(field);
        if (next !== field) {
          out ??= copyObjectUpTo(node, i);
          out[key] = next;
        } else if (out) {
          out[key] = field;
        }
      }
      return out ?? node;
    }
    if (!Array.isArray(node)) return node;
    const [first] = node;
    const isRowTable = node.length >= 3 && isRecord(first) && node.every(isRecord);
    if (!isRowTable) {
      let out: unknown[] | undefined;
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        const next = visitColumns(item);
        if (next !== item) {
          out ??= node.slice(0, i);
          out.push(next);
        } else if (out) {
          out.push(item);
        }
      }
      return out ?? node;
    }
    const rows = node;
    const constant = new Set<string>();
    for (const key of Object.keys(first)) {
      const cell = first[key];
      if (isEmpty(cell)) continue;
      if (isSimplePrimitive(cell)) {
        if (rows.every((row) => Object.hasOwn(row, key) && row[key] === cell)) constant.add(key);
      } else {
        const encoded = JSON.stringify(cell);
        if (rows.every((row) => Object.hasOwn(row, key) && JSON.stringify(row[key]) === encoded))
          constant.add(key);
      }
    }
    if (constant.size) {
      count += constant.size * (rows.length - 1);
      // Not a spread: a row can have more columns than a call takes arguments.
      for (const key of constant) keys.push(key);
    }
    let outRows: unknown[] | undefined;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index]!;
      const rowKeys = Object.keys(row);
      let outRow: JsonObject | undefined;
      for (let i = 0; i < rowKeys.length; i++) {
        const key = rowKeys[i]!;
        if (index > 0 && constant.has(key)) {
          outRow ??= copyObjectUpTo(row, i);
          continue;
        }
        const field = row[key];
        const next = visitColumns(field);
        if (next !== field) {
          outRow ??= copyObjectUpTo(row, i);
          outRow[key] = next;
        } else if (outRow) {
          outRow[key] = field;
        }
      }
      const finalRow = outRow ?? row;
      if (finalRow !== row) {
        outRows ??= rows.slice(0, index);
        outRows.push(finalRow);
      } else if (outRows) {
        outRows.push(row);
      }
    }
    return outRows ?? node;
  };
  const next = visitColumns(value);
  return count ? { value: next, count, keys } : undefined;
}

/**
 * Dotted key prefixes such as `order.customer.` that repeat: two or more keys share one, or it is
 * used three or more times.
 */
function repeatedPrefixes(value: unknown): Set<string> {
  const keysByPrefix = new Map<string, Set<string>>();
  const uses = new Map<string, number>();
  walkObjects(value, (node) => {
    for (const key of Object.keys(node)) {
      const prefix = dottedPrefix(key);
      if (prefix === undefined) continue;
      const keys = keysByPrefix.get(prefix) ?? new Set<string>();
      keysByPrefix.set(prefix, keys);
      keys.add(key);
      uses.set(prefix, (uses.get(prefix) ?? 0) + 1);
    }
  });
  const repeated = new Set<string>();
  for (const [prefix, keys] of keysByPrefix)
    if (keys.size >= 2 || (uses.get(prefix) ?? 0) >= 3) repeated.add(prefix);
  return repeated;
}

function dottedPrefix(key: string): string | undefined {
  const dot = key.lastIndexOf(".");
  if (dot <= 0 || dot === key.length - 1 || /\s/.test(key)) return undefined;
  return key.slice(0, dot + 1);
}

/**
 * Drops repeated prefixes from keys. In each object, a prefix whose short names would clash with
 * another key is grouped under its head instead (`Item.id`, `Item.name` → `Item: { id, name }`) when
 * that is shorter, and left alone when it isn't, so no field is lost.
 */
function removeDottedPrefixes(value: unknown): Removal | undefined {
  const prefixes = repeatedPrefixes(value);
  if (prefixes.size === 0) return undefined;
  let count = 0;
  const used = new Set<string>();
  // Cache prefix plans by object key signature so homogeneous rows don't recompute clash plans per row.
  const planCache = new Map<string, Map<string, "strip" | "group">>();
  const prefixCache = new Map<string, string | null>();
  const cachedPrefix = (key: string): string | undefined => {
    let prefix = prefixCache.get(key);
    if (prefix === undefined) {
      prefix = dottedPrefix(key) ?? null;
      prefixCache.set(key, prefix);
    }
    return prefix ?? undefined;
  };
  const visitPrefixed = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      let out: unknown[] | undefined;
      for (let i = 0; i < node.length; i++) {
        const item = node[i];
        const next = visitPrefixed(item);
        if (next !== item) {
          out ??= node.slice(0, i);
          out.push(next);
        } else if (out) {
          out.push(item);
        }
      }
      return out ?? node;
    }
    if (!isRecord(node)) return node;
    const objectKeys = Object.keys(node);
    const sig = JSON.stringify(objectKeys);
    let plan = planCache.get(sig);
    if (!plan) {
      plan = prefixPlan(objectKeys, prefixes, cachedPrefix);
      planCache.set(sig, plan);
    }
    if (plan.size === 0) {
      let out: JsonObject | undefined;
      for (let i = 0; i < objectKeys.length; i++) {
        const key = objectKeys[i]!;
        const field = node[key];
        const next = visitPrefixed(field);
        if (next !== field) {
          out ??= copyObjectUpTo(node, i);
          out[key] = next;
        } else if (out) {
          out[key] = field;
        }
      }
      return out ?? node;
    }
    const out: JsonObject = {};
    const groups = new Map<string, JsonObject>();
    for (const key of objectKeys) {
      const field = node[key];
      const prefix = cachedPrefix(key);
      const action = prefix === undefined ? undefined : plan.get(prefix);
      if (prefix === undefined || action === undefined) {
        out[key] = visitPrefixed(field);
        continue;
      }
      const short = key.slice(prefix.length);
      const head = prefix.slice(0, -1);
      if (action === "strip") out[short] = visitPrefixed(field);
      else {
        let group = groups.get(head);
        if (!group) {
          group = {};
          groups.set(head, group);
          out[head] = group;
        }
        group[short] = visitPrefixed(field);
      }
      count++;
      used.add(head);
    }
    return out;
  };
  const renamed = visitPrefixed(value);
  return count ? { value: renamed, count, keys: used } : undefined;
}

/** For each repeated prefix among one object's keys: strip it, group its keys under its head, or neither. */
function prefixPlan(
  keys: string[],
  prefixes: Set<string>,
  getPrefix: (key: string) => string | undefined,
): Map<string, "strip" | "group"> {
  const byPrefix = new Map<string, string[]>();
  const names = new Map<string, number>();
  const taken = new Set<string>();
  for (const key of keys) {
    const prefix = getPrefix(key);
    const active = prefix !== undefined && prefixes.has(prefix);
    const name = active ? key.slice(prefix.length) : key;
    names.set(name, (names.get(name) ?? 0) + 1);
    if (!active) {
      taken.add(key);
      continue;
    }
    let shorts = byPrefix.get(prefix);
    if (!shorts) {
      shorts = [];
      byPrefix.set(prefix, shorts);
    }
    shorts.push(name);
  }
  const plan = new Map<string, "strip" | "group">();
  if (byPrefix.size === 0) return plan;
  for (const [prefix, shorts] of byPrefix) {
    if (!shorts.every((short) => names.get(short) === 1)) continue;
    plan.set(prefix, "strip");
    for (const short of shorts) taken.add(short);
  }
  for (const [prefix, shorts] of byPrefix) {
    if (plan.has(prefix)) continue;
    const head = prefix.slice(0, -1);
    // `"head":{…}` costs the head, its quotes, a colon and two braces; each key saves the prefix.
    if (shorts.length * prefix.length <= head.length + 5 || taken.has(head)) continue;
    plan.set(prefix, "group");
    taken.add(head);
  }
  return plan;
}

/** Null, an empty string, an empty array or an empty object. */
function isEmpty(value: unknown): boolean {
  if (value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (!isRecord(value)) return false;
  for (const key in value) if (Object.hasOwn(value, key)) return false;
  return true;
}

function isColorValue(field: unknown): boolean {
  if (typeof field !== "string" || field.length < 4) return false;
  const trimmed = field.trim();
  if (trimmed.length < 4) return false;
  const c = trimmed.charCodeAt(0);
  if (c !== 35 && c !== 114 && c !== 82 && c !== 104 && c !== 72) return false;
  return COLOR.test(trimmed);
}

function isUuidString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 36 &&
    value.charCodeAt(8) === 45 &&
    UUID.test(value)
  );
}

function isUuidValue(value: unknown): boolean {
  return (
    isUuidString(value) || (Array.isArray(value) && value.length > 0 && value.every(isUuidString))
  );
}

function uuidCount(value: unknown): number {
  return Array.isArray(value) ? value.length : 1;
}

/**
 * Whether any listed tool takes an id: a `format: "uuid"` or UUID-shaped `pattern`, or a property
 * named like `id`, `orderId` or `order_ids`, at any depth of its input schema.
 */
function acceptsIds(tools: readonly McpTool[]): boolean {
  for (const tool of tools) {
    const stack: unknown[] = [tool.inputSchema];
    while (stack.length) {
      const schema = stack.pop();
      if (!isRecord(schema)) continue;
      if (
        schema.format === "uuid" ||
        (typeof schema.pattern === "string" && /[\da-f]\{8\}/i.test(schema.pattern))
      )
        return true;
      if (isRecord(schema.properties)) {
        for (const [key, child] of Object.entries(schema.properties)) {
          if (ID_PROPERTY.test(key)) return true;
          stack.push(child);
        }
      }
      for (const keyword of ["items", "anyOf", "oneOf", "allOf"]) {
        const child = schema[keyword];
        // Not a spread: a list can hold more branches than a call takes arguments.
        if (Array.isArray(child)) for (const branch of child) stack.push(branch);
        else if (child) stack.push(child);
      }
    }
  }
  return false;
}

/** Count JSON whitespace without changing number or string spellings. */
function indentation(parts: AnswerPart[]) {
  let chars = 0;
  let lines = 0;
  for (const part of parts) {
    const text = part.text;
    if (text === undefined) continue;
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (quoted) {
        if (code === 92) index++;
        else if (code === 34) quoted = false;
      } else if (code === 34) {
        quoted = true;
      } else if (code === 32 || code === 9 || code === 13 || code === 10) {
        chars++;
        if (code === 10 || (code === 13 && text.charCodeAt(index + 1) !== 10)) lines++;
      }
    }
  }
  return { chars, lines };
}

function walkObjects(value: unknown, visit: (node: JsonObject) => void): void {
  if (Array.isArray(value)) for (const item of value) walkObjects(item, visit);
  else if (isRecord(value)) {
    visit(value);
    for (const field of Object.values(value)) walkObjects(field, visit);
  }
}
