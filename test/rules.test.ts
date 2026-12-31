import { describe, expect, test, vi } from "vite-plus/test";
import {
  checkMcpClientLimits,
  mcpClientRules,
  type CheckMcpToolListOptions,
  type McpTool,
  type McpToolList,
} from "../src/index.ts";
import { mcpFixtures } from "../src/fixtures.ts";

const scope = (rule: string) => mcpClientRules.find((candidate) => candidate.rule === rule)?.scope;

const object = (properties: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  type: "object",
  properties,
  ...extra,
});
const tool = (fields: Partial<McpTool> = {}): McpTool => ({
  name: "search",
  description: "Search the docs.",
  inputSchema: object(),
  ...fields,
});
const named = (length: number) => tool({ name: "t".repeat(length) });
const schema = (inputSchema: Record<string, unknown>) => tool({ inputSchema });

const cases = Object.fromEntries(
  Object.values(mcpFixtures)
    .filter((fixture) => scope(fixture.rule) !== "result")
    .map(({ rule, fail, pass, options }) => [
      rule,
      { fail: fail as McpTool | McpToolList, pass: pass as McpTool | McpToolList, options },
    ]),
);

function hits(rule: string, input: McpTool | McpToolList, options: CheckMcpToolListOptions = {}) {
  const client = mcpClientRules.find((candidate) => candidate.rule === rule)!.client;
  const list = "tools" in input && Array.isArray(input.tools) ? input : [input];
  return checkMcpClientLimits(list, { clients: [client], ...options }).filter(
    (finding) => finding.rule === rule,
  );
}

describe("tools/list rules", () => {
  test("every tool and server rule has a failing and a passing case", () => {
    const listRules = mcpClientRules.filter((rule) => rule.scope !== "result").map((r) => r.rule);
    expect(Object.keys(cases).sort()).toEqual(listRules.sort());
  });

  for (const [rule, { fail, pass, options }] of Object.entries(cases)) {
    test(rule, () => {
      const definition = mcpClientRules.find((candidate) => candidate.rule === rule)!;
      const target =
        definition.variant === "standard-harness"
          ? { ...options, copilotStudioStandard: true }
          : options;
      const found = hits(rule, fail, target);
      expect(found.length).toBeGreaterThan(0);
      for (const finding of found) {
        expect(finding).toMatchObject({
          client: definition.client,
          effect: definition.effect,
          severity: definition.severity,
          source: definition.source,
        });
        expect(finding.message).toBeTruthy();
        expect(finding.fix).toBeTruthy();
        expect("tool" in finding).toBe(definition.scope === "tool");
      }
      expect(hits(rule, pass, target)).toEqual([]);
    });
  }
});

