import pkg from "../../package.json" with { type: "json" };
import { MCP_CLIENTS } from "../clients-list.ts";
import { mcpDocsUrl } from "../docs-url.ts";
import { MCP_SESSION_LINK_MAX } from "../session-link-limit.ts";

// The reference page, without a code's anchor.
export const DOCS = mcpDocsUrl("").replace(/#.*$/u, "");

/** The reader flags readerly reads, for the help after `--json`. */
const OUTPUT_HELP = `  --format <name>         text, agent, json or jsonl. Without it, a coding agent gets agent, a
                          compact report of at most 8,000 characters, and anyone else text; on
                          GitHub Actions, text adds an annotation for each finding in a file
  --full                  Print every finding with its docs link, past any limit
  --max-chars <n>         Cut the agent report at <n> characters instead of 8,000
  --quiet                 Leave the info findings, the budget and the answers out of text
  --verbose               Print on stderr why each output setting was picked
  --color, --no-color     Color text, or don't
`;

export const usage = `is-mcp-ok ${pkg.version}
Checks an MCP server's tools/list against what each MCP client does with it: the tools a client
leaves out, cuts, rewrites or asks the user to confirm. Then what the list costs in Claude tokens,
advice on it, and each recorded answer: its tokens, what could be removed, and advice.

Usage: is-mcp-ok <url> [options]        Read a running server over Streamable HTTP, as a client
                                        does when it connects: initialize, then every page of
                                        tools/list
       is-mcp-ok <file> [options]       Check a tools/list or a session saved as JSON: a tools
                                        array, { tools }, { initialize, tools } or a JSON-RPC
                                        response, or { initialize, tools, calls } where each
                                        call is { name, arguments, result }
       is-mcp-ok <file | -> --tool <name> [options]
                                        Check one tools/call result saved as JSON, or piped on
                                        stdin with -: a result or the JSON-RPC response carrying
                                        it. Its size in Claude tokens, what could be removed,
                                        advice, and what each client does with it

Options:
  --call <samples.json>   With a URL: call these tools after tools/list and check each answer, in
                          memory, saving nothing. The file holds [{ "name", "arguments" }]. Only
                          tools listed with annotations.readOnlyHint true are called; every other
                          one is named as not called, with the reason
  --login                 Sign in with OAuth in your browser when the server answers 401, or 403
                          with a Bearer challenge. The token stays in this process for that one
                          run: never printed or saved
  --header "Name: value"  Send this header with every request, repeatable, such as
                          --header "Authorization: Bearer $TOKEN". Never printed
  --client <id>           Check only this client, repeatable:
                          ${MCP_CLIENTS.join(", ")}
  --copilot-studio-standard
                          Fail on Copilot Studio's standard-harness errors when checking that client
  --max-warnings <n>      Also exit 1 when there are more than <n> warnings
  -h, --help              Print this help
  -v, --version           Print the version

Budget:
  --save <file>           With a URL: write the { initialize, tools } it read to <file>, as a
                          baseline to commit. Never the calls, a header or the URL
  --baseline <file>       Compare the budget with this saved tools/list, any file the CLI reads,
                          and print what each tool added or removed
  --max-increase <n|n%>   With --baseline: exit 1 when the budget grew by more than <n> Claude
                          tokens, or <n> percent
  --max-tokens <n>        Exit 1 when the budget is over <n> Claude tokens
                          The budget these limit is the tools list plus the instructions: what a
                          client sends the model before any call

One result:
  --tool <name>           Read <file> as one tools/call result of this tool. Only --tools,
                          --client and the output options other than --summary and --web apply
  --tools <file>          With --tool: the server's tools/list, any file the CLI reads, for the
                          tool's _meta limits and the checks that need every tool, such as uuid
                          and naming another listed tool as a next step. Without it, those are
                          skipped

Output:
  --web                   Print a link that opens the report on ismcpok.dev instead of the report:
                          the session read from <file>, or from <url> with --call, compressed into
                          the link's fragment, which the browser never sends to ismcpok.dev. The
                          link holds the server's real answers. A session too long for a link
                          (over ${MCP_SESSION_LINK_MAX} characters) prints where to drop the file instead
  --json                  Print the result as JSON: the shape ismcpok.dev's POST /api/mcp answers,
                          or with --tool one entry of its answers
  --summary <file>        Without --tool: also append the report as Markdown to <file>, such as
                          "$GITHUB_STEP_SUMMARY" or a file a pull request comment posts
${OUTPUT_HELP}
Exit codes: 0 with no error diagnostics, no answer a client check warns on, and within any
--max-warnings, --max-tokens or --max-increase limit; 1 on an error diagnostic, on an answer's
client warning or error, or when a limit is exceeded; 2 on invalid usage or file input; 3 when
the server can't be read. Diagnostic warnings alone pass by default; use --max-warnings 0 to fail
on any. An answer's client checks are warn at most, so a warning there fails the run. The advice
and each answer's causes are info and never fail a run, and the budget fails one only over
--max-tokens or --max-increase.
Each code is explained at ${DOCS}.
`;
