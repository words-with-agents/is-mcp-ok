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

| Option           | Works with    | What it does                                                                                              |
| ---------------- | ------------- | --------------------------------------------------------------------------------------------------------- |
| `--tool <name>`  | File or `-`   | Check one result; only `--tools`, `--client` and output options other than `--summary` and `--web` apply. |
| `--tools <file>` | With `--tool` | Supply `tools/list` for tool `_meta` limits, `uuid` and recognizing another listed tool as a next step.   |

### Output

| Option                  | Works with                      | What it does                                                                                                                                                                            |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--web`                 | Session file, or URL + `--call` | Print `https://ismcpok.dev/session#s=…` link; refuses `--client`, `--copilot-studio-standard`, `--save`, `--baseline`, `--summary`, `--max-warnings`, `--max-tokens`, `--max-increase`. |
| `--json`                | Any                             | Print JSON report (`POST /api/mcp` shape), or one `answers` entry with `--tool`.                                                                                                        |
| `--summary <file>`      | URL or file                     | Append Markdown summary ([Run in CI](/docs/guide/ci#publish-summaries-and-annotations)).                                                                                                |
| `--format <name>`       | Any                             | Force `text`, `agent`, `json` or `jsonl`.                                                                                                                                               |
| `--full`                | Any                             | Print every finding with its docs link, past limits.                                                                                                                                    |
| `--max-chars <n>`       | `agent`                         | Cut `agent` output at `<n>` characters instead of `8,000`.                                                                                                                              |
| `--quiet`               | `text`                          | Omit `info`, budget and answers.                                                                                                                                                        |
| `--verbose`             | Any                             | Print on stderr why each output setting was picked.                                                                                                                                     |
| `--color`, `--no-color` | `text`                          | Force or disable ANSI color.                                                                                                                                                            |

## Login

With `--login`, the CLI reads without a token first and signs in on `401`, or `403` with a Bearer challenge. It listens on `http://127.0.0.1:33418/callback` (or any free loopback port) as `is-mcp-ok`. On the fixed port, it uses client metadata `https://ismcpok.dev/oauth/cli-client.json` (`http://127.0.0.1:33418/callback`, `http://127.0.0.1/callback`) if supported, else dynamic registration. Off the fixed port, it prefers dynamic registration and tries the metadata URL only when no registration endpoint exists.

The CLI prints `Sign in to <host> in your browser: <url>` on stderr and opens a browser in a terminal unless `BROWSER=none`. Declining, failing or timing out after 5 minutes exits `3`. When sign-in cannot start (`no-oauth`, `no-s256`, `no-registration`, `issuer-mismatch`), it suggests `--header "Authorization: Bearer $TOKEN"`.

## Output formats

Format selection checks `--format` (or `--json`), `IS_MCP_OK_FORMAT`, then the reader. A coding agent gets `agent` unless `AI_AGENT=0`; everyone else gets `text` (with annotations on GitHub Actions). Pass `--verbose` to inspect the choice on stderr.

```sh
npx is-mcp-ok tools.json --quiet --verbose
```

```text [Stderr]
format: text (detected pipe (stdout not a TTY))
color: false (stdout is not a TTY)
interactive: false (reader is pipe)
budget: Infinity (no budget for pipe on text)
```

The three examples below run on a `tools.json` holding one tool, `probe_control`:

- **`text`**:

```sh
npx is-mcp-ok tools.json --format text
```

<!-- prettier-ignore -->
```text [Output]
budget: 122 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions
  tool           description  input  output  total
  probe_control           34     40       0    122
✔ 1 info for tools.json: 1 tool, 9 clients checked

info  list/description-no-when  probe_control: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
```

- **`agent`**:

```sh
npx is-mcp-ok tools.json --format agent
```

<!-- prettier-ignore -->
```text [Output]
is-mcp-ok: ok. 1 info for tools.json: 1 tool, 9 clients checked.
info list/description-no-when probe_control: The description never says when to use the tool. fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
budget: 122 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions
  tool           description  input  output  total
  probe_control           34     40       0    122
```

- **`jsonl`** (`version`, `diagnostic`, `log`, `result`):

```sh
npx is-mcp-ok tools.json --format jsonl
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
npx is-mcp-ok missing.json --json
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

Exit `3` errors print no `fix:` line except `401`/`403` without `--login` and the four sign-in setup errors above. For example, a closed port or an HTTP `500` prints only the error:

```sh
npx is-mcp-ok http://localhost:3000/mcp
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
| Response byte budget     | `8 MiB` across all requests                        |
| Request timeout          | `10 s` (`30 s` with `--call`)                      |
| Read deadline            | `30 s` (`2 min` with `--call`)                     |
| Closing `DELETE`         | `1 s`                                              |
| Browser page `GET`       | `2 s`, then no `browser/no-page` advice            |
| `agent` output cap       | `8,000` characters (`--max-chars`)                 |
| `--web` link / drop      | `32,768` characters (`32 KiB`) / `16 MiB` inflated |
| `--summary` table / cell | `50` rows / `512` characters                       |
