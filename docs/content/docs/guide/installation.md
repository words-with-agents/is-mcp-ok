---
title: Installation
description: Run is-mcp-ok with npx or install it as a dev dependency, and check your first server.
navigation.order: 2
icon: i-lucide-download
---

```sh
pnpm add -D is-mcp-ok
```

Requires Node.js 22.12 or later. To try it without installing, use `npx is-mcp-ok`.

## First check

::steps

### Point it at a server

```sh
npx is-mcp-ok http://localhost:3000/mcp
```

It reads `initialize` and every page of `tools/list` over Streamable HTTP, as a client does when it connects.

### Or at a saved list

```sh
npx is-mcp-ok tools.json
```

A stdio server needs this route. See [Servers](/docs/guide/servers#a-saved-list).

### Read the result

Each finding names its code, its tool and its fix. `--full` adds each code's link. It exits `1` on an `error`; [CLI](/docs/reference/cli#exit-codes) lists every exit code.
::
