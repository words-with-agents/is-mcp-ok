import { expect, test } from "vite-plus/test";
import { walkSchema } from "../src/index.ts";
import { schemaNodesVia } from "../src/clients/shared.ts";
import { indexSchema } from "../src/schema.ts";

const nodes = (schema: unknown) =>
  [...walkSchema(schema)].map((node) => [node.pointer, node.label]);

test("walks every subschema root first with pointers and property labels", () => {
  expect(
    nodes({
      type: "object",
      properties: {
        filters: {
          type: "object",
          properties: { tags: { type: "array", items: { type: "string" } } },
        },
        mode: { anyOf: [{ const: "a" }, { const: "b" }] },
      },
      $defs: { cursor: { type: "string" } },
      not: { required: ["x"] },
    }),
  ).toEqual([
    ["", ""],
    ["/properties/filters", "filters"],
    ["/properties/filters/properties/tags", "filters.tags"],
    ["/properties/filters/properties/tags/items", "filters.tags[]"],
    ["/properties/mode", "mode"],
    ["/properties/mode/anyOf/0", "mode"],
    ["/properties/mode/anyOf/1", "mode"],
    ["/$defs/cursor", ""],
    ["/not", ""],
  ]);
});

test("escapes pointer tokens", () => {
  expect(nodes({ properties: { "a/b": {}, "c~d": {} } }).map(([pointer]) => pointer)).toEqual([
    "",
    "/properties/a~1b",
    "/properties/c~0d",
  ]);
});

test("walks tuple items and prefixItems", () => {
  expect(
    nodes({ items: [{ type: "string" }], prefixItems: [{ type: "number" }] }).map(([p]) => p),
  ).toEqual(["", "/prefixItems/0", "/items/0"]);
});

test("does not follow $ref or walk non-schemas", () => {
  expect(nodes({ $ref: "#", properties: { a: true, b: { $ref: "#" } } })).toEqual([
    ["", ""],
    ["/properties/b", "b"],
  ]);
  expect(nodes(true)).toEqual([]);
  expect(nodes([{}])).toEqual([]);
});

test("indexSchema records pre-order nodes, parents, keywords, and subtree bounds", () => {
  const sharedLeaf = { type: "string" };
  const schema = {
    type: "object",
    properties: {
      "a/b": { type: "object", properties: { leaf: sharedLeaf } },
      "c~d": sharedLeaf,
    },
    $defs: {
      hidden: { type: "object", properties: { inner: { type: "array" } } },
    },
    not: { type: "object", properties: { kept: { type: "number" } } },
  };
  const walked = [...walkSchema(schema)];
  const indexed = indexSchema(schema);
  expect(indexed.map((n) => [n.pointer, n.label])).toEqual(walked.map((n) => [n.pointer, n.label]));
  expect(indexed.map((n) => [n.pointer, n.keyword, n.parent?.pointer, n.subtreeEnd])).toEqual([
    ["", undefined, undefined, 8],
    ["/properties/a~1b", "properties", "", 3],
    ["/properties/a~1b/properties/leaf", "properties", "/properties/a~1b", 3],
    ["/properties/c~0d", "properties", "", 4],
    ["/$defs/hidden", "$defs", "", 6],
    ["/$defs/hidden/properties/inner", "properties", "/$defs/hidden", 6],
    ["/not", "not", "", 8],
    ["/not/properties/kept", "properties", "/not", 8],
  ]);

  const via = [
    ...schemaNodesVia({ name: "t", inputSchema: schema }, new Set(["properties", "not"])),
  ];
  expect(via.map((n) => n.pointer)).toEqual([
    "",
    "/properties/a~1b",
    "/properties/a~1b/properties/leaf",
    "/properties/c~0d",
    "/not",
    "/not/properties/kept",
  ]);
});
