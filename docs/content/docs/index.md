---
title: is-mcp-ok
description: is-mcp-ok checks an MCP server's tools/list against what Claude, ChatGPT, Cursor and six other clients do with it, and what its tools and answers cost in tokens.
layout: home
seo.title: is-mcp-ok · What each MCP client does with your tools
---

::is-mcp-ok-hero

# See your MCP server the way each client sees it

A server can pass the MCP specification and still lose a tool in Claude Code, a constraint in Codex, or half a description in VS Code. is-mcp-ok tells you which, with the fix.

#agents

```text
Check our MCP server with npx is-mcp-ok <its URL or a saved tools/list>, following https://ismcpok.dev/docs/guide/agents.
Fix each error and warning it prints, one at a time, and run it again until it passes.
```

#humans

```sh
npx is-mcp-ok https://mcp.example.com/mcp
```

::

## One check, three ways in

::card-group

:::card{title="ismcpok.dev" icon="i-lucide-globe" to="/"}
Paste a public server's URL. Sign in from the tab if it needs OAuth.
:::

:::card{title="CLI" icon="i-lucide-terminal" to="/docs/reference/cli"}
Read a running server or a saved list, and fail CI on what it finds.
:::

:::card{title="Library" icon="i-lucide-braces" to="/docs/guide/testing"}
Run the same checks in your end-to-end tests, in Node, the browser or a Worker.
:::

::

## What a report holds

- **Diagnostics**: what each [client](/docs/reference/clients) leaves out, cuts, rewrites or asks the user to confirm, as [Diagnostic Codes](/docs/reference/mcp#diagnostic-codes) with a fix.
- **Budget**: what the tools list costs in Claude tokens before any call. See [Budget](/docs/guide/budget).
- **Answers**: from a recorded session or sample calls, what each answer costs and what in it the model could do without. See [Answers](/docs/guide/answers).
