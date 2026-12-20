import { validate as draft07 } from "./generated/draft07.js";

/** Meta-schema errors against draft-07, as `pointer message` lines; empty when valid. */
export function draft07Errors(schema: unknown): string[] {
  if (draft07(schema)) return [];
  return (draft07.errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message}`);
}
