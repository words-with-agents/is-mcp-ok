// `is-mcp-ok check-result`: checks one tools/call result piped on stdin, such as an answer an
// agent just got, without a server or a session file.
import { readFile } from "node:fs/promises";
import { text as readStream } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { readerFlags, type Out } from "readerly";
import {
  checkMcpAnswer,
  MCP_CLIENT_LABELS,
  normalizeToolList,
  normalizeToolResult,
  type McpAnswer,
  type McpAnswerContext,
  type McpClient,
} from "../index.ts";
import pkg from "../../package.json" with { type: "json" };
import { parseJson } from "./check.ts";
import {
  adviceRecords,
  answerLines,
  findingRecord,
  OUTPUT_HELP,
  logSections,
  rerunWith,
  checkReaderFlags,
  startOut,
  usageError,
} from "./output.ts";

const CLIENTS = Object.keys(MCP_CLIENT_LABELS) as McpClient[];

const usage = `is-mcp-ok ${pkg.version}
Checks one MCP tools/call result read as JSON from stdin: its size in Claude tokens, what could be
removed from it, advice on it, and what each client does with it. It prints no value from it.

Usage: is-mcp-ok check-result --tool <name> [options] < result.json
                          stdin holds a tools/call result or the JSON-RPC response carrying it

Options:
  --tool <name>           The tool that answered
  --tools <file>          The server's tools/list as JSON (what \`is-mcp-ok <file>\` reads), for the
                          tool's output schema and limits and the checks that need every tool, such
                          as whether a UUID can be sent back. Without it, those are skipped
  --client <id>           Check only this client, repeatable:
                          ${CLIENTS.join(", ")}
  -h, --help              Print this help

Output:
  --json                  Print the check as JSON: one entry of \`is-mcp-ok --json\`'s answers
${OUTPUT_HELP}
Exit codes: 0 when no client check warns on the result, 1 when one does (a client cuts it, saves
it to a file or drops part of it), and 2 on invalid usage or input. Causes and advice are info and
never fail it.
`;

function fail(message: string): never {
  return usageError(message, "check-result");
}

export async function run(argv: string[]): Promise<number> {
  const out = startOut<McpAnswer>("check-result", argv);
  try {
    checkReaderFlags(argv);
    return await check(out, argv);
  } catch (error) {
    return out.fail(error);
  }
}

async function check(out: Out<McpAnswer>, argv: string[]): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: readerFlags(argv).rest,
      options: {
        tool: { type: "string" },
        tools: { type: "string" },
        client: { type: "string", multiple: true },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    fail((error as Error).message);
  }
  const { values } = args;
  if (values.help) {
    process.stdout.write(usage);
    return 0;
  }
  const name = values.tool;
  if (!name) fail("--tool names the tool that answered");
  const clients = values.client?.map((client) => {
    if (!CLIENTS.includes(client as McpClient))
      fail(`Unknown client ${client}; expected one of ${CLIENTS.join(", ")}`);
    return client as McpClient;
  });
  if (process.stdin.isTTY) fail("Pipe one tools/call result as JSON on stdin");

  let context: McpAnswerContext = {};
  if (values.tools !== undefined) {
    const path = values.tools;
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      fail(`Cannot read ${path}: ${code === "ENOENT" ? "no such file" : "not readable"}`);
    }
    const { tools } = parseJson(
      text,
      (message) => fail(`--tools ${path} is not a tools/list: ${message}`),
      normalizeToolList,
    );
    const tool = tools.find((entry) => entry.name === name);
    context = { ...(tool ? { tool } : {}), tools };
  }
  const result = parseJson(
    await readStream(process.stdin),
    (message) => fail(`stdin is not a tools/call result: ${message}`),
    normalizeToolResult,
  );
  const answer = checkMcpAnswer({ name, result }, context, clients ? { clients } : {});
  out.set(answer);
  for (const finding of answer.clientFindings) out.diagnostic(findingRecord(finding, name));
  for (const record of adviceRecords(answer.advice.map((advice) => ({ advice, about: name }))))
    out.diagnostic(record);
  logSections(out, [
    answerLines(answer, name),
    context.tools && !context.tool ? [`${name} is not in ${values.tools}.`] : [],
  ]);
  if (!context.tools)
    out.next(
      rerunWith("check-result", argv, "--tools <tools.json>"),
      "adds the checks that need the tools list",
    );
  return out.end({
    // A client check tops out at warn, and a warning means the client loses part of the answer.
    status: answer.clientFindings.some((finding) => finding.severity !== "info") ? "failed" : "ok",
    summary: `for the answer of ${name}${context.tools ? "" : ", checked without the tools list"}`,
  });
}
