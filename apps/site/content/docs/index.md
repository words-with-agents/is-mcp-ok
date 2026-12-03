---
title: What is-mcp-ok checks
description: is-mcp-ok reads an MCP server's tools/list and reports what each MCP client does with it. It runs as a web page, a CLI and a library.
---

A tool that passes the MCP specification can still break in a client. Claude Code leaves out a tool whose schema isn't valid draft 2020-12, VS Code omits one that isn't valid draft-07, and Codex drops `minimum` and `maxLength` before the model sees the schema. The server answers `tools/list` normally, so nothing tells you.

is-mcp-ok reads a server's `tools/list` and reports, for Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio, which tools each one leaves out, cuts, rewrites or asks the user to confirm. It also says what the list costs in Claude tokens, and, given the calls a client made, what each answer costs and what in it the model could do without.

## On the web

Paste a public server's URL into [ismcpok.dev](/). A server that needs OAuth can be signed in to from the tab; the token stays in the tab's memory. A pasted `tools/list` or recorded session is checked in the tab and never sent to the site.

## CLI

Node.js 26 or later:

```sh
npx is-mcp-ok https://mcp.example.com/mcp           # read a running server
npx is-mcp-ok https://mcp.example.com/mcp --login   # sign in first
npx is-mcp-ok tools.json                            # check a saved list
```

It exits `1` on an error diagnostic, so it can fail CI. `--max-warnings 0` fails on warnings too. `npx is-mcp-ok --help` lists every option.

## In your agent

`is-mcp-ok mcp` serves the checks as an MCP server over stdio, with one tool that checks a server and one that checks a `tools/call` result. See [As an MCP server](/docs/reference/mcp#as-an-mcp-server).

```sh
claude mcp add is-mcp-ok -- npx -y is-mcp-ok mcp
```

## Library

The CLI and the site run the checks from the `is-mcp-ok` package, which runs in Node, the browser and a Cloudflare Worker:

```ts
import { checkMcpToolList, fetchMcpToolList, mcpDocsUrl } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, mcpDocsUrl(d.code));
```

## Reference

[MCP servers](/docs/reference/mcp) explains each Diagnostic Code and advice rule, the CLI's options and exit codes, sign-in, recorded sessions, sample calls, the source behind each client rule, and the public fixture servers for testing a client.
