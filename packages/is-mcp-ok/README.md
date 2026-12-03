# is-mcp-ok

Checks an MCP server's `tools/list` against what each MCP client does with it: names a client renames or drops, schemas it rejects or rewrites, missing annotations, and results it truncates. Runs in Node, the browser and a Cloudflare Worker.

```ts
import { checkMcpToolList, fetchMcpToolList } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, d.message);
```

`mcpReport(list)` returns the diagnostics with a client-by-tool matrix. Each diagnostic code is documented at [ismcpok.dev/docs/reference/mcp](https://ismcpok.dev/docs/reference/mcp), and `mcpDocsUrl(code)` gives its anchor.

The website is [ismcpok.dev](https://ismcpok.dev).

## CLI

```sh
npx is-mcp-ok https://mcp.example.com/mcp      # read a running server over Streamable HTTP
npx is-mcp-ok tools.json                       # check a saved tools/list or session
npx is-mcp-ok check-result --tool search < result.json   # check one tools/call result
npx is-mcp-ok mcp                              # serve both checks as MCP tools over stdio
```

The CLI needs Node.js 26 or later; the library has no such limit.

It prints each client's problems with their fix and docs link, what the tools list costs in Claude tokens, and advice. Headers and tokens are never printed, and output names only the server's origin.

| Option                   | What it does                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `--json`                 | Print the report as JSON instead of text                                                  |
| `--client <id>`          | Check only this client, repeatable                                                        |
| `--header "Name: value"` | Send a header with every request, such as `Authorization: Bearer $TOKEN`                  |
| `--login`                | Sign in with OAuth in your browser when the server answers 401; the token stays in memory |
| `--call <samples.json>`  | Call these read-only tools after `tools/list` and check each answer                       |
| `--max-warnings <n>`     | Also fail when there are more than `n` warnings                                           |

Exit codes: `0` passes, `1` on an error diagnostic, a client warning on an answer or more warnings than `--max-warnings`, `2` on invalid usage or input, and `3` when the server can't be read. `npx is-mcp-ok --help` lists every option.

`is-mcp-ok mcp` serves `is_mcp_ok_check_server` and `is_mcp_ok_check_result` to an MCP client, such as `claude mcp add is-mcp-ok -- npx -y is-mcp-ok mcp`. Each answers with the text the CLI prints, or JSON with `format: "json"`. It takes headers as `"Name: value"` strings and has no `--login` or `--call`. See [As an MCP server](https://ismcpok.dev/docs/reference/mcp#as-an-mcp-server).

To check what a server's answers cost, have your coding agent record a session with the prompt in [docs/mcp-session-prompt.md](https://github.com/words-with-agents/is-mcp-ok/blob/main/docs/mcp-session-prompt.md).

It started as part of [loadsheet](https://github.com/words-with-agents/loadsheet). MIT licensed.
