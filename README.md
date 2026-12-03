# is-mcp-ok

Checks an MCP server's `tools/list` against what each MCP client does with it. Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio each drop, cut or rewrite different things, and the server never hears about it. is-mcp-ok lists what each one does, worst first, with the fix, what the list costs in Claude tokens, and, from a recorded session or sample calls, what each answer costs.

## Use it

On the web: paste a public server's URL into [ismcpok.dev](https://ismcpok.dev).

From a terminal, with Node.js 22.12 or later:

```sh
npx is-mcp-ok https://mcp.example.com/mcp           # read a running server
npx is-mcp-ok tools.json                            # check a saved tools/list or session
npx is-mcp-ok https://mcp.example.com/mcp --login   # sign in with OAuth first
```

It exits `1` on an error diagnostic, so it can fail CI; `--max-warnings 0` fails on warnings too. There is no GitHub Action to install: run it as a step in your own workflow, with `npx` or as a dev dependency. [Run in CI](https://ismcpok.dev/docs/reference/mcp#run-in-ci) has workflows for a server the job starts, a deployed one and a stdio one.

In code, the same checks run in Node, the browser and a Cloudflare Worker:

```ts
import { checkMcpToolList, fetchMcpToolList } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, d.message);
```

Each Diagnostic Code, option and exit code is explained at [ismcpok.dev/docs/reference/mcp](https://ismcpok.dev/docs/reference/mcp).

## Repository

| Path                         | What it holds                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `packages/is-mcp-ok`         | The `is-mcp-ok` package on npm: the library in `src`, the CLI in `src/cli`                      |
| `apps/site`                  | ismcpok.dev: the check page at `/`, its API and fixture servers, and the docs in `content/docs` |
| `docs/mcp-session-prompt.md` | The prompt that has a coding agent record a session and check its answers                       |

`SPEC.md` describes how the parts fit, and `AGENTS.md` lists the rules a change must keep.

```sh
pnpm install
pnpm build
pnpm check
pnpm test
```

It started as part of [loadsheet](https://github.com/words-with-agents/loadsheet). MIT licensed.
