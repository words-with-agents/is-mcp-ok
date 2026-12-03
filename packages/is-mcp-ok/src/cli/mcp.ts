// `is-mcp-ok mcp`: serves the server check and the result check as an MCP server over stdio, for an
// agent that wants them as tools. The tools are defined once with @agntn/tools; the rest of the CLI
// keeps its own argv parsing, since `runCli` would take `--header` only as a JSON array.
import { readFile } from "node:fs/promises";
import { defineTool, Type, type ToolResult } from "@agntn/tools";
import { createMcpServer } from "@agntn/tools/mcp";
import { serveStdio } from "@agntn/tools/stdio";
import {
  checkMcpAnswer,
  fetchMcpToolList,
  isMcpHeaderName,
  McpFetchError,
  MCP_CLIENT_LABELS,
  mcpEndpointLabel,
  mcpReport,
  normalizeSession,
  normalizeToolList,
  normalizeToolResult,
  parseMcpEndpoint,
  type McpAnswerContext,
  type McpClient,
  type McpSession,
} from "../index.ts";
import pkg from "../../package.json" with { type: "json" };
import { parseJson, renderMcpText } from "./check.ts";
import { renderResultText } from "./check-result.ts";

const CLIENTS = Object.keys(MCP_CLIENT_LABELS) as McpClient[];

/** A check that can't run: the tool answers it as an error, with this text alone. */
class Refusal extends Error {}
const refuse = (message: string): never => {
  throw new Refusal(message);
};

const text = (value: string, isError = false): ToolResult<undefined> => ({
  content: [{ type: "text", text: value }],
  details: undefined,
  ...(isError ? { isError } : {}),
});

const clients = Type.Optional(
  Type.Array(Type.Enum(CLIENTS), {
    description: "Check only these clients. Leave it out to check every client.",
  }),
);
const format = Type.Optional(
  Type.Enum(["text", "json"], {
    description:
      "text (the default) prints what `is-mcp-ok` prints; json prints the report ismcpok.dev's POST /api/mcp answers.",
  }),
);

export const checkServerTool = defineTool({
  name: "is_mcp_ok_check_server",
  title: "Check an MCP server",
  description: `Use this when building, reviewing or debugging an MCP server, or before adding one to a client. Checks its tools/list against what each MCP client (${Object.values(MCP_CLIENT_LABELS).join(", ")}) does with it: the tools a client leaves out, cuts, rewrites or asks the user to confirm, each with its fix and docs link. Then what the list costs in Claude tokens, and advice on it. target is a running server's http(s) URL, read over Streamable HTTP as a client does (initialize, then every tools/list page), or the path of a tools/list or session saved as JSON. None of the server's tools is called. The answer names only the server's origin and never repeats a header. An error diagnostic means some client breaks on the list.`,
  effect: "read",
  openWorld: true,
  input: Type.Object(
    {
      target: Type.String({
        description:
          "The server's http(s) URL, or the path of a tools/list or session JSON file on this machine.",
      }),
      headers: Type.Optional(
        Type.Array(Type.String(), {
          description:
            'Headers sent with every request to a URL, each "Name: value", such as "Authorization: Bearer <token>". Never repeated in the answer.',
        }),
      ),
      clients,
      copilotStudioStandard: Type.Optional(
        Type.Boolean({
          description:
            "Count Copilot Studio's standard-harness breaks as errors. Needs copilot-studio among the clients checked.",
        }),
      ),
      format,
    },
    { additionalProperties: false },
  ),
  async execute(input, { signal }) {
    try {
      return text(await checkServer(input, signal));
    } catch (error) {
      if (error instanceof Refusal) return text(error.message, true);
      throw error;
    }
  },
});

export const checkResultTool = defineTool({
  name: "is_mcp_ok_check_result",
  title: "Check a tools/call result",
  description:
    "Use this when an MCP tool's answer looks too long or a client mangles it, or after changing what a tool returns. Checks one tools/call result, such as an answer an MCP tool just gave: its size in Claude tokens, what could be removed from it (pretty-printing, nulls, repeated text and more), advice on it, and what each client does with it (cuts it, saves it to a file or drops part of it). It repeats no value from the result. Pass the server's tools/list too for the tool's output schema and limits and the checks that need every tool, such as whether a UUID can be sent back; without it those are skipped.",
  effect: "read",
  input: Type.Object(
    {
      tool: Type.String({ description: "The name of the tool that answered." }),
      result: Type.String({
        description:
          "The tools/call result as JSON text: { content, structuredContent?, isError? }, or the JSON-RPC response carrying it.",
      }),
      tools: Type.Optional(
        Type.String({
          description:
            "The server's tools/list as JSON text: a tools array, { tools } or the JSON-RPC response carrying it.",
        }),
      ),
      clients,
      format,
    },
    { additionalProperties: false },
  ),
  execute(input) {
    try {
      return text(checkResult(input));
    } catch (error) {
      if (error instanceof Refusal) return text(error.message, true);
      throw error;
    }
  },
});

export const tools = [checkServerTool, checkResultTool];

