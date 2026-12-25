import { expect, test } from "vite-plus/test";
import { listRuleFixtures } from "./support/list-rules.fixtures.ts";
import { normalizeToolList } from "../src/input.ts";
import { listAdvice } from "../src/list-rules.ts";
import { mcpReport } from "../src/report.ts";
import { MCP_SESSION_SENTINEL } from "./support/session-fixtures.ts";
import type { McpTool, McpToolList } from "../src/types.ts";

const fixtures = listRuleFixtures(MCP_SESSION_SENTINEL);

const RULES = [
  "list/description-no-when",
  "list/description-short",
  "list/description-shouts",
  "list/description-example",
  "list/parameter-no-description",
  "list/too-many-tools",
  "list/output-dotted-keys",
  "list/output-mixed-keys",
  "list/output-open-object",
  "list/concept-spellings",
  "list/no-instructions",
];

const rules = (list: McpToolList) => [...new Set(listAdvice(list).map((advice) => advice.rule))];

test("a non-string description does not suppress report advice for other tools", () => {
  const list = normalizeToolList({
    tools: [
      { name: "invalid", description: 42, inputSchema: { type: "object" } },
      { name: "lookup", description: "Find a record.", inputSchema: { type: "object" } },
    ],
  });
  const report = mcpReport(list);
  expect(report.toolCount).toBe(2);
  expect(report.advice.filter(({ tool }) => tool === "invalid")).toEqual([
    expect.objectContaining({ rule: "list/description-no-when" }),
  ]);
  expect(report.advice).toContainEqual(
    expect.objectContaining({ rule: "list/description-short", tool: "lookup" }),
  );
});

test("every list rule has a failing and a passing fixture, and nothing else is there", () => {
  expect(Object.keys(fixtures).sort()).toEqual(
    RULES.flatMap((rule) => [`${rule} fail`, `${rule} pass`]).sort(),
  );
});

for (const rule of RULES) {
  test(`${rule}: the failing fixture trips only this rule, at info`, () => {
    const advice = listAdvice(fixtures[`${rule} fail`]!);
    expect(advice.length).toBeGreaterThan(0);
    expect(advice.every((item) => item.rule === rule && item.severity === "info")).toBe(true);
    for (const item of advice) {
      expect(item.message).toMatch(/^[^\n]+\.$/);
      expect(item.fix.length).toBeGreaterThan(0);
    }
  });

  test(`${rule}: the passing fixture trips no list rule`, () => {
    expect(listAdvice(fixtures[`${rule} pass`]!)).toEqual([]);
  });
}

test("description-no-when names the tool and points at its description", () => {
  expect(listAdvice(fixtures["list/description-no-when fail"]!)).toEqual([
    expect.objectContaining({ tool: "find_invoices", pointer: "/description" }),
  ]);
});

const described = (description: string | undefined): McpToolList => ({
  tools: [{ name: "t", ...(description === undefined ? {} : { description }) }],
});

test.each([
  "Use this when the user asks about invoices.",
  "Searches invoices.\n\nWHEN TO USE: a customer asks for a bill.",
  "Lists invoices. Call this before get_invoice.",
  "Reads one invoice. If you need several, call find_invoices.",
  "You must call find_invoices before this tool.",
  "Prefer this over the export tool for one customer.",
])("description-no-when accepts %j", (description) => {
  expect(rules(described(description))).toEqual([]);
});

test.each([
  "Finds invoices for one customer, newest first.",
  "Ask any question about a repository and get an answer.",
  "You must call find_invoices first to get an id.",
  "",
  undefined,
])("description-no-when fires on %j", (description) => {
  expect(rules(described(description))).toEqual(["list/description-no-when"]);
});

test.each([
  ["Use this to list invoices.", true],
  ["  Use this to list invoices.   ", true],
  ["Use this to list a customer's invoices, newest first.", false],
])("description-short on %j is %s", (description, fires) => {
  expect(rules(described(description)).includes("list/description-short")).toBe(fires);
});

test("description-short leaves a missing description to description-no-when", () => {
  expect(rules(described(undefined))).toEqual(["list/description-no-when"]);
  expect(rules(described(""))).toEqual(["list/description-no-when"]);
});

