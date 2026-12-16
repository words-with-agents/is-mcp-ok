import { expect, test } from "vite-plus/test";
import { checkMcpAnswer } from "../src/index.ts";
import type { McpToolResult } from "../src/types.ts";
import { MCP_SESSION_SENTINEL as S } from "./support/session-fixtures.ts";

const ONE_LINE = `${S} finds an order by its number.`;
const schema = {
  type: "object",
  properties: Object.fromEntries(
    Array.from({ length: 20 }, (_, n) => [`field${n}`, { type: "string", description: S }]),
  ),
};

/** Search matches, the first `full` of them with their whole description and schema. */
const matches = (count: number, full: number) =>
  Array.from({ length: count }, (_, n) =>
    n < full
      ? { path: `shop.tool_${n}`, description: ONE_LINE.repeat(15), inputSchema: schema }
      : { path: `shop.tool_${n}`, description: ONE_LINE },
  );
const text = (data: unknown): McpToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
});
const advice = (result: McpToolResult) =>
  checkMcpAnswer({ name: "search_tools", result }).advice.filter(
    ({ rule }) => rule === "answer/list-details",
  );

const details = {
  rule: "answer/list-details",
  severity: "info",
  tool: "search_tools",
  message: expect.any(String),
  fix: expect.stringMatching(/^Keep every row/),
  keys: ["description", "inputSchema"],
  count: 130,
};

test("names the long fields every row of a large list carries", () => {
  const found = advice(text(matches(130, 130)));
  expect(found).toEqual([details]);
  expect(JSON.stringify(found)).not.toContain(S);
});

test("measures a pretty-printed list without its indentation", () => {
  const properties = Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`f${n}`, { t: n }]));
  const rows = Array.from({ length: 100 }, (_, n) => ({
    n,
    a: 1,
    b: 2,
    c: 3,
    schema: { properties },
  }));
  const result: McpToolResult = {
    content: [{ type: "text", text: JSON.stringify(rows, null, 8) }],
  };
  expect(advice(result)).toMatchObject([{ keys: ["schema"], count: 100 }]);
});

test("finds the list inside an object and in structuredContent alone", () => {
  const data = { page: { items: matches(130, 130) }, total: 130 };
  expect(advice(text(data))).toEqual([details]);
  expect(advice({ content: [], structuredContent: data })).toEqual([details]);
});

test("shows only the count when a long field's name could be data", () => {
  const rows = matches(130, 130).map(({ description }, n) => ({ n, [`${S} 1`]: description }));
  const [found] = advice(text(rows));
  expect(found).toMatchObject({ count: 130 });
  expect(found).not.toHaveProperty("keys");
});

const quiet: Record<string, McpToolResult> = {
  "a large list with long fields in its first rows only": text(matches(400, 8)),
  "a list too small to matter": text(
    matches(10, 10).map(({ path, description }) => ({ path, description })),
  ),
  "a few large records": text(
    matches(130, 130)
      .slice(0, 9)
      .map((row) => ({ ...row, body: S.repeat(1_000) })),
  ),
  "a list with long fields in fewer than half of its rows": text(matches(100, 40)),
  "a large list of short rows": text(matches(1_000, 0)),
  "one large document beside a list": text({ body: S.repeat(20_000), items: matches(12, 12) }),
  prose: { content: [{ type: "text", text: ONE_LINE.repeat(2_000) }] },
  "an error": { ...text(matches(130, 130)), isError: true },
};
for (const [name, result] of Object.entries(quiet))
  test(`no advice: ${name}`, () => expect(advice(result)).toEqual([]));
