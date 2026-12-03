import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mcpReport, normalizeSession } from "../src/index.ts";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// Runs the built CLI, so `pnpm build` comes first.
const cli = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("fixtures/deepwiki.json", import.meta.url));
const deepwiki = JSON.parse(readFileSync(fixture, "utf8")) as {
  initialize: unknown;
  tools: unknown[];
};

const TOKEN = "s3cret-mcp-token";
let http: Server;
let base: string;

beforeAll(async () => {
  // A Streamable HTTP server answering deepwiki's list, behind a token under /private.
  http = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (req.url?.startsWith("/private") && req.headers.authorization !== `Bearer ${TOKEN}`) {
        res.writeHead(401).end();
        return;
      }
      const message = JSON.parse(body) as { id?: number; method: string };
      if (message.id === undefined) {
        res.writeHead(202).end();
        return;
      }
      const result =
        message.method === "initialize" ? deepwiki.initialize : { tools: deepwiki.tools };
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

async function connect(mode: "legacy" | "auto"): Promise<Client> {
  const client = new Client(
    { name: "is-mcp-ok-test", version: "0.0.0" },
    { versionNegotiation: { mode } },
  );
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [cli, "mcp"], stderr: "pipe" }),
  );
  return client;
}

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>) =>
  (result.content as { type: string; text?: string }[])
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");

describe.each(["legacy", "auto"] as const)("is-mcp-ok mcp, %s client", (mode) => {
  let client: Client;
  beforeAll(async () => {
    client = await connect(mode);
  });
  afterAll(async () => {
    await client.close();
  });

  it("lists both checks as closed, read-only tools", async () => {
    expect(client.getServerVersion()).toMatchObject({ name: "is-mcp-ok" });
    expect(client.getInstructions()).toContain("is_mcp_ok_check_server");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "is_mcp_ok_check_server",
      "is_mcp_ok_check_result",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, title: tool.title });
    }
  });

  it("checks a saved tools/list as `is-mcp-ok <file>` does", async () => {
    const result = await client.callTool({
      name: "is_mcp_ok_check_server",
      arguments: { target: fixture, clients: ["claude-code"] },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toMatch(/^is-mcp-ok@\S+: MCP server .*3 tools, 1 client checked/u);
  });

  it("reads a server with a header it never repeats, and answers json on request", async () => {
    const result = await client.callTool({
      name: "is_mcp_ok_check_server",
      arguments: {
        target: `${base}/private/mcp?key=abc`,
        headers: [`Authorization: Bearer ${TOKEN}`],
        format: "json",
      },
    });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("key=abc");
    expect(JSON.parse(text)).toMatchObject({ source: "url", endpoint: base, toolCount: 3 });
  });

  it("answers an unreadable server as an error naming only its origin, with the token hint", async () => {
    const result = await client.callTool({
      name: "is_mcp_ok_check_server",
      arguments: { target: `${base}/private/mcp?key=abc` },
    });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain(`Cannot read the MCP server at ${base}`);
    expect(text).toContain("Authorization: Bearer <token>");
    expect(text).not.toContain("key=abc");
  });

  it("refuses an unknown argument instead of dropping it", async () => {
    const result = await client.callTool({
      name: "is_mcp_ok_check_server",
      arguments: { target: fixture, header: ["X: 1"] },
    });
    expect(result.isError).toBe(true);
  });

  it("checks one tools/call result as `is-mcp-ok check-result` does, quoting none of it", async () => {
    const secret = "result-sentinel-value";
    const payload = { id: secret, items: [null, null, { note: secret }] };
    const result = await client.callTool({
      name: "is_mcp_ok_check_result",
      arguments: {
        tool: "search",
        result: JSON.stringify({
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        }),
        tools: JSON.stringify({ tools: deepwiki.tools }),
        clients: ["claude-code"],
      },
    });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).toMatch(/^is-mcp-ok@\S+: answer of search\n/u);
    expect(text).not.toContain(secret);
  });

  it("answers a result that isn't JSON as an error", async () => {
    const result = await client.callTool({
      name: "is_mcp_ok_check_result",
      arguments: { tool: "search", result: "not json" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("result is not a tools/call result: not valid JSON");
  });

  it("passes is-mcp-ok's own check of its tools/list", async () => {
    const { tools } = await client.listTools();
    const report = mcpReport(
      normalizeSession({ initialize: { serverInfo: client.getServerVersion() }, tools }),
    );
    expect(report.diagnostics.filter((d) => d.severity !== "info")).toEqual([]);
  });
});