async function checkServer(
  input: {
    target: string;
    headers?: string[];
    clients?: McpClient[];
    copilotStudioStandard?: boolean;
    format?: "text" | "json";
  },
  signal: AbortSignal | undefined,
): Promise<string> {
  const { target, copilotStudioStandard: standard } = input;
  const selected = input.clients?.length ? input.clients : undefined;
  if (standard && selected && !selected.includes("copilot-studio"))
    refuse("copilotStudioStandard needs copilot-studio among the clients checked.");
  const isUrl = /^[a-z][a-z\d+.-]*:\/\//iu.test(target);
  if (!isUrl && input.headers?.length)
    refuse("headers are sent to a server; a file has none. Leave them out or pass a URL.");
  const headers: Record<string, string> = {};
  for (const header of input.headers ?? []) {
    const colon = header.indexOf(":");
    const name = colon === -1 ? "" : header.slice(0, colon).trim();
    if (!isMcpHeaderName(name)) refuse('Each header is "Name: value" with a valid header name.');
    headers[name] = header.slice(colon + 1).trim();
  }

  // Messages and the report name the origin only: a path or query can hold a token.
  const endpoint = isUrl ? mcpEndpointLabel(target) : undefined;
  let session: McpSession;
  if (isUrl) {
    if (!parseMcpEndpoint(target)) refuse(`${endpoint} is not an http or https URL.`);
    try {
      session = await fetchMcpToolList(target, {
        headers,
        clientInfo: { name: "is-mcp-ok", version: pkg.version },
        // No Worker's subrequest budget here, so read as many pages as the CLI does.
        maxPages: 100,
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (!(error instanceof McpFetchError)) throw error;
      const hint =
        error.status === 401 || error.status === 403
          ? ' The server wants a token: pass one in headers, as "Authorization: Bearer <token>", or sign in with `npx is-mcp-ok <url> --login` in a terminal.'
          : "";
      return refuse(`Cannot read the MCP server at ${endpoint}: ${error.message}${hint}`);
    }
  } else {
    let raw: string;
    try {
      raw = await readFile(target, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return refuse(
        `Cannot read ${target}: ${code === "ENOENT" ? "no such file" : "not readable"}.`,
      );
    }
    session = parseJson(
      raw,
      (message) => refuse(`${target} is not a tools/list or session: ${message}.`),
      normalizeSession,
    );
  }

  const report = {
    source: isUrl ? ("url" as const) : ("json" as const),
    ...(endpoint ? { endpoint } : {}),
    ...mcpReport(session, {
      ...(selected ? { clients: selected } : {}),
      ...(standard ? { copilotStudioStandard: true } : {}),
      ...(endpoint ? { url: endpoint } : {}),
    }),
  };
  return input.format === "json"
    ? JSON.stringify(report, null, 2)
    : renderMcpText(report, endpoint ?? target);
}

function checkResult(input: {
  tool: string;
  result: string;
  tools?: string;
  clients?: McpClient[];
  format?: "text" | "json";
}): string {
  const { tool: name } = input;
  let context: McpAnswerContext = {};
  // An empty string is what some hosts fill an optional field with: it means no list.
  if (input.tools?.trim()) {
    const { tools } = parseJson(
      input.tools,
      (message) => refuse(`tools is not a tools/list: ${message}.`),
      normalizeToolList,
    );
    const tool = tools.find((entry) => entry.name === name);
    context = { ...(tool ? { tool } : {}), tools };
  }
  const result = parseJson(
    input.result,
    (message) => refuse(`result is not a tools/call result: ${message}.`),
    normalizeToolResult,
  );
  const selected = input.clients?.length ? input.clients : undefined;
  const answer = checkMcpAnswer({ name, result }, context, selected ? { clients: selected } : {});
  return input.format === "json"
    ? JSON.stringify(answer, null, 2)
    : renderResultText(answer, context);
}

const usage = `is-mcp-ok ${pkg.version}
Serves is-mcp-ok's checks as an MCP server over stdio, until stdin closes:
  is_mcp_ok_check_server  what \`is-mcp-ok <url | file>\` checks
  is_mcp_ok_check_result  what \`is-mcp-ok check-result\` checks

Usage: is-mcp-ok mcp      Add it to a client as a stdio server, such as
                          claude mcp add is-mcp-ok -- npx -y is-mcp-ok mcp
Options:
  -h, --help              Print this help
`;

export function run(argv: string[]): void {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    process.stdout.write(usage);
    return;
  }
  if (argv.length) {
    process.stderr.write(`is-mcp-ok mcp takes no arguments, got ${argv[0]}\n\n${usage}`);
    process.exit(2);
  }
  serveStdio(() =>
    createMcpServer(
      {
        name: "is-mcp-ok",
        version: pkg.version,
        title: "is-mcp-ok",
        description: pkg.description,
        websiteUrl: pkg.homepage,
        instructions:
          "Use is-mcp-ok to check an MCP server or one of its answers against what MCP clients do with them. is_mcp_ok_check_server reads a server's tools/list (a URL or a saved JSON file) and reports the tools each client leaves out, cuts, rewrites or asks to confirm, with fixes, plus the list's cost in Claude tokens. is_mcp_ok_check_result checks one tools/call result: its tokens, what could be removed, and what each client does with it.",
      },
      tools,
    ),
  );
}
