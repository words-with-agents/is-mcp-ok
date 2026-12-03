/** A count as the page prints it: rounded, with thousands separators. */
export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/**
  How a fix reads: the exact command, the setting to add to a file, or, when neither exists, the change in words for
  an agent to make.
*/
export type FixView =
  | { type: "cmd"; text: string }
  | { type: "set"; text: string; file: string }
  | { type: "ask"; text: string };
