---
title: CLI
description: Reference for every is-mcp-ok CLI usage form, option, output format, exit code, environment variable and limit.
navigation.order: 1
icon: i-lucide-terminal
---

```sh
is-mcp-ok <url> [options]
is-mcp-ok <file> [options]
is-mcp-ok <file | -> --tool <name> [options]
```

Check a Streamable HTTP server, a saved `tools/list` or session file, or one `tools/call` result (file or `-` stdin). `-h` and `--help` override other flags and exit `0`.

## Options

| Option                      | Works with                          | What it does                                                                                                 |
| --------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `--call <file>`             | URL                                 | Call listed `readOnlyHint: true` tools after `tools/list` ([answers](/docs/guide/answers#run-sample-calls)). |
| `--login`                   | URL (no `Authorization` header)     | Sign in on `401`, or `403` with a Bearer challenge ([Login](#login)).                                        |
| `--header "Name: value"`    | URL                                 | Send header on every request. Repeatable. Never printed.                                                     |
| `--client <id>`             | Any                                 | Check only this client. Repeatable.                                                                          |
| `--copilot-studio-standard` | URL or file (with `copilot-studio`) | Fail on Copilot Studio's standard-harness errors.                                                            |
| `--max-warnings <n>`        | URL or file                         | Exit `1` past whole number `<n>` warnings.                                                                   |
| `-h`, `--help`              | Any                                 | Print help and exit `0`.                                                                                     |
| `-v`, `--version`           | Any                                 | Print version (`0.3.3`) and exit `0`.                                                                        |

Client ids: `claude-code`, `claude`, `claude-directory`, `chatgpt`, `codex`, `cursor`, `vscode`, `gemini-cli`, `copilot-studio`.

### Budget

| Option                   | Works with        | What it does                                                               |
| ------------------------ | ----------------- | -------------------------------------------------------------------------- |
| `--save <file>`          | URL               | Write `{ initialize, tools }` to `<file>`; never calls, headers or URL.    |
| `--baseline <file>`      | URL or file       | Compare [budget](/docs/guide/budget) against any saved file the CLI reads. |
| `--max-increase <n\|n%>` | With `--baseline` | Exit `1` past `<n>` tokens or `<n>`% growth (decimals allowed).            |
| `--max-tokens <n>`       | URL or file       | Exit `1` when `total + instructions` passes whole number `<n>`.            |

### One result

| Option           | Works with    | What it does                                                                                                                   |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `--tool <name>`  | File or `-`   | Check one result; only `--tools`, `--client` and output options other than `--summary` and `--web` apply (`--web` is ignored). |
| `--tools <file>` | With `--tool` | Supply `tools/list` for output schema, `_meta` limits, `uuid` and next-step checks.                                            |

### Output

| Option                  | Works with                      | What it does                                                                                          |
| ----------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `--web`                 | Session file, or URL + `--call` | Print `https://ismcpok.dev/session#s=…` link; refuses `--save`, `--baseline`, `--summary`, `--max-*`. |
| `--json`                | Any                             | Print JSON report (`POST /api/mcp` shape), or one `answers` entry with `--tool`.                      |
| `--summary <file>`      | URL or file                     | Append Markdown summary ([Run in CI](/docs/guide/ci#publish-summaries-and-annotations)).              |
| `--format <name>`       | Any                             | Force `text`, `agent`, `json` or `jsonl`.                                                             |
| `--full`                | Any                             | Print every finding with its docs link, past limits.                                                  |
| `--max-chars <n>`       | `agent`                         | Cut `agent` output at `<n>` characters instead of `8,000`.                                            |
| `--quiet`               | `text`                          | Omit `info`, budget and answers.                                                                      |
| `--verbose`             | Any                             | Print on stderr why each output setting was picked.                                                   |
| `--color`, `--no-color` | `text`                          | Force or disable ANSI color.                                                                          |

## Login

With `--login`, the CLI reads without a token first and signs in on `401`, or `403` with a Bearer challenge. It listens on `http://127.0.0.1:33418/callback` (or any free loopback port) as `is-mcp-ok`. Client metadata is `https://ismcpok.dev/oauth/cli-client.json` (`http://127.0.0.1:33418/callback`, `http://127.0.0.1/callback`), falling back to dynamic registration off the fixed port.

The CLI prints `Sign in to <host> in your browser: <url>` on stderr and opens a browser in a terminal unless `BROWSER=none`. Declining, failing or timing out after 5 minutes exits `3`. When sign-in cannot start (`no-oauth`, `no-s256`, `no-registration`, `issuer-mismatch`), it suggests `--header "Authorization: Bearer $TOKEN"`.

## Output formats

Format selection checks `--format` (or `--json`), `IS_MCP_OK_FORMAT`, then the reader. A coding agent gets `agent` unless `AI_AGENT=0`; everyone else gets `text` (with annotations on GitHub Actions). Pass `--verbose` to inspect the choice on stderr.

```sh
is-mcp-ok tools.json --quiet --verbose
```

```text [Output]
format: text (detected pipe (stdout not a TTY))
color: false (stdout is not a TTY)
interactive: false (reader is pipe)
budget: Infinity (no budget for pipe on text)
```

- **`text`**:

```sh
is-mcp-ok tools.json --format text
```

<!-- prettier-ignore -->
```text [Output]
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
⚠ 6 warnings, 1 info for MCP server DeepWiki 4.0.2 at tools.json: 3 tools, 9 clients checked

warn  MCP0001  tools.json  ask_wiki_question: no annotations.title; add title: "Ask Wiki Question"
├▶ why: MCP tool "ask_wiki_question" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Ask Wiki Question", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `ask_wiki_question`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Ask Wiki Question"` to the tool's annotations.
warn  MCP0001  tools.json  read_wiki_contents: no annotations.title; add title: "Read Wiki Contents"
├▶ why: MCP tool "read_wiki_contents" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Read Wiki Contents", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `read_wiki_contents`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Read Wiki Contents"` to the tool's annotations.
warn  MCP0001  tools.json  read_wiki_structure: no annotations.title; add title: "Read Wiki Structure"
├▶ why: MCP tool "read_wiki_structure" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Read Wiki Structure", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `read_wiki_structure`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Read Wiki Structure"` to the tool's annotations.
warn  MCP0002  tools.json  ask_wiki_question: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "ask_wiki_question" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn  MCP0002  tools.json  read_wiki_contents: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "read_wiki_contents" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn  MCP0002  tools.json  read_wiki_structure: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "read_wiki_structure" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
info  list/description-no-when  ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.

next: is-mcp-ok tools.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

- **`agent`**:

```sh
is-mcp-ok tools.json --format agent
```

<!-- prettier-ignore -->
```text [Output]
is-mcp-ok: ok. 6 warnings, 1 info for MCP server DeepWiki 4.0.2 at tools.json: 3 tools, 9 clients checked.
warn MCP0001 tools.json ask_wiki_question: no annotations.title; add title: "Ask Wiki Question". fix: Add `title: "Ask Wiki Question"` to the tool's annotations.
warn MCP0001 tools.json read_wiki_contents: no annotations.title; add title: "Read Wiki Contents". fix: Add `title: "Read Wiki Contents"` to the tool's annotations.
warn MCP0001 tools.json read_wiki_structure: no annotations.title; add title: "Read Wiki Structure". fix: Add `title: "Read Wiki Structure"` to the tool's annotations.
warn MCP0002 tools.json ask_wiki_question: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn MCP0002 tools.json read_wiki_contents: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn MCP0002 tools.json read_wiki_structure: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
info list/description-no-when ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool. fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
next: is-mcp-ok tools.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

- **`jsonl`** (`version`, `diagnostic`, `log`, `result`):

```sh
is-mcp-ok tools.json --format jsonl
```

<!-- prettier-ignore -->
```json [Output]
{"type":"version","schema":"is-mcp-ok.run/v1","tool":"is-mcp-ok@0.3.3"}
{"type":"diagnostic","severity":"info","code":"list/description-no-when","message":"probe_control: The description never says when to use the tool.","fix":"Add a sentence such as \"Use this when …\" naming the request or the step it fits, and the tool to call before or after it."}
{"type":"log","message":"budget: 122 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions"}
{"type":"log","message":"  tool           description  input  output  total"}
{"type":"log","message":"  probe_control           34     40       0    122"}
{"type":"result","status":"ok","message":"1 info for tools.json: 1 tool, 9 clients checked","data":{"source":"json","toolCount":1,"clients":[{"id":"claude-code","label":"Claude Code"},{"id":"claude","label":"Claude"},{"id":"claude-directory","label":"Anthropic's Connectors Directory"},{"id":"chatgpt","label":"ChatGPT"},{"id":"codex","label":"Codex"},{"id":"cursor","label":"Cursor"},{"id":"vscode","label":"VS Code"},{"id":"gemini-cli","label":"Gemini CLI"},{"id":"copilot-studio","label":"Copilot Studio"}],"diagnostics":[],"matrix":{"server":{"claude-code":{"status":"ok","codes":[]},"claude":{"status":"ok","codes":[]},"claude-directory":{"status":"ok","codes":[]},"chatgpt":{"status":"ok","codes":[]},"codex":{"status":"ok","codes":[]},"cursor":{"status":"ok","codes":[]},"vscode":{"status":"ok","codes":[]},"gemini-cli":{"status":"ok","codes":[]},"copilot-studio":{"status":"ok","codes":[]}},"tools":[{"tool":"probe_control","clients":{"claude-code":{"status":"ok","codes":[]},"claude":{"status":"ok","codes":[]},"claude-directory":{"status":"ok","codes":[]},"chatgpt":{"status":"ok","codes":[]},"codex":{"status":"ok","codes":[]},"cursor":{"status":"ok","codes":[]},"vscode":{"status":"ok","codes":[]},"gemini-cli":{"status":"ok","codes":[]},"copilot-studio":{"status":"ok","codes":[]}}}]},"budget":{"ratio":2.4,"instructions":0,"tools":[{"tool":"probe_control","description":34,"inputSchema":40,"outputSchema":0,"total":122}],"total":122,"outputSchemas":0},"advice":[{"rule":"list/description-no-when","severity":"info","tool":"probe_control","pointer":"/description","message":"The description never says when to use the tool.","fix":"Add a sentence such as \"Use this when …\" naming the request or the step it fits, and the tool to call before or after it."}],"answers":[]}}
```

- **`json`** (same as `--json`): full report ([JSON keys](/docs/guide#json-keys)). On failure before a report, stdout prints `schema`, `status`, `error` (plus `missing` or `rerun` when present):

```sh
is-mcp-ok missing.json --json
```

```json [Output]
{
  "schema": "is-mcp-ok.run/v1",
  "status": "failed",
  "error": {
    "fix": "Run is-mcp-ok --help for every option.",
    "message": "Cannot read missing.json: no such file"
  }
}
```

## Exit codes

See [What fails a run](/docs/guide#what-fails-a-run) for failure rules.

| Code | Meaning                                                                                       |
| ---- | --------------------------------------------------------------------------------------------- |
| `0`  | Passed within all active limits.                                                              |
| `1`  | List `error`, answer client `warn`, or limit exceeded.                                        |
| `2`  | Bad flag, invalid value, unreadable file, or invalid input.                                   |
| `3`  | Server unreadable (network, HTTP, JSON-RPC error) or `--login` declined, failed or timed out. |

Two exit `3` errors print no `fix:` line (a closed port or network drop, and a non-auth HTTP status).

```sh
is-mcp-ok http://localhost:3000/mcp
```

<!-- prettier-ignore -->
```text [Output]
✖ Cannot read the MCP server at http://localhost:3000: initialize failed to send the request or read the response.
```

<!-- prettier-ignore -->
```text [Output]
✖ Cannot read the MCP server at http://localhost:3000: initialize answered HTTP 500.
```

## Environment

| Variable                          | Effect                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `IS_MCP_OK_FORMAT`                | Force output format for every reader.                                        |
| `AI_AGENT`                        | Agent name (`claude-code`) picks `agent`; `0` forces `text`.                 |
| `GITHUB_ACTIONS`                  | When `true`, `text` emits stderr annotations for checked files.              |
| `BROWSER`                         | `none` prints the `--login` link without opening a browser.                  |
| `IS_MCP_OK_OAUTH_PORT`            | Overrides `--login` port `33418` (`1`–`65535`).                              |
| `IS_MCP_OK_OAUTH_CLIENT_METADATA` | Replaces CLI OAuth metadata URL; empty disables it for dynamic registration. |
| `NO_COLOR`, `FORCE_COLOR`         | Disable or force color in `text`.                                            |

## Limits

| Limit                    | Value                                              |
| ------------------------ | -------------------------------------------------- |
| `tools/list` pages       | `100` (library default `40`)                       |
| Request timeout          | `10 s` (`30 s` with `--call`)                      |
| Read deadline            | `30 s` (`2 min` with `--call`)                     |
| `agent` output cap       | `8,000` characters (`--max-chars`)                 |
| `--web` link / drop      | `32,768` characters (`32 KiB`) / `16 MiB` inflated |
| `--summary` table / cell | `50` rows / `512` characters                       |
