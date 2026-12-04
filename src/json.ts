/** A non-null, non-array object: the shape of every JSON object read off the wire. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The text parsed as JSON, or `undefined` when it isn't JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON: callers treat the text as plain text.
    return undefined;
  }
}

/** The characters in a value's JSON, or 0 when it has none (`undefined`). */
export function jsonSize(value: unknown): number {
  // `JSON.stringify` returns `undefined` for `undefined`, a function or a symbol, though its type says a string.
  const stringify: (value: unknown) => string | undefined = JSON.stringify;
  return stringify(value)?.length ?? 0;
}
