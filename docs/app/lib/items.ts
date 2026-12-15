export type McpItem = Record<string, unknown>;

/** Resource and template names need not be unique. */
export function mcpItemKey(item: McpItem) {
  for (const key of [item.uri, item.uriTemplate, item.name])
    if (typeof key === "string" && key) return key;
  return "";
}
