import { expect, test, vi } from "vite-plus/test";
import { answerMismatchAdvice } from "../src/answers/mismatch.ts";
import { answerMismatchCases, answerMismatchTools } from "./support/answers/mismatch.fixtures.ts";
import { MCP_SESSION_SENTINEL } from "./support/session-fixtures.ts";

const context = { tools: answerMismatchTools };

for (const [name, { call, ...rest }] of Object.entries(answerMismatchCases(MCP_SESSION_SENTINEL))) {
  const expected = "expect" in rest ? rest.expect : undefined;
  test(`${name}: ${expected ? "text-structured-mismatch" : "no advice"}`, () => {
    const advice = answerMismatchAdvice(call, context);
    if (!expected) {
      expect(advice).toEqual([]);
      return;
    }
    expect(advice).toHaveLength(1);
    const [only] = advice;
    expect(only).toEqual({
      rule: "answer/text-structured-mismatch",
      severity: "info",
      tool: call.name,
      pointer: expected.pointer,
      message: expect.stringMatching(expected.paging ? /paging keys/ : /^The text leaves out keys/),
      fix: expect.any(String),
      ...("keys" in expected ? { keys: expected.keys } : {}),
      count: expected.count,
    });
    expect(JSON.stringify(advice)).not.toContain(MCP_SESSION_SENTINEL);
  });
}

test("a number written elsewhere in JSON text doesn't stand in for a dropped total", () => {
  const items = [{ id: 7 }, { id: 9 }];
  const advice = answerMismatchAdvice(
    {
      name: "list_products",
      result: {
        content: [{ type: "text", text: JSON.stringify(items) }],
        structuredContent: { items, total: 9 },
      },
    },
    context,
  );
  expect(advice).toMatchObject([{ keys: ["total"], pointer: "/structuredContent/total" }]);
});

test("several text items are read one by one", () => {
  const advice = answerMismatchAdvice(
    {
      name: "list_products",
      result: {
        content: [
          { type: "text", text: JSON.stringify({ items: [1, 2] }) },
          { type: "text", text: JSON.stringify({ hasMore: true }) },
        ],
        structuredContent: { items: [1, 2], hasMore: true },
      },
    },
    context,
  );
  expect(advice).toEqual([]);
});

test("paging prose can carry a flag or total but not a continuation token", () => {
  const advice = answerMismatchAdvice(
    {
      name: "list_products",
      result: {
        content: [{ type: "text", text: "Showing 2 of 9 products. See next cursor." }],
        structuredContent: { total: 9, hasMore: true, nextCursor: "opaque-token" },
      },
    },
    context,
  );
  expect(advice).toMatchObject([
    { keys: ["nextCursor"], pointer: "/structuredContent/nextCursor" },
  ]);
});

// Filtering every text item for every key took seconds at this size.
test("reads thousands of text items without filtering them all for each key", () => {
  const keys = Array.from({ length: 20_000 }, (_, index) => `k${index}`);
  const started = performance.now();
  const advice = answerMismatchAdvice(
    {
      name: "list_products",
      result: {
        content: keys.map((key) => ({ type: "text", text: `{"${key}":1}` })),
        structuredContent: Object.fromEntries(keys.map((key) => [key, 1])),
      },
    },
    context,
  );
  expect(advice).toEqual([]);
  expect(performance.now() - started).toBeLessThan(3000);
});

test.each(["constructor", "toString", "__proto__"])(
  "takes %j as shown by any object in the text, which inherits it",
  (key) => {
    const advice = answerMismatchAdvice(
      {
        name: "list_products",
        result: {
          content: [
            { type: "text", text: "{}" },
            { type: "text", text: "{}" },
          ],
          structuredContent: JSON.parse(`{"${key}":1,"total":2}`),
        },
      },
      context,
    );
    expect(advice).toMatchObject([{ keys: ["total"], count: 1 }]);
  },
);

// More items than one call takes arguments.
test("reads an array of 200,000 items when a key is missing from the text", () => {
  const values = Array.from({ length: 200_000 }, (_, index) => index);
  const advice = answerMismatchAdvice(
    {
      name: "list_products",
      result: {
        content: [{ type: "text", text: JSON.stringify({ values }) }],
        structuredContent: { values, total: 9 },
      },
    },
    context,
  );
  expect(advice).toMatchObject([{ keys: ["total"], count: 1 }]);
});

test("doesn't serialize the text's JSON again when the text has every key", () => {
  const structuredContent = { items: [{ id: 1 }, { id: 2 }], total: 2 };
  const call = {
    name: "list_products",
    result: {
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
      structuredContent,
    },
  };
  const stringify = vi.spyOn(JSON, "stringify");
  try {
    expect(answerMismatchAdvice(call, context)).toEqual([]);
    expect(stringify).not.toHaveBeenCalled();
  } finally {
    stringify.mockRestore();
  }
});

test("doesn't serialize the text's JSON subtrees when only primitive keys are missing", () => {
  const items = Array.from({ length: 50 }, (_, id) => ({ id, meta: { tag: `t${id}` } }));
  const call = {
    name: "list_products",
    result: {
      content: [{ type: "text", text: JSON.stringify({ items }) }],
      structuredContent: { items, nextCursor: "abc123", total: 50 },
    },
  };
  const stringify = vi.spyOn(JSON, "stringify");
  try {
    expect(answerMismatchAdvice(call, context)).toMatchObject([
      { keys: ["nextCursor", "total"], count: 2 },
    ]);
    expect(stringify).not.toHaveBeenCalled();
  } finally {
    stringify.mockRestore();
  }
});
