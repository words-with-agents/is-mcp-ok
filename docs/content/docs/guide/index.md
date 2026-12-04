---
title: Introduction to is-mcp-ok
description: Why an MCP server that passes the specification can still break in a client, and what is-mcp-ok reports about it.
navigation.order: 1
navigation.title: Introduction
icon: i-lucide-book-open
---

A tool that passes the MCP specification can still break in a client. Claude Code leaves out a tool whose schema isn't valid draft 2020-12. VS Code omits one that isn't valid draft-07. Codex removes `minimum` and `maxLength` before the model sees the schema. The server answers `tools/list` normally, so nothing tells you.

is-mcp-ok reads a server's `tools/list` and reports what each client does with it:

```sh
npx is-mcp-ok https://mcp.example.com/mcp
```

It checks Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio. Each rule cites its source, and [Clients](/docs/reference/clients) lists them.

## What a report holds

| Section       | What it says                                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `diagnostics` | The tools each client leaves out, cuts, rewrites or asks the user to confirm, as [Diagnostic Codes](/docs/reference/mcp#diagnostic-codes) with a fix.                |
| `budget`      | What `initialize` and `tools/list` cost in Claude tokens before any call. See [Budget](/docs/guide/budget).                                                          |
| `advice`      | Rules on the list itself, such as a description that never says when to use the tool.                                                                                |
| `answers`     | With a recorded session or sample calls, each answer's size, what the model could do without, and what each client does with it. See [Answers](/docs/guide/answers). |

By default, `tools/list` diagnostics fail the run at `error`, and an answer's client findings fail it at `warn`. Use `--max-warnings 0` to fail on list warnings too. Advice never fails the run.

## Where it runs

- **[ismcpok.dev](/)**: paste a public server's URL.
- **The CLI**: read a running server or a saved list. See [Installation](/docs/guide/installation).
- **The library**: the `is-mcp-ok` package runs the same checks in Node, the browser and a Cloudflare Worker. See [Tests](/docs/guide/testing).
