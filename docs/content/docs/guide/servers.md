---
title: Check a server
description: Check a running Streamable HTTP MCP server or a saved tools/list, send headers, sign in with OAuth and select clients.
navigation.order: 3
navigation.group: Check
icon: i-lucide-server
---

Check a live Streamable HTTP server or a saved list, send credentials and pick clients ([Quick start](/docs/guide/installation)).

## Check a running URL

Pass the server's final Streamable HTTP URL.

```sh
npx is-mcp-ok http://localhost:3000/mcp
```

The CLI sends `initialize` and reads every page of `tools/list`. It refuses redirects instead of following them. Output prints only the endpoint's origin, so a path or query token never leaks.

## Check a saved list

A saved list is a JSON file holding a server's tools. It works anywhere a URL does.

```sh
npx is-mcp-ok tools.json
```

The file can be a tools array, `{ tools }`, `{ initialize, tools }` or a JSON-RPC `tools/list` response. A file with `calls` is a recorded [session](/docs/guide/answers). Without `initialize`, checks for missing server instructions are skipped.

The CLI reads Streamable HTTP only. For a stdio server, export its list as `{ tools }` with the MCP Inspector CLI.

```sh
npx -y @modelcontextprotocol/inspector --cli node dist/index.js --method tools/list > tools.json
npx is-mcp-ok tools.json
```

## Send headers

An unauthenticated server answers `401` and exits `3`.

```sh
is-mcp-ok http://localhost:3000/mcp
```

<!-- prettier-ignore -->
```text [Output]
✖ Cannot read the MCP server at http://localhost:3000: initialize answered HTTP 401. The endpoint needs authorization; pass a token in `headers`.
╰▶ fix: The server wants a token: sign in with --login, or pass one with --header "Authorization: Bearer $TOKEN".
```

Pass `--header "Name: value"` on every request. The flag is repeatable, and `is-mcp-ok` never prints the value.

```sh
is-mcp-ok http://localhost:3000/mcp --header "Authorization: Bearer $TOKEN" --quiet
```

## Sign in with OAuth

```sh
npx is-mcp-ok@latest http://localhost:3000/mcp --login
```

With `--login`, `is-mcp-ok` reads without a token first. It starts OAuth only on `401`, or `403` with a Bearer `WWW-Authenticate` challenge. Sign-in requires HTTPS (except loopback URLs) and a matching `iss` parameter; otherwise pass `--header`. The token stays in memory for that run (including `--call`) and is never printed or saved. See [Login](/docs/reference/cli#login) for port, timeout, `BROWSER=none`, restrictions and metadata URLs, or [ismcpok.dev](/docs/reference/website) for browser sign-in.

## Select clients

All nine clients are checked by default. Repeat `--client <id>` to narrow them ([client ids](/docs/reference/cli#options)).

```sh
npx is-mcp-ok http://localhost:3000/mcp --client claude-code --client vscode
```

<!-- prettier-ignore -->
```text [Output]
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
✔ 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 2 clients checked

info  list/description-no-when  ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
```

Copilot Studio's `$ref` and integer `exclusiveMinimum` rules warn by default, because the Microsoft Copilot harness accepted integer `exclusiveMinimum`. Add `--copilot-studio-standard` to fail on standard-harness errors.

```sh
npx is-mcp-ok http://localhost:3000/mcp --client copilot-studio --copilot-studio-standard
```

<!-- prettier-ignore -->
```text [Output]
Copilot Studio target: standard harness.
budget: 241 Claude tokens for the tools list at 2.4 characters a token, plus 59 for the instructions
  tool                             description  input  output  total
  probe_control                             34     40       0    122
  probe_numeric_exclusive_minimum            7     49       0    119
✖ 1 error, 2 infos for MCP server loadsheet-fixture 1 at http://localhost:3000: 2 tools, 1 client checked

error MCP0005  probe_numeric_exclusive_minimum: x.exclusiveMinimum left out or failing in Copilot Studio
├▶ why: Tool `probe_numeric_exclusive_minimum` of MCP server "loadsheet-fixture" is left out, or makes requests fail, in Copilot Studio's standard harness. On Copilot Studio's standard harness, the whole tool list can fail with `System.FormatException` because `exclusiveMinimum` in `probe_numeric_exclusive_minimum` is an integer: `/inputSchema/properties/x/exclusiveMinimum`. This did not reproduce on the Microsoft Copilot harness (tested 2026-11-30).
╰▶ fix: Use `minimum` with the next allowed value, or state the bound in the description.
info  list/description-no-when  probe_control, probe_numeric_exclusive_minimum: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
info  list/description-short  probe_numeric_exclusive_minimum: The description is under 40 characters, too short to say what the tool does and when to use it.
╰▶ fix: Write a few sentences: what the tool does, when to use it and when not to, what it returns, and what its limits are.

next: is-mcp-ok '<url>' --client copilot-studio --copilot-studio-standard --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
next: is-mcp-ok '<url>' --client copilot-studio --copilot-studio-standard --call <samples.json>   (calls the read-only tools in samples.json and checks their answers)
```

## Next

- [Check answers](/docs/guide/answers), responses from a session, `--call` or `--tool`.
- [Set a token budget](/docs/guide/budget), baselines and growth limits.
- [CLI](/docs/reference/cli), all flags and formats.
