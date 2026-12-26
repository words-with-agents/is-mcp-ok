import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vite-plus/test";
import {
  MCP_SESSION_PAGE,
  checkMcpSession,
  mcpSessionLink,
  normalizeSession,
  readMcpSessionLink,
} from "../src/index.ts";
import { MCP_SESSION_SENTINEL as S, mcpSessionFixtures } from "./support/session-fixtures.ts";

const code = (text: string) => deflateRawSync(Buffer.from(text)).toString("base64url");

describe("checkMcpSession", () => {
  it("returns the session normalizeSession returns", () => {
    for (const session of Object.values(mcpSessionFixtures))
      expect(checkMcpSession(session)).toEqual({ ok: true, session: normalizeSession(session) });
  });

  it("lists every problem at its path, quoting no value", () => {
    const checked = checkMcpSession({
      tools: [{ name: 1, description: S }, { description: S }],
      calls: [{ name: S, arguments: { q: S }, result: S }],
    });
    expect(checked).toEqual({
      ok: false,
      errors: [
        "tools[0] is not an MCP tool with a string `name`.",
        "tools[1] is not an MCP tool with a string `name`.",
        "calls[0].result: Expected a tools/call result or a JSON-RPC tools/call response.",
      ],
    });
  });

  it("stops listing after 20 problems and counts the rest", () => {
    const checked = checkMcpSession({ tools: Array.from({ length: 30 }, () => ({})) });
    if (checked.ok) throw new Error("expected errors");
    expect(checked.errors).toHaveLength(21);
    expect(checked.errors.at(-1)).toBe("…and 10 more.");
  });
});

describe("a session link", () => {
  it("carries every fixture in the fragment of the session page, and reads back the same session", async () => {
    for (const [name, session] of Object.entries(mcpSessionFixtures)) {
      const made = await mcpSessionLink(session);
      if (!("link" in made)) throw new Error(`${name} too long`);
      const url = new URL(made.link);
      expect(`${url.origin}${url.pathname}`, name).toBe(MCP_SESSION_PAGE);
      expect(url.search, name).toBe("");
      expect(made.link, name).not.toContain(S);
      const expected = { ok: true, session: normalizeSession(session) };
      expect(await readMcpSessionLink(made.link), name).toEqual(expected);
      expect(await readMcpSessionLink(url.hash), name).toEqual(expected);
      expect(await readMcpSessionLink(url.hash.slice("#s=".length)), name).toEqual(expected);
    }
  });

  it("says how long a session too long for a link would be, instead of a link", async () => {
    const made = await mcpSessionLink(mcpSessionFixtures.orders, { max: 100 });
    expect(made).toEqual({ tooLong: expect.any(Number) });
    expect((made as { tooLong: number }).tooLong).toBeGreaterThan(100);
    // Exact length match with the encoded link across all three base64 padding remainders.
    for (const pad of ["", "a", "ab", "abc", "abcd", "abcde"]) {
      const session = { tools: [{ name: "t", description: `desc_${pad}` }] };
      const full = await mcpSessionLink(session, { max: 100_000 });
      if (!("link" in full)) throw new Error("expected link");
      const over = await mcpSessionLink(session, { max: full.link.length - 1 });
      expect(over).toEqual({ tooLong: full.link.length });
      expect(await readMcpSessionLink(full.link)).toEqual({
        ok: true,
        session: normalizeSession(session),
      });
    }
  });

  it("names what is wrong with a broken link, quoting nothing from it", async () => {
    const made = await mcpSessionLink(mcpSessionFixtures.orders);
    if (!("link" in made)) throw new Error("too long");
    const cases: [string, string][] = [
      [MCP_SESSION_PAGE, "The link carries no session"],
      [`${MCP_SESSION_PAGE}#s=${S}!`, "isn't base64url"],
      [made.link.slice(0, made.link.length / 2), "may be cut short"],
      [`#s=${code(`not json ${S}`)}`, "The session isn't JSON."],
      [`#s=${code(JSON.stringify({ tools: [{ name: 1, description: S }] }))}`, "tools[0]"],
    ];
    for (const [link, message] of cases) {
      const read = await readMcpSessionLink(link);
      expect(read.ok, message).toBe(false);
      const errors = JSON.stringify(read);
      expect(errors).toContain(message);
      expect(errors).not.toContain(S);
    }
  });

  it("refuses a session that inflates past 16 MiB", async () => {
    const read = await readMcpSessionLink(`#s=${code(" ".repeat(17 * 1024 * 1024))}`);
    expect(read).toEqual({ ok: false, errors: ["The session inflates past 16 MiB."] });
  });

  it("does not encode a compressible session that would inflate past 16 MiB", async () => {
    const session = { tools: [{ name: "search", description: "é".repeat(9 * 1024 * 1024) }] };
    expect(await mcpSessionLink(session)).toEqual({
      tooLargeBytes: Buffer.byteLength(JSON.stringify(session)),
    });
  });
});
