import { isRecord, valueKind } from "./json.ts";
import { escapePointer } from "./schema.ts";
import type { McpTool } from "./types.ts";

/** A field of a tool whose value isn't the type MCP defines for it. */
export interface ToolShapeProblem {
  pointer: string;
  /** The type MCP defines, as in "an object". */
  expected: string;
  value: unknown;
  /** The field is optional and `null`, which some clients read as left out. */
  omittable: boolean;
}

const ICON_THEMES = new Set<unknown>(["light", "dark"]);
const TASK_SUPPORT = new Set<unknown>(["required", "optional", "forbidden"]);

const isString = (value: unknown) => typeof value === "string";
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

/**
 * The fields the MCP SDK's client refuses when it parses `tools/list`, in the order of its
 * `ToolSchema`. `annotations` is left to MCP0010, which already explains what a wrong one breaks.
 */
export function toolShapeProblems(tool: McpTool): ToolShapeProblem[] {
  const problems: ToolShapeProblem[] = [];
  const need = (valid: boolean, pointer: string, expected: string, value: unknown) => {
    if (!valid) problems.push({ pointer, expected, value, omittable: false });
    return valid;
  };
  /** Whether an optional field holds a usable value. */
  const optional = <T>(
    value: unknown,
    valid: (value: unknown) => value is T,
    pointer: string,
    expected: string,
  ): value is T => {
    if (value === undefined) return false;
    if (valid(value)) return true;
    problems.push({ pointer, expected, value, omittable: value === null });
    return false;
  };
  const objectSchema = (schema: Record<string, unknown>, pointer: string) => {
    need(schema.type === "object", `${pointer}/type`, '`"object"`', schema.type);
    if (optional(schema.properties, isRecord, `${pointer}/properties`, "an object")) {
      for (const [name, value] of Object.entries(schema.properties))
        need(
          isRecord(value),
          `${pointer}/properties/${escapePointer(name)}`,
          "a schema object",
          value,
        );
    }
    optional(schema.required, isStrings, `${pointer}/required`, "an array of strings");
  };

  optional(tool.title, isString, "/title", "a string");
  optional(tool.description, isString, "/description", "a string");
  if (need(isRecord(tool.inputSchema), "/inputSchema", "an object", tool.inputSchema))
    objectSchema(tool.inputSchema!, "/inputSchema");
  if (optional(tool.outputSchema, isRecord, "/outputSchema", "an object"))
    objectSchema(tool.outputSchema, "/outputSchema");
  if (optional(tool.icons, Array.isArray, "/icons", "an array"))
    for (const [index, icon] of tool.icons.entries()) {
      const pointer = `/icons/${index}`;
      if (!isRecord(icon)) {
        need(false, pointer, "an object", icon);
        continue;
      }
      need(isString(icon.src), `${pointer}/src`, "a string", icon.src);
      optional(icon.mimeType, isString, `${pointer}/mimeType`, "a string");
      optional(icon.sizes, isStrings, `${pointer}/sizes`, "an array of strings");
      optional(
        icon.theme,
        (value): value is "light" | "dark" => ICON_THEMES.has(value),
        `${pointer}/theme`,
        '`"light"` or `"dark"`',
      );
    }
  if (optional(tool.execution, isRecord, "/execution", "an object"))
    optional(
      tool.execution.taskSupport,
      (value): value is "required" | "optional" | "forbidden" => TASK_SUPPORT.has(value),
      "/execution/taskSupport",
      '`"required"`, `"optional"` or `"forbidden"`',
    );
  optional(tool._meta, isRecord, "/_meta", "an object");
  return problems;
}

/** The first few problems as prose: "`/title` is null, not a string". */
export function describeShape(problems: ToolShapeProblem[], limit = 3): string {
  const shown = problems
    .slice(0, limit)
    .map(
      ({ pointer, expected, value }) =>
        `\`${pointer}\` is ${value === undefined ? "missing" : typeof value === "string" ? JSON.stringify(value.slice(0, 40)) : valueKind(value)}, not ${expected}`,
    );
  const rest = problems.length - shown.length;
  return shown.join("; ") + (rest > 0 ? `; and ${rest} more` : "");
}

/** What to change in the tool so every client's parser accepts it. */
export const SHAPE_FIX =
  'Send each field with the type MCP defines, with `type: "object"` at the root of the input schema, and leave out a field without a value instead of sending `null`.';
