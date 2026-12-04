import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { ANSWER_CAUSE_IDS } from "./support/answers/causes.fixtures.ts";
import { MCP_TOOL_LIST_CODES, mcpDocsUrl } from "../src/index.ts";

// The reference page every docs link of the library, the CLI and the site points into.
const page = readFileSync(
  new URL("../docs/content/docs/reference/mcp.md", import.meta.url),
  "utf8",
);

/** A heading's anchor as the docs site renders it: lower case, punctuation dropped, spaces to dashes. */
const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/`/gu, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/gu, "-");

/** Every anchor in the page's source: each heading's, and each explicit `{#id}`. */
const anchors = new Set([
  ...[...page.matchAll(/^#{2,6} (.+)$/gmu)].map((match) => slug(match[1]!)),
  ...[...page.matchAll(/\{#([\w-]+)\}/gu)].map((match) => match[1]!),
]);

test("mcpDocsUrl points at the reference page on ismcpok.dev", () => {
  const url = new URL(mcpDocsUrl("MCP0001"));
  expect(url.origin + url.pathname).toBe("https://ismcpok.dev/docs/reference/mcp");
});

test("the old CI link still lands on the reference page", () => {
  expect(anchors).toContain("run-in-ci");
});

test.each([...MCP_TOOL_LIST_CODES, ...ANSWER_CAUSE_IDS])(
  "the reference page has the anchor mcpDocsUrl gives %s",
  (code) => {
    expect(anchors).toContain(new URL(mcpDocsUrl(code)).hash.slice(1));
  },
);
