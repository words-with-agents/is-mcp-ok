import type { McpCellStatus } from "./report.ts";

/** Findings and matrix cells use the same order. Only cells can be ok. */
export const severityRank: Record<McpCellStatus, number> = { ok: 0, info: 1, warn: 2, error: 3 };

export function worse<S extends McpCellStatus>(a: S, b: S): S {
  return severityRank[b] > severityRank[a] ? b : a;
}
