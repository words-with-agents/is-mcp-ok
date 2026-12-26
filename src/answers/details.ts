import { isRecord, jsonSize } from "../json.ts";
import { reportableKeys } from "../keys.ts";
import { claudeTokens, MCP_CHARS_PER_TOKEN } from "../tokens.ts";
import type { McpAdvice, McpCall } from "../types.ts";
import { answerChars } from "./answer.ts";
import { answerParts, type AnswerPart } from "./causes.ts";

/** Below this, an answer is small enough for every row to stay whole. */
const LARGE_TOKENS = 10_000;
/** Fewer rows are more likely records the model asked for than a list to choose from. */
const MANY_ROWS = 10;
/** A field longer than a one-line description. */
const LONG_FIELD = 200;

interface LongFields {
  rows: number;
  keys: string[];
  chars: number;
}

/**
 * `answer/list-details`: a large answer that is mostly one list whose rows each carry long fields,
 * such as a search that returns every match's full schema. A list with long fields in only its
 * first rows gets no advice, since that is the fix.
 */
export function answerDetailsAdvice(call: McpCall): McpAdvice[] {
  return detailsAdvice(call);
}

/** Internal entry that accepts pre-parsed `answerParts` from `checkAnswer`. */
export function detailsAdvice(call: McpCall, parts?: AnswerPart[]): McpAdvice[] {
  const chars = answerChars(call.result);
  if (call.result.isError || claudeTokens(chars, MCP_CHARS_PER_TOKEN.answer) <= LARGE_TOKENS)
    return [];
  let largest: LongFields | undefined;
  // The fields are measured compact, so the answer is too, or indentation would hide them.
  let compact = chars;
  for (const part of parts ?? answerParts(call)) {
    if (part.text !== undefined) compact -= part.text.length - jsonSize(part.data);
    const found = largestList(part.data);
    if (found && found.chars > (largest?.chars ?? 0)) largest = found;
  }
  if (!largest || largest.chars < compact / 2) return [];
  const keys = reportableKeys(largest.keys);
  return [
    {
      rule: "answer/list-details",
      severity: "info",
      tool: call.name,
      message: "Long fields repeated in the rows of one list make up most of this large answer.",
      fix: "Keep every row, but send the long fields only in the first few. Shorten them to one line or drop them in the rest, and say in the tool's description how to get a full row, such as by its exact name or id.",
      ...(keys ? { keys } : {}),
      count: largest.rows,
    },
  ];
}

/** The list, at any depth, whose long fields hold the most characters. */
function largestList(value: unknown): LongFields | undefined {
  let largest: LongFields | undefined;
  const stack = [value];
  while (stack.length) {
    const node = stack.pop();
    if (Array.isArray(node) && node.length >= MANY_ROWS && node.every(isRecord)) {
      const found = longFields(node);
      if (found.chars > (largest?.chars ?? 0)) largest = found;
    }
    if (typeof node === "object" && node !== null)
      for (const child of Object.values(node)) stack.push(child);
  }
  return largest;
}

/** The fields that are long in more than half of the rows. */
function longFields(rows: Record<string, unknown>[]): LongFields {
  const long = new Map<string, { rows: number; chars: number }>();
  for (const row of rows) {
    for (const [key, field] of Object.entries(row)) {
      // Numbers, booleans, null and short strings (<= 33 chars, max 33*6+2 = 200 escaped) can never exceed LONG_FIELD.
      if (
        field === null ||
        typeof field === "boolean" ||
        typeof field === "number" ||
        (typeof field === "string" && field.length <= 33)
      )
        continue;
      const size = jsonSize(field);
      if (size <= LONG_FIELD) continue;
      const seen = long.get(key) ?? { rows: 0, chars: 0 };
      long.set(key, { rows: seen.rows + 1, chars: seen.chars + size });
    }
  }
  const fields = [...long].filter(([, field]) => field.rows > rows.length / 2);
  return {
    rows: rows.length,
    keys: fields.map(([key]) => key),
    chars: fields.reduce((sum, [, field]) => sum + field.chars, 0),
  };
}