describe("rule sources", () => {
  test("every rule cites an https source with an ISO date and a verbatim quote", () => {
    for (const rule of mcpClientRules) {
      expect(rule.source.url, rule.rule).toMatch(/^https:\/\//);
      expect(rule.source.checked, rule.rule).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(rule.source.checked).toISOString().slice(0, 10)).toBe(rule.source.checked);
      expect(rule.source.quote.trim(), rule.rule).not.toBe("");
      expect(rule.rule.startsWith(`${rule.client}/`), rule.rule).toBe(true);
    }
  });

  test("rule ids are unique", () => {
    const ids = mcpClientRules.map((rule) => rule.rule);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("forum sources lower the confidence", () => {
    for (const rule of mcpClientRules.filter((candidate) => candidate.source.kind === "forum"))
      expect(rule.confidence, rule.rule).toBe("medium");
  });
});

describe("rule details", () => {
  test("name lengths count the configured server name", () => {
    expect(
      hits("claude-code/tool-name-length", named(110), { serverName: "s".repeat(11) }),
    ).toEqual([]);
    const [finding] = hits("claude-code/tool-name-length", named(110), {
      serverName: "s".repeat(12),
    });
    expect(finding?.measured).toEqual({ value: 129, limit: 128, unit: "characters" });
    expect(finding?.message).not.toContain("one-character");
    expect(hits("claude-code/tool-name-length", named(121))[0]?.message).toContain(
      "even with a one-character server name",
    );
  });

  test("Codex measures `mcp__<server>__<tool>`", () => {
    expect(hits("codex/name-length", named(100), { serverName: "s".repeat(21) })).toEqual([]);
    const [finding] = hits("codex/name-length", named(100), { serverName: "s".repeat(22) });
    expect(finding?.measured).toEqual({ value: 129, limit: 128, unit: "characters" });
    expect(finding?.message).toContain("is 129 characters");
  });

  test("Claude Code skips the 2020-12 check for schemas declaring another dialect", () => {
    const draft07 = schema(
      object(
        { pair: { type: "array", items: [{ type: "string" }] } },
        { $schema: "http://json-schema.org/draft-07/schema#" },
      ),
    );
    expect(hits("claude-code/schema-draft-2020-12", draft07)).toEqual([]);
  });

  test("Claude Code reports every invalid top-level property name", () => {
    const found = hits(
      "claude-code/property-name",
      schema(object({ "a b": {}, "c/d": {}, ["x".repeat(65)]: {}, ok: {} })),
    );
    expect(found.map((finding) => finding.pointer)).toEqual([
      "/inputSchema/properties/a b",
      "/inputSchema/properties/c~1d",
      `/inputSchema/properties/${"x".repeat(65)}`,
    ]);
  });

  // More findings than one call takes arguments.
  test("Claude Code reports 200,000 invalid property names", () => {
    const names = Array.from({ length: 200_000 }, (_, index) => [`a b${index}`, {}]);
    expect(
      hits("claude-code/property-name", schema(object(Object.fromEntries(names)))),
    ).toHaveLength(200_000);
  });

  test("missing instructions needs the initialize result", () => {
    expect(hits("claude-code/missing-instructions", tool())).toEqual([]);
  });

  test("Codex lists the compaction passes it runs", () => {
    const [finding] = hits("codex/schema-size", cases["codex/schema-size"]!.fail);
    expect(finding?.message).toContain("strips every description");
    expect(finding?.measured?.unit).toBe("bytes");
    expect(finding?.measured?.value).toBeGreaterThan(5_000);
  });

  test("Codex ignores constraint values a description states", () => {
    const tool_ = tool({
      description: "Search the docs. Returns between 1 and 50 results.",
      inputSchema: object({ limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } }),
    });
    const [finding] = hits("codex/dropped-constraints", tool_);
    expect(finding?.pointer).toBe("/inputSchema/properties/limit/default");
    expect(finding?.message).toContain("`default`");
    expect(finding?.message).not.toContain("`maximum`");
  });

  test("Codex reports constraints only in the definitions it keeps", () => {
    const definitions = {
      used: { type: "string", pattern: "^u" },
      nested: { type: "string", pattern: "^n" },
      "un/used": { type: "string", pattern: "^x" },
    };
    const [finding] = hits(
      "codex/dropped-constraints",
      schema(
        object(
          { a: { $ref: "#/$defs/used" }, b: { $ref: "#/definitions/list" } },
          {
            $defs: definitions,
            definitions: { list: { type: "array", items: { $ref: "#/$defs/nested" } } },
          },
        ),
      ),
    );
    expect(finding?.affectedPointers).toEqual([
      "/inputSchema/$defs/used/pattern",
      "/inputSchema/$defs/nested/pattern",
    ]);
    expect(hits("codex/dropped-constraints", schema(object({}, { $defs: definitions })))).toEqual(
      [],
    );
  });

  test("dropped keywords that hold a schema are reported once, without their contents", () => {
    const text = { type: "string", pattern: "^x" };
    const labels = {
      type: "object",
      patternProperties: { "^x": text },
      propertyNames: text,
      unevaluatedProperties: false,
      not: { required: ["y"] },
      if: { required: ["a"] },
      else: { required: ["b"] },
      dependentRequired: { a: ["b"] },
    };
    const list = { type: "array", items: { type: "string" }, contains: text, minContains: 2 };
    const pair = { type: "array", prefixItems: [text], items: false, unevaluatedItems: false };
    const all = schema(object({ labels, list, pair }));
    const under = (name: string, keywords: string[]) =>
      keywords.map((keyword) => `/inputSchema/properties/${name}/${keyword}`);
    expect(hits("codex/dropped-constraints", all)[0]?.affectedPointers).toEqual([
      ...under("labels", Object.keys(labels).slice(1)),
      ...under("list", ["contains", "minContains"]),
      ...under("pair", ["prefixItems", "unevaluatedItems"]),
    ]);
    expect(hits("vscode/gpt-4-dropped-constraints", all)[0]?.affectedPointers).toEqual([
      ...under("labels", ["patternProperties", "propertyNames", "unevaluatedProperties"]),
      ...under("list", ["contains", "minContains"]),
      ...under("pair", ["unevaluatedItems"]),
    ]);
  });

  test("dropped keywords that allow everything are not reported", () => {
    const open = schema(
      object({
        labels: {
          type: "object",
          propertyNames: { type: "string" },
          patternProperties: {},
          unevaluatedProperties: true,
          dependentRequired: {},
        },
        list: { type: "array", items: { type: "string" }, prefixItems: [], unevaluatedItems: {} },
      }),
    );
    expect(hits("codex/dropped-constraints", open)).toEqual([]);
    expect(hits("vscode/gpt-4-dropped-constraints", open)).toEqual([]);
  });

  test("dropped constraints skip Zod's safe-integer bounds", () => {
    const zod = tool({
      inputSchema: object({
        offset: {
          type: "integer",
          minimum: Number.MIN_SAFE_INTEGER,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      }),
    });
    expect(hits("codex/dropped-constraints", zod)).toEqual([]);
    expect(hits("vscode/gpt-4-dropped-constraints", zod)).toEqual([]);
    const number = tool({
      inputSchema: object({ ratio: { type: "number", maximum: Number.MAX_SAFE_INTEGER } }),
    });
    expect(hits("codex/dropped-constraints", number)).toHaveLength(1);
  });

  test("Codex keywords count only descriptions that survive compaction", () => {
    const big = cases["codex/schema-size"]!.fail as McpTool;
    const described = {
      ...big,
      inputSchema: object({
        ...(big.inputSchema!.properties as object),
        limit: { type: "integer", maximum: 100, description: "At most 100." },
      }),
    };
    expect(hits("codex/dropped-constraints", described)).toHaveLength(1);
  });

  test("shared schemas use each tool's description regardless of tool order", () => {
    const inputSchema = object({ limit: { type: "number", maximum: 10 } });
    const covered = tool({ name: "covered", description: "Max 10", inputSchema });
    const missing = tool({ name: "missing", description: "Limit", inputSchema });
    for (const tools of [
      [covered, missing],
      [missing, covered],
    ]) {
      const findings = hits("codex/dropped-constraints", { tools });
      expect(findings.map((finding) => finding.tool)).toEqual(["missing"]);
    }
  });

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s skips only true defaults stated correctly",
    (rule) => {
      const withDescription = (description: string) =>
        schema(object({ enabled: { type: "boolean", default: true, description } }));
      for (const description of [
        "Defaults to true.",
        "The default is true.",
        "Return less (default: true).",
        "default: `true`",
        "Enabled true by default.",
      ])
        expect(hits(rule, withDescription(description)), description).toEqual([]);
      for (const description of ["Enable the feature.", "Defaults to false.", "true or false"]) {
        expect(hits(rule, withDescription(description))[0]?.pointer, description).toBe(
          "/inputSchema/properties/enabled/default",
        );
      }
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s counts a string default only where the prose declares it",
    (rule) => {
      const withDescription = (description: string) =>
        schema(object({ order: { type: "string", default: "desc", description } }));
      for (const description of [
        "Sort order. Defaults to desc.",
        "Sort order (default: `desc`).",
        "Sort order, asc or desc (default desc).",
        'Sort order: "asc" or "desc" (default).',
        "Newest first or not (default: desc).",
      ])
        expect(hits(rule, withDescription(description)), description).toEqual([]);
      for (const description of [
        "Sort order (ascending or descending).",
        "Sort order: asc or desc.",
      ])
        expect(hits(rule, withDescription(description)), description).toHaveLength(1);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s reports dropped defaults even when the default is false or empty",
    (rule) => {
      const undescribed = {
        owner: { type: ["string", "null"], default: null },
        archived: {
          type: ["boolean", "null"],
          default: false,
          description: "Filter by archived status.",
        },
        query: { type: "string", default: "" },
        tags: { type: "array", items: { type: "string" }, default: [] },
        options: { type: "object", default: {} },
        offset: { type: "integer", default: 0 },
      };
      expect(hits(rule, schema(object(undescribed)))[0]?.affectedPointers).toEqual([
        "/inputSchema/properties/owner/default",
        "/inputSchema/properties/archived/default",
        "/inputSchema/properties/query/default",
        "/inputSchema/properties/tags/default",
        "/inputSchema/properties/options/default",
        "/inputSchema/properties/offset/default",
      ]);
      const described = object({
        owner: { ...undescribed.owner, description: "Defaults to null." },
        archived: { ...undescribed.archived, description: "Default is false." },
        query: { ...undescribed.query, description: 'Default: "".' },
        tags: { ...undescribed.tags, description: "Default: []." },
        options: { ...undescribed.options, description: "Default: {}." },
        offset: { ...undescribed.offset, description: "Defaults to 0." },
      });
      expect(hits(rule, schema(described))).toEqual([]);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s reports dropped nonempty bounds but skips size minimums of zero",
    (rule) => {
      const bounded = {
        name: { type: "string", minLength: 1 },
        tags: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 },
        changes: { type: "object", minProperties: 1, description: "Fields to update." },
        note: { type: "string", minLength: 0 },
        labels: { type: "array", items: { type: "string" }, minItems: 0 },
        options: { type: "object", minProperties: 0 },
      };
      const required = { required: ["changes"] };
      expect(hits(rule, schema(object(bounded, required)))[0]?.affectedPointers).toEqual([
        "/inputSchema/properties/name/minLength",
        // Codex keeps `minItems`.
        ...(rule.startsWith("vscode") ? ["/inputSchema/properties/tags/minItems"] : []),
        "/inputSchema/properties/tags/maxItems",
        "/inputSchema/properties/changes/minProperties",
      ]);
      const described = {
        name: { ...bounded.name, description: "At least 1 character." },
        tags: { ...bounded.tags, description: "Between 1 and 3 tags." },
        changes: { ...bounded.changes, description: "Specify at least 1 field to update." },
      };
      expect(hits(rule, schema(object(described, required)))).toEqual([]);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s doesn't read a limit out of a longer number",
    (rule) => {
      const paged = (description: string) => ({
        ...schema(object({ offset: { type: "integer", minimum: 0 } })),
        description,
      });
      const pointer = ["/inputSchema/properties/offset/minimum"];
      expect(hits(rule, paged("Lists reports. Needs server 0.65+."))[0]?.affectedPointers).toEqual(
        pointer,
      );
      expect(hits(rule, paged("Needs server 0.0.5."))[0]?.affectedPointers).toEqual(pointer);
      expect(hits(rule, paged("Pages start at 0."))).toEqual([]);
      expect(hits(rule, paged("From 0.0 to 1.0."))).toEqual([]);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s compares declared numeric defaults by value, not unrelated limits",
    (rule) => {
      const withDescription = (value: number, description: string) =>
        schema(object({ limit: { type: "integer", default: value, maximum: 10, description } }));
      expect(hits(rule, withDescription(10, "Maximum: 10."))[0]?.affectedPointers).toEqual([
        "/inputSchema/properties/limit/default",
      ]);
      expect(hits(rule, withDescription(10, "Maximum: 10 (default 10)."))).toEqual([]);
      expect(hits(rule, withDescription(1000, "Maximum: 10. Defaults to 1e3."))).toEqual([]);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s recognizes numeric default shorthand without treating it as a string declaration",
    (rule) => {
      const withDescription = (value: number | string, description: string) =>
        schema(object({ limit: { type: typeof value, default: value, description } }));
      expect(hits(rule, withDescription(10, "Default 10."))).toEqual([]);
      expect(hits(rule, withDescription(10, "Page size (default 10, max 50)."))).toEqual([]);
      expect(hits(rule, withDescription(-100, "Default `-1e2`."))).toEqual([]);
      for (const [value, description] of [
        [50, "Page size (default 10, max 50)."],
        [10, "Not default 10."],
        ["10", "Default 10."],
      ] as const)
        expect(hits(rule, withDescription(value, description))[0]?.pointer, description).toBe(
          "/inputSchema/properties/limit/default",
        );
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s ignores incidental and negated mentions of defaults",
    (rule) => {
      const withDescription = (value: string | boolean, description: string) =>
        schema(object({ option: { type: typeof value, default: value, description } }));
      for (const [value, description] of [
        [true, "Include archived results, not just active ones (default: true)."],
        [true, "Returns all results, not just active ones, when enabled (true by default)."],
        [true, "Do not supply a value unless you want to override the default: true."],
        [true, "Include forks or not (default: true)."],
        ["all", 'Use a named scope, not a path: "all" (default), "docs", or "blog".'],
      ] as const)
        expect(hits(rule, withDescription(value, description)), description).toEqual([]);
      for (const [value, description] of [
        ["value", "The default value depends on the record type."],
        ["value", "The option (default value depends on the record type)."],
        [true, "It does not actually default to true."],
        [true, "It doesn't actually default to true."],
        [true, "Receipt delivery is not true by default."],
        [true, "Receipt delivery isn't `true` by default."],
        [true, "The default is not true."],
        [true, "Not default: true."],
        [true, "The flag is not set to true by default."],
        [true, "The flag is not (true by default)."],
        ["all", 'Use a named scope, but not "all" (default).'],
      ] as const)
        expect(hits(rule, withDescription(value, description))[0]?.pointer, description).toBe(
          "/inputSchema/properties/option/default",
        );
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s matches array and object defaults ignoring spaces and quote style",
    (rule) => {
      const withDescription = (value: unknown, description: string) =>
        schema(
          object({
            v: {
              type: typeof value === "object" && !Array.isArray(value) ? "object" : "array",
              default: value,
              description,
            },
          }),
        );
      expect(
        hits(rule, withDescription(["model", "dataset"], 'Defaults to ["model", "dataset"].')),
      ).toEqual([]);
      expect(hits(rule, withDescription(["a", "b"], "Defaults to [ 'a', 'b' ]."))).toEqual([]);
      expect(hits(rule, withDescription({ sort: "asc" }, "Defaults to {'sort': 'asc'}."))).toEqual(
        [],
      );
      expect(hits(rule, withDescription(["a", "b"], "Defaults to ['b', 'a']."))).toHaveLength(1);
      expect(hits(rule, withDescription(["New York"], 'Defaults to ["NewYork"].'))).toHaveLength(1);
      expect(
        hits(rule, withDescription(["Bob's project"], `Defaults to ['Bob"s project'].`)),
      ).toHaveLength(1);
      expect(
        hits(rule, withDescription(["Bob's project"], String.raw`Defaults to ['Bob\'s project'].`)),
      ).toEqual([]);
      expect(
        hits(
          rule,
          withDescription(
            { city: "New York", tags: ["]"] },
            `Default: {"tags": [']'], 'city': "New York"}.`,
          ),
        ),
      ).toEqual([]);
    },
  );

  test.each(["codex/dropped-constraints", "vscode/gpt-4-dropped-constraints"])(
    "%s counts a strict date pattern described as YYYY-MM-DD",
    (rule) => {
      const withPattern = (pattern: string, description = "First date, formatted YYYY-MM-DD.") =>
        schema(object({ from: { type: "string", pattern, description } }));
      for (const date of [
        // Zod 4's `z.iso.date()`.
        String.raw`^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))$`,
        String.raw`^\d{4}-\d{2}-\d{2}$`,
        String.raw`^(?:\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|02-(?:0[1-9]|1\d|2[0-9])))$`,
      ]) {
        expect(hits(rule, withPattern(date)), date).toEqual([]);
        expect(hits(rule, withPattern(date, "First date.")), date).toHaveLength(1);
      }
      for (const other of [
        "^\\d{4}-\\d{1,2}-\\d{1,2}$",
        "\\d{4}-\\d{2}-\\d{2}",
        "[",
        String.raw`^(?:19\d{2}|20[0-2]\d)-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$`,
        String.raw`^\d{4}-(?:0[1-24-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$`,
      ])
        expect(hits(rule, withPattern(other)), other).toHaveLength(1);
    },
  );

  test("VS Code checks gpt-4 constraints only along the paths its normalizer walks", () => {
    const defs = schema(object({}, { $defs: { q: { type: "string", maxLength: 3 } } }));
    expect(hits("vscode/gpt-4-dropped-constraints", defs)).toEqual([]);
    const nested = schema(
      object({ q: { type: "array", items: { type: "string", maxLength: 3 } } }),
    );
    expect(hits("vscode/gpt-4-dropped-constraints", nested)[0]?.pointer).toBe(
      "/inputSchema/properties/q/items/maxLength",
    );
  });

  test("VS Code builds the tool id from the announced server name", () => {
    const list = {
      initialize: { serverInfo: { name: "Context7", title: "Context 7 Docs" } },
      tools: [named(50)],
    };
    const [finding] = hits("vscode/name-length", list);
    expect(finding?.message).toContain("`mcp_context_7_doc_");
    expect(finding?.measured?.value).toBe(4 + 13 + 1 + 50);
  });

  test("VS Code array check reaches nested and combinator branches", () => {
    const found = hits(
      "vscode/array-without-items",
      schema(
        object({
          a: { anyOf: [{ type: "array" }, { type: "string" }] },
          b: { type: "object", properties: { c: { type: "array" } } },
        }),
      ),
    );
    expect(found[0]?.message).toContain("`/inputSchema/properties/a/anyOf/0`");
    expect(found[0]?.message).toContain("`/inputSchema/properties/b/properties/c`");
    expect(found[0]?.confidence).toBe("medium");
  });

  test("VS Code omits a tool whose pattern is not a regular expression where draft-07 has schemas", () => {
    const python = { type: "string", pattern: "(?i)abc" };
    const omitted = (inputSchema: Record<string, unknown>) =>
      hits("vscode/schema-draft-07", schema(inputSchema)).length === 1;
    expect(omitted(object({ q: python }))).toBe(true);
    expect(omitted(object({ q: { type: "array", items: python } }))).toBe(true);
    expect(omitted(object({}, { definitions: { q: python } }))).toBe(true);
    expect(omitted(object({ q: { type: "object", patternProperties: { "(?P<n>a)": {} } } }))).toBe(
      true,
    );
    // Only valid without the `u` flag, only valid with it.
    expect(omitted(object({ q: { type: "string", pattern: "^[\\w-.]+$" } }))).toBe(false);
    expect(omitted(object({ q: { type: "string", pattern: "[😀-😂]" } }))).toBe(false);
    expect(omitted(object({}, { $defs: { q: python } }))).toBe(false);
    expect(omitted(object({ q: { type: "object", default: python } }))).toBe(false);
    for (const draft of ["2019-09", "2020-12"]) {
      const $schema = `https://json-schema.org/draft/${draft}/schema`;
      expect(omitted(object({ q: python }, { $schema }))).toBe(false);
    }
  });

  test("VS Code validates against draft 2020-12 only when `$schema` names it", () => {
    const tuple = { q: { type: "array", items: [{ type: "string" }] } };
    const $schema = "https://json-schema.org/draft/2020-12/schema";
    expect(hits("vscode/schema-draft-07", schema(object(tuple)))).toEqual([]);
    expect(hits("vscode/schema-draft-07", schema(object(tuple, { $schema })))).toMatchObject([
      { message: expect.stringContaining("draft 2020-12 meta-schema (/properties/q/items") },
    ]);
    // Draft-07 rejects an empty `enum`; 2020-12 allows it.
    const empty = { q: { enum: [] } };
    expect(hits("vscode/schema-draft-07", schema(object(empty)))).toHaveLength(1);
    expect(hits("vscode/schema-draft-07", schema(object(empty, { $schema })))).toEqual([]);
  });

  test("VS Code checks schema-valued draft-07 dependencies", () => {
    const found = hits(
      "vscode/array-without-items",
      schema({
        $schema: "http://json-schema.org/draft-07/schema#",
        type: "object",
        dependencies: {
          flags: ["enabled"],
          search: object({ tags: { type: "array" } }),
        },
      }),
    );
    expect(found.map((finding) => finding.pointer)).toEqual([
      "/inputSchema/dependencies/search/properties/tags",
    ]);
  });

  test("Gemini CLI shows the cut name", () => {
    const [finding] = hits(
      "gemini-cli/name-length",
      tool({ name: "a".repeat(40) + "z".repeat(30) }),
      {
        serverName: "docs",
      },
    );
    expect(finding?.message).toContain(`\`mcp_docs_${"a".repeat(21)}...${"z".repeat(30)}\``);
  });

  test("Copilot Studio reports one finding per tool listing every pointer", () => {
    const found = hits(
      "copilot-studio/enum-as-string",
      schema(object({ a: { enum: ["x"] }, b: { items: { enum: ["y"] } } })),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("`/inputSchema/properties/b/items/enum`");
  });

  test("Copilot Studio skips an enum whose description names every value", () => {
    const found = hits(
      "copilot-studio/enum-as-string",
      schema(
        object({
          kind: {
            enum: ["issue", "other"],
            description: "issue: something broke. other: the rest.",
          },
          mode: { enum: ["fast", "slow"], description: "fast: skip the cache, slowly." },
          answer: { enum: ["id", "nom"], description: "Une idée de nom." },
          status: { enum: ["", "ready"], description: "Select ready." },
          pair: { enum: [["a", "b"]], description: "Choose a,b." },
        }),
      ),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.affectedPointers).toEqual([
      "/inputSchema/properties/mode/enum",
      "/inputSchema/properties/answer/enum",
      "/inputSchema/properties/status/enum",
      "/inputSchema/properties/pair/enum",
    ]);
  });

  test("dropped constraints don't copy a long description for every schema node", () => {
    const properties = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [
        `p${index}`,
        { type: "string", format: "uri", description: "A link." },
      ]),
    );
    const target = tool({ description: "word ".repeat(2000), inputSchema: object(properties) });
    const join = vi.spyOn(Array.prototype, "join");
    const found = hits("codex/dropped-constraints", target);
    const joined = join.mock.results.reduce((sum, result) => sum + String(result.value).length, 0);
    join.mockRestore();
    expect(found[0]?.affectedPointers).toHaveLength(100);
    expect(joined).toBeLessThan(100_000);
  });

  test("a long description without `default` is scanned once, not once per property", () => {
    const properties = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [`p${index}`, { type: "string", default: "en" }]),
    );
    const target = tool({ description: "word ".repeat(2000), inputSchema: object(properties) });
    const scan = vi.spyOn(RegExp.prototype, "test");
    const found = hits("codex/dropped-constraints", target);
    const scanned = scan.mock.calls.reduce((sum, [text]) => sum + String(text).length, 0);
    scan.mockRestore();
    expect(found[0]?.affectedPointers).toHaveLength(100);
    expect(scanned).toBeLessThan(100_000);
  });

  // JSON writes `1e400`, which parses as Infinity, the same as `null`.
  test.each([
    [[null], [Infinity]],
    [[Infinity], [null]],
  ])("a default of %o doesn't answer for one of %o", (first, second) => {
    const target = tool({
      description: `${"word ".repeat(300)}default: [null]`,
      inputSchema: object({ a: { default: first }, b: { default: second } }),
    });
    const [found] = hits("codex/dropped-constraints", target);
    expect(found?.affectedPointers).toEqual([
      `/inputSchema/properties/${Object.is(first[0], null) ? "b" : "a"}/default`,
    ]);
  });

  test.each([
    ["Use v1.0.", ["v1.0"], true],
    ["Use v1.0.1 or xv1.0", ["v1.0"], true],
    ["Use v1.01 or xv1.0", ["v1.0"], false],
    ["a/b+ and (c)", ["a/b+", "(c)"], true],
    ["𝒜1.5 or 1.5𝒜", ["1.5"], false],
  ])("enum values in %j: %j are named %s", (description, values, named) => {
    const target = schema(object({ a: { enum: values, description } }));
    expect(hits("copilot-studio/enum-as-string", target)).toHaveLength(named ? 0 : 1);
  });

  test("dotted enum values don't compile a pattern each", () => {
    const values = Array.from({ length: 5000 }, (_, index) => `v${index}.0`);
    const target = schema(object({ a: { enum: values, description: values.join(", ") } }));
    const start = performance.now();
    expect(hits("copilot-studio/enum-as-string", target)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test.each([
    ["Sorted. The default is", "desc.", { default: "desc" }],
    ["Ends with a", "b marker.", { pattern: "a\nb" }],
    ["", "", { format: "" }],
  ])("a statement split between %j and %j counts", (description, property, constraint) => {
    const target = tool({
      description,
      inputSchema: object({ a: { type: "string", description: property, ...constraint } }),
    });
    expect(hits("codex/dropped-constraints", target)).toEqual([]);
  });

  test("an unclosed `(default` is not rescanned from every later one", () => {
    const target = tool({
      description: "(default ".repeat(20_000),
      inputSchema: object({ a: { type: "string", default: "zz" } }),
    });
    const start = performance.now();
    expect(hits("codex/dropped-constraints", target)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test("a long enum is checked without searching its description once per value", () => {
    const values = Array.from({ length: 10_000 }, (_, index) => `v${index}`);
    const target = schema(object({ a: { enum: values, description: values.join(", ") } }));
    const start = performance.now();
    expect(hits("copilot-studio/enum-as-string", target)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test("Copilot Studio's integer exclusiveMinimum is a standard-harness warning", () => {
    const [finding] = hits(
      "copilot-studio/numeric-exclusive-minimum",
      schema(object({ count: { type: "integer", exclusiveMinimum: 0 } })),
    );
    expect(finding).toMatchObject({
      severity: "warn",
      standardHarnessSeverity: "error",
      confidence: "medium",
    });
    expect(finding?.message).toContain("standard harness");
  });

  test("Codex reports each description it drops with an untyped schema", () => {
    const words = { description: "Any value." };
    const [finding] = hits(
      "codex/untyped-schema",
      schema(
        object(
          {
            value: words,
            list: { type: "array", items: words },
            either: { anyOf: [words, { type: "null" }], description: "Kept." },
            odd: { type: "any", description: "An unknown type." },
            size: { minimum: 1, description: "A number to Codex." },
            silent: { title: "Silent" },
            ref: { $ref: "#/$defs/used", description: "Kept." },
          },
          { $defs: { used: words, unused: words } },
        ),
      ),
    );
    expect(finding?.affectedPointers).toEqual([
      "/inputSchema/properties/value/description",
      "/inputSchema/properties/list/items/description",
      "/inputSchema/properties/either/anyOf/0/description",
      "/inputSchema/properties/odd/description",
      "/inputSchema/$defs/used/description",
    ]);
  });

  test("Codex keeps a parameter that lists every type and declares `items`", () => {
    const type = ["string", "number", "boolean", "object", "array", "null"];
    const any = schema(object({ value: { type, items: {}, description: "Any value." } }));
    expect(hits("codex/untyped-schema", any)).toEqual([]);
    expect(hits("codex/assumed-string", any)).toEqual([]);
  });

  test("Codex reports each schema it turns into a string", () => {
    const [finding] = hits(
      "codex/assumed-string",
      schema(
        object({
          list: { type: "array" },
          pair: { type: ["array", "null"], prefixItems: [true] },
          any: true,
          rows: { type: "array", items: true },
          level: { enum: [1, 2] },
          version: { const: 2 },
          name: { enum: ["a", "b"] },
          map: { type: "object", additionalProperties: true },
          typed: { type: "integer", enum: [1, 2] },
        }),
      ),
    );
    expect(finding?.affectedPointers).toEqual(
      ["any", "list", "pair", "rows/items", "level", "version"].map(
        (path) => `/inputSchema/properties/${path}`,
      ),
    );
  });

  test("Claude Code rewrites names used only in required and dependency lists", () => {
    const [finding] = hits(
      "claude-code/normalized-text",
      schema(
        object({
          file: {
            type: "object",
            required: ["plain", "①"],
            dependentRequired: { ﬁ: ["plain"], plain: ["②"] },
            dependentSchemas: { "③": true },
            dependencies: { plain: ["④"], stable: { description: "⑤" } },
          },
        }),
      ),
    );
    expect(finding?.affectedPointers?.toSorted()).toEqual([
      "/inputSchema/properties/file/dependencies/plain/0",
      "/inputSchema/properties/file/dependentRequired/plain/0",
      "/inputSchema/properties/file/dependentRequired/ﬁ",
      "/inputSchema/properties/file/dependentSchemas/③",
      "/inputSchema/properties/file/required/1",
    ]);
  });

  test("Claude Code reports the schema names and values its Unicode clean-up changes, not the prose", () => {
    const [finding] = hits(
      "claude-code/normalized-text",
      schema(
        object({
          plain: { type: "string", enum: ["é", "한글", "✅\ufe0f"], description: "① ½ …" },
          "a/ﬁ": { type: "string", title: "①" },
          file: {
            type: "object",
            properties: { kind: { const: "a\u200bb", default: "½" } },
            patternProperties: { "^①$": { type: "string", pattern: "^[Ａ-Ｚ]+$" } },
          },
        }),
      ),
    );
    expect(finding?.affectedPointers?.toSorted()).toEqual(
      [
        "/inputSchema/properties/a~1ﬁ",
        "/inputSchema/properties/file/patternProperties/^①$",
        "/inputSchema/properties/file/patternProperties/^①$/pattern",
        "/inputSchema/properties/file/properties/kind/const",
        "/inputSchema/properties/file/properties/kind/default",
      ].toSorted(),
    );
  });

  test("each client names the tool it drops when two get the same name", () => {
    const list = {
      tools: [tool({ name: "get.item" }), tool({ name: "other" }), tool({ name: "get_item" })],
    };
    const [claude, ...more] = hits("claude-code/duplicate-name", list);
    expect(more).toEqual([]);
    expect(claude).toMatchObject({ tool: "get_item", pointer: "/name" });
    expect(claude?.message).toContain("loads only `get.item`, the first one listed");
    expect(hits("vscode/duplicate-id", list).map((finding) => finding.tool)).toEqual(["get.item"]);
    // Codex tells them apart with a hash, and Gemini CLI keeps the dot.
    expect(hits("codex/duplicate-name", list)).toEqual([]);
    expect(
      hits("codex/name-characters", list).map(({ tool, message }) => [
        tool,
        message.includes("followed by a 12-character hash"),
      ]),
    ).toEqual([
      ["get.item", true],
      ["get_item", true],
    ]);
    expect(hits("gemini-cli/duplicate-name", list)).toEqual([]);
    const slash = { tools: [tool({ name: "get/item" }), tool({ name: "get_item" })] };
    expect(hits("gemini-cli/duplicate-name", slash).map((finding) => finding.tool)).toEqual([
      "get/item",
    ]);
  });

  test("VS Code reports names that differ only after the 64th character of the id", () => {
    const list = {
      tools: [tool({ name: `${"t".repeat(64)}_a` }), tool({ name: `${"t".repeat(64)}_b` })],
    };
    expect(hits("vscode/duplicate-id", list)).toHaveLength(1);
  });

  test("Codex drops raw duplicates before distinguishing rewritten names", () => {
    const list = {
      tools: [
        tool({ name: "a.b" }),
        tool({ name: "a.b", description: "Different" }),
        tool({ name: "a_b" }),
      ],
    };
    expect(hits("codex/duplicate-name", list).map(({ tool }) => tool)).toEqual(["a.b"]);
    expect(
      hits("codex/name-characters", list).map(({ tool, message }) => [
        tool,
        message.includes("12-character hash"),
      ]),
    ).toEqual([
      ["a.b", true],
      ["a_b", true],
    ]);
  });

  test("VS Code names the distinct collision even when the first entry repeats", () => {
    const first = tool({ name: "get.item" });
    const list = { tools: [first, first, tool({ name: "get_item" }), { ...first }] };
    expect(hits("vscode/duplicate-id", list)).toHaveLength(1);
    expect(hits("vscode/duplicate-id", list)[0]?.message).toContain("`get.item` and `get_item`");
  });

  test("a tool listed twice with the same entry loses nothing", () => {
    const reordered = {
      inputSchema: { properties: {}, type: "object" },
      name: "search",
      description: "Search the docs.",
    };
    const list = { tools: [tool(), reordered] };
    for (const rule of ["claude-code", "codex", "gemini-cli"])
      expect(hits(`${rule}/duplicate-name`, list), rule).toEqual([]);
    expect(hits("vscode/duplicate-id", list)).toEqual([]);
  });

  test("Claude Code treats a null draft declaration as absent", () => {
    const input = schema({ type: "object", $schema: null, required: true });
    expect(hits("claude-code/schema-draft-2020-12", input)).toHaveLength(1);
  });

  test("Claude Code discards null root combinators before flattening", () => {
    const input = schema({ type: "object", anyOf: null });
    expect(hits("claude-code/root-combinator", input)).toEqual([]);
  });

  test('Claude Code reports a root combinator without `type: "object"` only as a tool left out', () => {
    const untyped = schema({ anyOf: [object({ a: {} }), object({ b: {} })] });
    expect(hits("claude-code/root-combinator", untyped)).toEqual([]);
    const [finding] = hits("claude-code/invalid-tool", untyped);
    expect(finding?.message).toContain("`/inputSchema/type` is missing");
    expect(finding?.message).not.toContain("none of them load");
    expect(finding?.affectedPointers).toEqual(["/inputSchema/type"]);
  });

  // What Claude Code 2.1.358, Codex 0.180.0 and Gemini CLI 0.74.1 did with each of these tools
  // beside a good one: `list` lost both tools, `tool` lost only the bad one.
  test.each<[string, Record<string, unknown>, Record<string, "list" | "tool">]>([
    [
      "no input schema",
      { inputSchema: undefined },
      { claude: "tool", codex: "list", gemini: "list" },
    ],
    [
      "a type array at the root",
      { inputSchema: { type: ["object"] } },
      { claude: "tool", gemini: "list" },
    ],
    [
      "properties as an array",
      { inputSchema: { type: "object", properties: [] } },
      { claude: "tool", codex: "tool", gemini: "list" },
    ],
    [
      "properties as null",
      { inputSchema: { type: "object", properties: null } },
      { gemini: "list" },
    ],
    [
      "a property as null",
      { inputSchema: object({ q: null }) },
      { claude: "tool", codex: "tool", gemini: "list" },
    ],
    ["a property as true", { inputSchema: object({ q: true }) }, { gemini: "list" }],
    [
      "a description as a number in a property",
      { inputSchema: object({ q: { type: "string", description: 1 } }) },
      { claude: "tool", codex: "tool" },
    ],
    ["required as null", { inputSchema: object({}, { required: null }) }, { gemini: "list" }],
    [
      "required as true",
      { inputSchema: object({}, { required: true }) },
      { claude: "tool", codex: "tool", gemini: "list" },
    ],
    [
      "an output schema as an array",
      { outputSchema: [] },
      { claude: "tool", codex: "list", gemini: "list" },
    ],
    ["a boolean output property", { outputSchema: object({ q: true }) }, { gemini: "list" }],
    ["the title as null", { title: null }, { gemini: "list" }],
    ["an icon as null", { icons: [null] }, { claude: "tool", codex: "list", gemini: "list" }],
    ["icon sizes as null", { icons: [{ src: "i.png", sizes: null }] }, { gemini: "list" }],
    ["execution as a string", { execution: "none" }, { claude: "tool", gemini: "list" }],
    ["_meta as an array", { _meta: [] }, { claude: "tool", codex: "list", gemini: "list" }],
  ])("%s costs each client what it really lost", (_, fields, lost) => {
    const found: Record<string, "list" | "tool"> = {};
    for (const finding of checkMcpClientLimits([tool(fields as Partial<McpTool>)], {
      clients: ["claude-code", "codex", "gemini-cli"],
    })) {
      if (finding.effect !== "excluded") continue;
      const whole = finding.message.includes("none of them load");
      found[finding.client.split("-")[0]!] = whole ? "list" : "tool";
    }
    expect(found).toEqual(lost);
  });

  test("Codex points at the keyword it can't read", () => {
    const pointer = (inputSchema: Record<string, unknown>) =>
      hits("codex/unsupported-schema", schema(inputSchema))[0]?.pointer;
    expect(
      pointer(object({ "a/b": { anyOf: [{}, { type: "array", items: { enum: "x" } }] } })),
    ).toBe("/inputSchema/properties/a~1b/anyOf/1/items/enum");
    expect(pointer(object({}, { $defs: 1 }))).toBeUndefined();
  });

  test("VS Code reports an untyped root only when it costs the tool its arguments", () => {
    const [finding] = hits("vscode/root-type", schema({ properties: { a: {} }, anyOf: [{}] }));
    expect(finding?.affectedPointers).toEqual(["/inputSchema/properties/a", "/inputSchema/anyOf"]);
    expect(hits("vscode/root-type", schema({}))).toEqual([]);
  });
});

test("the Directory title check reads annotations.title, not the top-level title", () => {
  const rules = (fields: Partial<McpTool>) =>
    checkMcpClientLimits({ tools: [tool(fields)] }).map((finding) => finding.rule);
  expect(rules({ title: "Search docs" })).toContain("claude-directory/missing-title");
  expect(rules({ annotations: { title: "Search docs" } })).not.toContain(
    "claude-directory/missing-title",
  );
});

test("a top-level title alone lowers the Directory title finding to medium confidence", () => {
  const finding = (fields: Partial<McpTool>) =>
    checkMcpClientLimits({ tools: [tool(fields)] }).find(
      (item) => item.rule === "claude-directory/missing-title",
    );
  expect(finding({ title: "Search docs" })).toMatchObject({
    confidence: "medium",
    message: expect.stringContaining("set only the top-level `title`"),
  });
  expect(finding({})).toMatchObject({
    confidence: "high",
    message: expect.stringContaining("has none"),
  });
});

test("ChatGPT's readOnlyHint check skips a tool that declares itself destructive", () => {
  const rules = (fields: Partial<McpTool>) =>
    checkMcpClientLimits({ tools: [tool(fields)] }).map((finding) => finding.rule);
  expect(rules({ annotations: { destructiveHint: true } })).not.toContain(
    "chatgpt/missing-read-only-hint",
  );
  expect(rules({ annotations: {} })).toContain("chatgpt/missing-read-only-hint");
});

test("ChatGPT's readOnlyHint finding names the setting that prompts", () => {
  const [finding] = checkMcpClientLimits(
    { tools: [tool({ annotations: {} })] },
    {
      clients: ["chatgpt"],
    },
  );
  expect(finding).toMatchObject({ severity: "info", confidence: "medium" });
  expect(finding?.message).toContain('"Allow read-only tools"');
  expect(finding?.message).not.toContain("by default");
});

test("the Directory hint fix follows the hints a tool declares", () => {
  const fix = (annotations: McpTool["annotations"]) =>
    checkMcpClientLimits({ tools: [tool({ annotations })] }).find(
      (finding) => finding.rule === "claude-directory/missing-hint",
    )?.fix;
  expect(fix({ readOnlyHint: false })).toContain("Add `destructiveHint: true`");
  expect(fix({ readOnlyHint: false })).not.toContain("readOnlyHint: true");
  const both = fix({ readOnlyHint: false, destructiveHint: false });
  expect(both).toContain("which MCP uses for tools that only add data");
  expect(both).not.toContain("readOnlyHint: true");
  expect(fix({})).toContain("`annotations.readOnlyHint: true` on read-only tools");
});

test("schema walk caching is scoped per check run and tracks nested ancestor descriptions", () => {
  const inputSchema = object({
    outer: {
      type: "object",
      description: "Nested limits stay between 1 and 50.",
      properties: {
        inner: {
          type: "object",
          properties: {
            limit: { type: "integer", minimum: 1, maximum: 50 },
            items: { type: "array" },
          },
        },
      },
    },
  });
  const target = tool({ inputSchema });
  expect(hits("vscode/gpt-4-dropped-constraints", target)).toEqual([]);
  expect(hits("vscode/array-without-items", target)).toHaveLength(1);

  // Mutating inputSchema between runs must not serve stale cached nodes.
  const outer = inputSchema.properties.outer as {
    properties: { inner: { properties: { items: Record<string, unknown> } } };
  };
  outer.properties.inner.properties.items = { type: "array", items: { type: "string" } };
  expect(hits("vscode/array-without-items", target)).toEqual([]);
});
