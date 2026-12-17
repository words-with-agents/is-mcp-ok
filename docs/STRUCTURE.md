# Structure of the docs

Each page under `docs/content/docs/` has one job and a budget. Keep a page to both when you edit it, and add a row here before you add a page.

## The reader

A developer who builds or runs a remote MCP server, and the coding agent that fixes it for them. In the first hour they want one command on their own server or on a saved `tools/list`, the findings it prints, and to know which of them matter and how to fix one. In the first week they want the check in CI with a token budget, the answers of their read-only tools checked, the same checks in a test, and a page to land on when a finding, a rule id or a flag needs looking up.

## Pages

Budget is the page's prose words, outside code blocks and tables. A quick start or a guide shows its first code within 150 words. A fact is stated on one page, and the other pages link to it. Output on a page is output of a real run.

Site total: at most 6,500 words of prose and tables. Code blocks and output are outside it. A new row or sentence takes the place of one that leaves.

The site's `/` is the check page, an app outside this structure. The docs are served at `/docs`, and `index.md` is their entry page. The sidebar has two sections, the folders `guide/` and `reference/`, in that order. The docs layer shows the first page of a section as the section's own row: "Guide" opens `guide/index.md` and "Reference" opens `reference/index.md`. The two start pages of `guide/` carry no group label; the others carry `navigation.group`, in this order: Check, Automate. A page keeps its path: the repository allows no redirect, so a moved page is a dead link.

| Page | Kind | Group | Title | Budget | Holds |
| --- | --- | --- | --- | --- | --- |
| `index.md` | entry | | is-mcp-ok | 140 | What it checks and for whom, the prompt for a coding agent, `npx is-mcp-ok <url>` with one complete short run, three ways in as cards (the site, the CLI, the library), two "use something else" bullets, and three next links. |
| `guide/index.md` | concept | | What a report holds | 300 | Why a server that passes the specification can still break in a client, then the four parts of a report on one captured run: Diagnostic Codes, budget, advice and answers. Severity and the one table of what fails a run. What a report never holds. The top-level keys of `--json`. |
| `guide/installation.md` | quick start | | Quick start | 320 | Node.js 22.12, the prompt for a coding agent, then three steps on a file the page shows: save a one-tool `tools.json`, run `npx is-mcp-ok tools.json` and read the one finding with its `why:` and `fix:` lines, apply the fix and run it again to exit 0. The install tabs for a dev dependency with a pinned version. Ends with links to checking a running server and to CI. |
| `guide/servers.md` | guide | Check | Check a server | 310 | The four inputs: a URL, a saved list and the shapes it accepts, a stdio server through a saved list, a token with `--header`. Then `--client` and Copilot Studio's standard harness. `--login` in five sentences with a link to its CLI entry. |
| `guide/answers.md` | guide | Check | Check answers | 330 | Three ways to check answers: a recorded session, sample calls with `--call` and what is not called, one saved result with `--tool`. What fails a run. A broken session file. The link that `--web` prints. |
| `guide/budget.md` | guide | Check | Set a token budget | 270 | Read the budget lines, save a baseline, compare with it, fail on a limit, accept growth. A "Limits" section with the 2.4 ratio, the rounding of rows and total, and `budgetDiff` in JSON. |
| `guide/agents.md` | guide | Automate | Use it from a coding agent | 220 | The prompt, the compact report an agent gets, the loop until exit 0, a cut report and its rerun line, how to get the full text, the session prompt and what the session guide makes the agent do, and `/llms.txt`. |
| `guide/ci.md` | guide | Automate | Run in CI | 300 | One workflow per kind of server: started by the job, deployed with a secret, compared with a committed baseline or with production. The summary page, annotations, and the pull request comment in a collapsible. |
| `guide/testing.md` | guide | Automate | Check tools in your tests | 170 | One vitest test that checks the list and every result, the failure it prints, why to fail on `warn`, and a link to each function it uses. |
| `reference/index.md` | reference | | Reference | 30 | A table from what the reader holds (a code, a rule id, a flag, an exit code, a function name, a question about ismcpok.dev) to the page that has it. |
| `reference/cli.md` | reference | | CLI | 250 | The three usage forms, every option in four tables with a "Works with" column, the `--login` entry with its port, timeout and client metadata, the four formats with one output each and how one is picked (`--verbose` shows why), the failure document, exit codes with the two exit 3 messages that print no `fix:` line, environment variables, and limits. |
| `reference/api.md` | reference | | Library API | 220 | The package entries as a table and where the library runs (Node.js, a Cloudflare Worker, the browser). One table of the exported functions (takes, returns, throws), then a section with a call and its captured return for the ones a test or a Worker uses: `checkMcpToolList`, `checkMcpClientLimits`, `checkMcpToolResult`, `mcpReport`, `fetchMcpToolList` with its options and `McpFetchError`, `fetchMcpSession`, `formatMcpFindings`. Budget functions and constants in the table. |
| `reference/clients.md` | reference | | Clients | 220 | Per client: what is checked, the limit as a number, the source. `evidence` in JSON. The "Tested in clients" table. The fixture servers: the URL pattern, what each serves, three steps to test a rule in a client and where to look. |
| `reference/mcp.md` | reference | | Diagnostic Codes and rules | 530 | One finding with its docs link at the top. Every Diagnostic Code as a heading with the same five fields (severity, reported when, why it matters in one sentence, clients, fix), then the list advice, the answer causes and the answer advice as tables. Every code heading and every cause `{#id}` stays: the CLI, the library and the check page link to them. |
| `reference/website.md` | reference | | ismcpok.dev | 140 | When to use the site and not the CLI, and a table of what runs in the tab and what ismcpok.dev receives for each step: a public URL, a sign-in from the tab, a hosted sign-in, sample calls, a session link, `POST /api/mcp/session`. The requirements of a hosted sign-in. No output. |

## What the docs leave out

| Kind of fact | Why |
| --- | --- |
| A second copy of a fact | Each fact has one page and the others link to it. |
| Messages that state their own fix | The reader has the message. `reference/cli.md` names the two that do not. |
| Usage errors | The message names the option and the rule. The "Works with" column of `reference/cli.md` states what they enforce. |
| How the check page looks and where its buttons are | The page shows it, and no run can back it. What leaves the tab is on `reference/website.md`. |
| The Vue console and the Vite DevTools panel | They are in the README, with one row each in the entries table of `reference/api.md`. |
| Exports that only the site calls | Their types and TSDoc carry them. |
| Internals of the `--login` callback server | No user sets or reads them. The port and the timeout stay. |
| Rate limits and counters of the site's API | The site answers with them when hit. |
| Comparisons with other tokenizers | The budget page states Claude's ratio and its measured range once. |
| Repository layout, origin and licence | They belong to the README. |