test.each([
  ["Use this to read a file. NEVER guess the path.", true],
  ["IMPORTANT: use this to read a file, never a directory.", true],
  ["Use this to read a file. It is ALWAYS UTF-8.", true],
  ["Use this to read a file. Never guess the path; MUSTARD is not a word here.", false],
  ["Use this to read a file, and it is important to pass a path.", false],
])("description-shouts on %j is %s", (description, fires) => {
  expect(rules(described(description)).includes("list/description-shouts")).toBe(fires);
});

test.each([
  ["Use this to read a file.\nExample: t(path='a.txt')", true],
  ["Use this to read a file. Example call: path a.txt", true],
  ["Use this to read a file, such as:\n```\nt path=a.txt\n```", true],
  ["Use this to read a file. Called as t({ path: 'a.txt' }).", true],
  ["Use this to read a file; for example a log or a config.", false],
  ["Use this to read a file. It is not a counterexample: nothing here.", false],
])("description-example on %j is %s", (description, fires) => {
  expect(rules(described(description)).includes("list/description-example")).toBe(fires);
});

test("description-example does not rescan blank lines from each one", () => {
  const start = performance.now();
  expect(rules(described("\n".repeat(200_000)))).not.toContain("list/description-example");
  expect(performance.now() - start).toBeLessThan(2000);
});

test.each([
  ["lookup", "Use this when other-lookup() returns no results.", false],
  ["lookup", "Use this when other.lookup() returns no results.", false],
  ["-lookup", "Use this when you need to call -lookup().", true],
  ["other.lookup", "Use this when you need to call other.lookup().", true],
])("description-example checks calls to %s in %j", (name, description, fires) => {
  expect(rules({ tools: [{ name, description }] }).includes("list/description-example")).toBe(
    fires,
  );
});

test("parameter-no-description names the bare parameters, counted, on the properties", () => {
  const list: McpToolList = {
    tools: [
      {
        name: "t",
        description: "Use this when testing the list rules here.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "The id." },
            limit: { type: "integer" },
            cursor: { type: "string", description: "  " },
          },
        },
      },
    ],
  };
  expect(listAdvice(list)).toEqual([
    expect.objectContaining({
      rule: "list/parameter-no-description",
      tool: "t",
      pointer: "/inputSchema/properties",
      keys: ["cursor", "limit"],
      count: 2,
    }),
  ]);
});

test("too-many-tools fires above 30 and reports the count, not a tool", () => {
  const tools = (n: number): McpToolList => ({
    tools: Array.from({ length: n }, (_, i) => ({
      name: `t${i}`,
      description: "Use this when testing the list rules here.",
    })),
  });
  expect(rules(tools(30))).toEqual([]);
  expect(listAdvice(tools(31))).toEqual([
    expect.objectContaining({ rule: "list/too-many-tools", count: 31 }),
  ]);
  expect(listAdvice(tools(31))[0]).not.toHaveProperty("tool");
});

const withOutput = (outputSchema: McpTool["outputSchema"]): McpToolList => ({
  tools: [{ name: "t", description: "Use this when testing the list rules here.", outputSchema }],
});

test("output-dotted-keys reports the dotted names, nested ones too", () => {
  const advice = listAdvice(
    withOutput({
      type: "object",
      properties: {
        "order.id": { type: "string" },
        items: { type: "array", items: { type: "object", properties: { "line.sku": {} } } },
      },
    }),
  );
  expect(advice).toEqual([
    expect.objectContaining({
      rule: "list/output-dotted-keys",
      tool: "t",
      pointer: "/outputSchema",
      keys: ["line.sku", "order.id"],
      count: 2,
    }),
  ]);
});

test("output-mixed-keys reports the camelCase and snake_case names, not plain or marked ones", () => {
  const [advice] = listAdvice(
    withOutput({
      type: "object",
      properties: {
        id: {},
        _meta: {},
        __typename: {},
        createdAt: {},
        updated_at: {},
      },
    }),
  );
  expect(advice).toMatchObject({
    rule: "list/output-mixed-keys",
    keys: ["createdAt", "updated_at"],
    count: 2,
  });
  expect(advice!.message).toContain("2 key casing styles");
});

