---
title: Quick start
description: Check a one-tool MCP tools/list with is-mcp-ok, read its finding and fix, and re-run until it exits 0.
navigation.order: 2
icon: i-lucide-download
---

Check a one-tool list, read one finding, apply its fix and reach exit `0`.

Paste this into a coding agent to let it run the check for you:

```text
Check our MCP server with npx is-mcp-ok <its URL or a saved tools/list>, following https://ismcpok.dev/docs/guide/agents.
Fix each error and warning it prints, one at a time, and run it again until it passes.
```

## Before you start

- Node.js 22.12 or later. `npx is-mcp-ok` runs without installing.

## Run your first check

::steps

### Save a tools list

Create `tools.json` in an empty folder:

```json [tools.json]
{
  "tools": [
    {
      "name": "get_order",
      "description": "Use this when you need one order's status and total by its id.",
      "annotations": { "title": "Get Order", "readOnlyHint": true },
      "inputSchema": {
        "type": "object",
        "properties": {
          "order id": { "type": "string", "description": "Order id, such as ORD-1042." }
        },
        "required": ["order id"]
      }
    }
  ]
}
```

### Run the check

```sh
npx is-mcp-ok tools.json
```

<!-- prettier-ignore -->
```text [Output]
budget: 125 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions
  tool       description  input  output  total
  get_order           26     54       0    125
✖ 1 error for tools.json: 1 tool, 9 clients checked

error MCP0005  tools.json  get_order: order id left out or failing in Claude Code
├▶ why: Tool `get_order` of MCP server "an MCP server" is left out, or makes requests fail, in Claude Code. Claude Code excludes `get_order`: the top-level property name "order id" is not 1 to 64 ASCII letters, digits, `_`, `.` or `-`.
╰▶ fix: Rename the property to 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_`, `.` and `-`.

next: is-mcp-ok tools.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

The verdict line states whether the run passed and what was checked. Below it sits one finding: a reported problem with its code (`MCP0005`), tool, `why:` explanation and `fix:`. Because `MCP0005` is an `error`, the CLI exits `1`; see [What fails a run](/docs/guide#what-fails-a-run).

### Rename the property and re-run

Replace `"order id"` with `"order_id"` in `properties` and `required`:

```json [tools.json]
{
  "tools": [
    {
      "name": "get_order",
      "description": "Use this when you need one order's status and total by its id.",
      "annotations": { "title": "Get Order", "readOnlyHint": true },
      "inputSchema": {
        "type": "object",
        "properties": {
          "order_id": { "type": "string", "description": "Order id, such as ORD-1042." }
        },
        "required": ["order_id"]
      }
    }
  ]
}
```

Run the same command again:

```sh
npx is-mcp-ok tools.json
```

```text [Output]
budget: 125 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions
  tool       description  input  output  total
  get_order           26     54       0    125
✔ no problems for tools.json: 1 tool, 9 clients checked
```

The command exits `0`.

::

## Install as a dev dependency

Install `is-mcp-ok` so your lockfile pins the version:

::code-group

```sh [pnpm] icon=pm:pnpm
pnpm add -D is-mcp-ok
```

```sh [npm] icon=pm:npm
npm install -D is-mcp-ok
```

::

Run `pnpm exec is-mcp-ok --version` (`npx is-mcp-ok --version` with npm), which prints `0.3.3`, or the same with `--help`, to verify the installed CLI.

## Next

- [Check a server](/docs/guide/servers), run against a live URL, send headers or sign in with OAuth.
- [Run in CI](/docs/guide/ci), fail pull requests on errors, warnings or token growth.
- [CLI](/docs/reference/cli), every option and exit code.
