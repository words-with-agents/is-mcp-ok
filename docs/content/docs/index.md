---
title: is-mcp-ok
description: Check an MCP server's tools/list and answers against nine MCP clients and measure what they cost in Claude tokens.
layout: home
seo.title: is-mcp-ok · What each MCP client does with your tools
---

::is-mcp-ok-hero

# See your MCP server the way each client sees it

A check reads an MCP server's `tools/list` against nine MCP clients (apps that load your tools): Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio.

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

Running it on a server prints its budget, warnings and fixes:

```sh
npx is-mcp-ok http://localhost:3000/mcp
```

<!-- prettier-ignore -->
```text [Output]
budget: 229 Claude tokens for the tools list at 2.4 characters a token, plus 43 for the instructions
  tool           description  input  output  total
  cancel_order            30     39       0    117
  search_orders           33     41       0    113
⚠ 2 warnings, 1 info for MCP server loadsheet-fixture 1 at http://localhost:3000: 2 tools, 9 clients checked

warn  MCP0001  search_orders: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "search_orders" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `search_orders`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
warn  MCP0001  cancel_order: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "cancel_order" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `cancel_order`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
info  list/parameter-no-description  cancel_order: An input parameter has no description.
╰▶ fix: Add a `description` to each parameter: what it means, its format or unit, and what happens when it is left out.

next: is-mcp-ok '<url>' --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
next: is-mcp-ok '<url>' --call <samples.json>   (calls the read-only tools in samples.json and checks their answers)
```

## Three ways in

::card-group

:::card{title="ismcpok.dev" icon="i-lucide-globe" to="/"}
Paste a public URL, or sign in from the tab.
:::

:::card{title="CLI" icon="i-lucide-terminal" to="/docs/reference/cli"}
Check a server or saved list, and fail CI.
:::

:::card{title="Library" icon="i-lucide-braces" to="/docs/reference/api"}
Run checks in Node.js, a browser or a Worker.
:::

::

## Use something else when

- You need direct stdio connections; the CLI reads Streamable HTTP only.
- You need the CLI to call write tools; it calls read-only tools only.

## Next

- [Quick start](/docs/guide/installation), fix one finding in three steps.
- [What a report holds](/docs/guide), report sections and exit rules.
- [CLI](/docs/reference/cli), every option and exit code.
