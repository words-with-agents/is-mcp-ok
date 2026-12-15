export type McpItem = Record<string, unknown>;

export function isMcpItem(value: unknown): value is McpItem {
  return value instanceof Object && !Array.isArray(value);
}

/** Resource and template names need not be unique. */
export function mcpItemKey(item: McpItem) {
  for (const key of [item.uri, item.uriTemplate, item.name])
    if (typeof key === "string" && key) return key;
  return "";
}
export function toolHints(
  tool: Record<string, unknown>,
): { label: string; tone: "error" | "neutral" }[] {
  const annotations = isMcpItem(tool.annotations) ? tool.annotations : {};
  const hints: { label: string; tone: "error" | "neutral" }[] = [];
  if (annotations.readOnlyHint === true) hints.push({ label: "Read-only", tone: "neutral" });
  else if (annotations.destructiveHint === true)
    hints.push({ label: "Destructive", tone: "error" });
  if (annotations.openWorldHint === true) hints.push({ label: "Open world", tone: "neutral" });
  return hints;
}
export function promptSchema(prompt: McpItem) {
  const properties: [string, McpItem][] = [];
  const required: string[] = [];
  for (const argument of Array.isArray(prompt.arguments) ? prompt.arguments : []) {
    if (!isMcpItem(argument)) continue;
    const { description, name, required: isRequired } = argument;
    if (typeof name !== "string" || !name) continue;
    properties.push([
      name,
      {
        type: "string",
        ...(typeof description === "string" ? { description } : {}),
      },
    ]);
    if (isRequired === true) required.push(name);
  }
  return { properties: Object.fromEntries(properties), required, type: "object" };
}
