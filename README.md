# is-mcp-ok

Checks an MCP server's `tools/list` against what each MCP client does with it. Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio each drop, cut or rewrite different things, and the server never hears about it. is-mcp-ok lists what each one does, worst first, with the fix, what the list costs in Claude tokens, and, from a recorded session or sample calls, what each answer costs.

On the web: paste a public server's URL into [ismcpok.dev](https://ismcpok.dev).

## CLI

With Node.js 22.12 or later:

```sh
npx is-mcp-ok https://mcp.example.com/mcp      # read a running server over Streamable HTTP
npx is-mcp-ok tools.json                       # check a saved tools/list or session
npx is-mcp-ok https://mcp.example.com/mcp --login        # sign in with OAuth first
npx is-mcp-ok result.json --tool search                  # check one tools/call result
```

It prints each client's problems with their fix and docs link, what the tools list costs in Claude tokens, and advice. Headers and tokens are never printed, and output names only the server's origin.

| Option                   | What it does                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `--json`                 | Print the report as JSON instead of text                                                  |
| `--format <name>`        | `text`, `agent`, `json` or `jsonl`; picked from who reads it when left out                |
| `--client <id>`          | Check only this client, repeatable                                                        |
| `--header "Name: value"` | Send a header with every request, such as `Authorization: Bearer $TOKEN`                  |
| `--login`                | Sign in with OAuth in your browser when the server answers 401; the token stays in memory |
| `--call <samples.json>`  | Call these read-only tools after `tools/list` and check each answer                       |
| `--max-warnings <n>`     | Also fail when there are more than `n` warnings                                           |

A coding agent such as Claude Code or Codex gets a compact report instead of text: the verdict on the first line, one line per finding with its fix, and at most 8,000 characters. On GitHub Actions, the findings of a checked file also show as annotations.

Exit codes: `0` passes, `1` on an error diagnostic, a client warning on an answer, more warnings than `--max-warnings` or a budget over `--max-tokens` or `--max-increase`, `2` on invalid usage or input, and `3` when the server can't be read. `npx is-mcp-ok --help` lists every option.

To fail a pull request on these, run the CLI as a step in your own workflow, with `npx is-mcp-ok@<version>` or as a dev dependency (`pnpm add -D is-mcp-ok`); there is no GitHub Action to install. [Run in CI](https://ismcpok.dev/docs/reference/mcp#run-in-ci) has workflows for a server the job starts, a deployed one and a stdio one.

To check what a server's answers cost, have your coding agent record a session with the prompt in [docs/mcp-session-prompt.md](https://github.com/words-with-agents/is-mcp-ok/blob/main/docs/mcp-session-prompt.md).

## Library

The same checks run in Node, the browser and a Cloudflare Worker:

```ts
import { checkMcpToolList, fetchMcpToolList } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, d.message);
```

`mcpReport(list)` returns the diagnostics with a client-by-tool matrix. Each Diagnostic Code, option and exit code is explained at [ismcpok.dev/docs/reference/mcp](https://ismcpok.dev/docs/reference/mcp), and `mcpDocsUrl(code)` gives a code's anchor.

## Repository

| Path                         | What it holds                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `src`, `test`                | The `is-mcp-ok` package on npm: the library in `src`, the CLI in `src/cli`                 |
| `docs`                       | ismcpok.dev: the check page at `/`, its API and fixture servers, and the docs in `content` |
| `docs/mcp-session-prompt.md` | The prompt that has a coding agent record a session and check its answers                  |

`SPEC.md` describes how the parts fit, and `AGENTS.md` lists the rules a change must keep.

```sh
pnpm install
pnpm build
pnpm check
pnpm test
```

It started as part of [loadsheet](https://github.com/words-with-agents/loadsheet). MIT licensed.
