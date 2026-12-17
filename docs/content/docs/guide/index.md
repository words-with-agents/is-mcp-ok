---
title: What a report holds
description: Understand why a valid MCP server breaks in clients, what the four report sections hold, and which findings fail a run.
navigation.order: 1
icon: i-lucide-book-open
---

A report holds what `is-mcp-ok` found for an MCP server's `tools/list`, token budget, non-failing advice and recorded answers.

A tool that passes the MCP specification can still break in a client. Claude Code drops a tool whose schema is not valid draft 2020-12. VS Code omits one that is not valid draft-07. Codex removes `minimum` and `maxLength` before the model sees the schema. The server answers `tools/list` normally, so nothing tells you. Each rule cites its source in [Clients](/docs/reference/clients).

## Report sections

One run shows `budget`, `answers`, `diagnostics` and `advice`. Here `--call` also calls the read-only tools that `samples.json` names ([Run sample calls](/docs/guide/answers#run-sample-calls)):

```sh
npx is-mcp-ok http://localhost:3000/mcp --call samples.json
```

<!-- prettier-ignore -->
```text [Output]
budget: 229 Claude tokens for the tools list at 2.4 characters a token, plus 43 for the instructions
  tool           description  input  output  total
  cancel_order            30     39       0    117
  search_orders           33     41       0    113
answers: 1 call, 285 Claude tokens, 219 removable (77%)
  search_orders (call 1): 285 tokens, 219 removable (77%)
    causes: uuid 88 (31%) in id; indent 61 (21%); constant-column 35 (12%) in organization, status; null 35 (12%) in coupon, note
not called: 2 sample calls
  cancel_order: not marked read-only (annotations.readOnlyHint is not true)
  not_a_tool: not in tools/list
⚠ 2 warnings, 1 info for MCP server loadsheet-fixture 1 at http://localhost:3000: 2 tools, 9 clients checked

warn  MCP0001  search_orders: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "search_orders" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `search_orders`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
warn  MCP0001  cancel_order: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "cancel_order" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `cancel_order`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
info  list/parameter-no-description  cancel_order: An input parameter has no description.
╰▶ fix: Add a `description` to each parameter: what it means, its format or unit, and what happens when it is left out.

next: is-mcp-ok '<url>' --call samples.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

- **`diagnostics`**: Each Diagnostic Code (`MCP0001`–`MCP0003`, `MCP0005`–`MCP0010`) groups a `tools/list` problem across clients, backed by its client findings (each one client's rule hit with a rule id, fix and source; `MCP0003` and `MCP0010` can have none).
- **`budget`**: What `initialize` and `tools/list` cost in Claude tokens before any call ([Set a token budget](/docs/guide/budget)).
- **`advice`**: is-mcp-ok's own `list/*` rules at `info`, such as descriptions omitting when to use a tool.
- **`answers`**: Each call's size (2.2 characters per token), causes (JSON waste such as `null` or `indent`), `removable` (what all causes save together), advice and client findings ([Check answers](/docs/guide/answers)).

## What fails a run

Severity (`error`, `warn` or `info`) states how serious and certain a problem is. Only `MCP0005` can be an `error`. An inferred exclusion is `warn`, and no answer client finding is an `error`.

| Section                   | Default          | Fails the run when                                         |
| ------------------------- | ---------------- | ---------------------------------------------------------- |
| `diagnostics`             | Fails at `error` | Any `error`, or more warnings than `--max-warnings`        |
| `answers` client findings | Fails at `warn`  | Any `warn`, regardless of `--max-warnings`                 |
| `budget`                  | Passes           | Cost over `--max-tokens`, or growth over `--max-increase`  |
| `advice`, causes, `info`  | Passes           | Never (a sample call that was not made never fails either) |

## What a report never holds

The `budget`, `advice` and `answers` sections keep counts, rule ids, JSON pointers and identifier-like key names. Keys must be at most 64 characters and not a UUID or number; otherwise only `count` stays. A report never holds answer values, call arguments or error text.

## JSON keys

A report from `mcpReport` holds `server` (when `initialize` sets `serverInfo.name`, `serverInfo.version` or `protocolVersion`), `toolCount`, `clients`, `diagnostics`, `matrix`, `budget`, `advice` and `answers`. It also adds `copilotStudioHarness` (when Copilot Studio is scoped to its standard harness) or `copilotStudioStandardBreaks` (when an unscoped run hits a standard-harness error). The CLI's `--json` output adds `source`, `endpoint` (origin only, for URLs), `refused` (with `--call`) and `budgetDiff` (with `--baseline`).

## Related

- [Quick start](/docs/guide/installation)
- [Diagnostic Codes and rules](/docs/reference/mcp)
- [Clients](/docs/reference/clients)