test("output-mixed-keys counts kebab-case as a style of its own", () => {
  expect(
    rules(withOutput({ type: "object", properties: { "created-at": {}, updatedAt: {} } })),
  ).toEqual(["list/output-mixed-keys"]);
});

test("a key name that isn't identifier-like is counted, never shown", () => {
  const advice = listAdvice(
    withOutput({
      type: "object",
      properties: { "a.b": {}, [`${MCP_SESSION_SENTINEL} with.spaces`]: {} },
    }),
  );
  expect(advice).toEqual([expect.objectContaining({ rule: "list/output-dotted-keys", count: 2 })]);
  expect(advice[0]!.keys).toBeUndefined();
  expect(JSON.stringify(advice)).not.toContain(MCP_SESSION_SENTINEL);
});

test("output-open-object points at the first open object and counts them all", () => {
  const advice = listAdvice(fixtures["list/output-open-object fail"]!);
  expect(advice).toEqual([
    expect.objectContaining({
      tool: "find_invoices",
      pointer: "/outputSchema/properties/invoices/items",
      count: 2,
    }),
  ]);
});

test.each([
  [{ type: "object" }, "/outputSchema"],
  [{ type: ["object", "null"], additionalProperties: {} }, "/outputSchema"],
  [{ type: "object", properties: {} }, "/outputSchema"],
])("output-open-object fires on %j", (schema, pointer) => {
  expect(listAdvice(withOutput(schema))).toEqual([
    expect.objectContaining({ rule: "list/output-open-object", pointer, count: 1 }),
  ]);
});

test.each([
  { type: "object", patternProperties: { "^x-": { type: "string" } } },
  { type: "object", anyOf: [{ properties: { a: {} } }] },
  { type: "object", $ref: "#/$defs/invoice" },
  { type: "object", additionalProperties: false },
  { type: "string" },
])("output-open-object leaves %j alone", (schema) => {
  expect(rules(withOutput(schema))).toEqual([]);
});

const inputs = (...tools: Record<string, Record<string, unknown>>[]): McpToolList => ({
  tools: tools.map((properties, index) => ({
    name: `tool_${index}`,
    description: "Use this when testing the list rules here.",
    inputSchema: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(properties).map(([key, schema]) => [
          key,
          { description: "A parameter.", ...schema },
        ]),
      ),
    },
  })),
});

test("concept-spellings reports each spelling of one concept across tools, at server level", () => {
  const advice = listAdvice(
    inputs({ organizationId: {} }, { organization_id: {} }, { OrganizationID: {}, orgId: {} }),
  );
  expect(advice).toEqual([
    {
      rule: "list/concept-spellings",
      severity: "info",
      message: "3 tools spell one input parameter 3 different ways.",
      fix: expect.any(String),
      keys: ["OrganizationID", "organizationId", "organization_id"],
      count: 3,
    },
  ]);
});

test("concept-spellings reads nested input parameters", () => {
  expect(
    rules(inputs({ filter: { type: "object", properties: { page_size: {} } } }, { pageSize: {} })),
  ).toEqual(["list/concept-spellings"]);
});

test("concept-spellings needs two tools: one tool with two spellings, or one spelling everywhere, is fine", () => {
  expect(rules(inputs({ userId: {}, user_id: {} }))).toEqual([]);
  expect(rules(inputs({ userId: {} }, { userId: {} }, { userId: {} }))).toEqual([]);
});

test("concept-spellings leaves abbreviations alone", () => {
  expect(rules(inputs({ orgId: {} }, { organizationId: {} }))).toEqual([]);
});

test("no-instructions fires only when the server sent initialize", () => {
  const tools = [{ name: "t", description: "Use this when testing the list rules here." }];
  expect(rules({ tools })).toEqual([]);
  expect(rules({ initialize: {}, tools })).toEqual(["list/no-instructions"]);
  expect(rules({ initialize: { instructions: "  \n" }, tools })).toEqual(["list/no-instructions"]);
  expect(listAdvice({ initialize: {}, tools })[0]).not.toHaveProperty("tool");
});
