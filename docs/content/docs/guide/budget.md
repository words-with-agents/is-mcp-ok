---
title: Set a token budget
description: Measure what an MCP tools/list costs in Claude tokens, save a baseline and fail runs when the list grows.
navigation.order: 5
navigation.title: Token budget
navigation.group: Check
icon: i-lucide-gauge
---

A budget is what `initialize` and `tools/list` cost in Claude tokens before any call: the tools' `total` plus `instructions`.

## Read the budget lines

A text run without `--quiet` or `--tool` prints the budget lines, with a table sorted by `total`, largest first. An empty list prints only the `budget:` line:

```sh
npx is-mcp-ok tools.json --client codex
```

<!-- prettier-ignore -->
```text [Output]
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
✔ 1 info for MCP server DeepWiki 4.0.2 at tools.json: 3 tools, 1 client checked

info  list/description-no-when  ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
```

Each row shows description, input schema, output schema and `total` (the tool entry without its output schema). Server `instructions` sit outside the tools' `total`. Output schemas sit separately in `outputSchemas`, because whether clients send them is unverified.

## Save a baseline

A baseline is the last accepted `tools/list`, saved as JSON. With a URL, `--save <file>` writes `{ initialize, tools }` and never writes calls, headers or the URL:

```sh
pnpm exec is-mcp-ok http://localhost:3000/mcp --save mcp-tools.json
```

Commit `mcp-tools.json` so diffs show schema and description edits. Any file the CLI reads works as a baseline.

## Compare and fail on a limit

`--max-tokens <n>` exits `1` past `<n>` Claude tokens. With `--baseline <file>`, `--max-increase <n|n%>` exits `1` past `<n>` tokens or `<n>` percent growth. Here the server gained `ask_wiki_question` after the save:

```sh
pnpm exec is-mcp-ok http://localhost:3000/mcp --client codex --baseline mcp-tools.json --max-increase 5%
```

<!-- prettier-ignore -->
```text [Output]
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
budget vs mcp-tools.json: 1930 → 2174, +244 Claude tokens (+12.6%)
                           before  after  change
  ask_wiki_question (new)       –    244    +244
  2 tools unchanged
✖ 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 1 client checked, budget +244 Claude tokens (+12.6%), over --max-increase 5%

info  list/description-no-when  ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
```

The run exits `1`. To accept intentional growth, run `--save` again and commit the file.

## Limits

Tokens divide characters by `2.4` (`ratio`); Claude measures `2.4` to `2.9` characters per token on `tools/list`. Both sides of a `--baseline` diff use the running CLI's ratio, so a ratio change never looks like growth. Tool rows round individually while the total rounds after summing characters, so rows can stay unchanged when the total shifts.

With `--baseline`, `--json` adds `budgetDiff`: `ratio`, `before`, `after`, `delta`, `share`, `instructions` (`before`, `after`, `delta`), `tools` and `unchanged`. See [List advice](/docs/reference/mcp#list-advice) for non-failing list rules.

## Next

- [Run in CI](/docs/guide/ci#fail-when-the-tools-list-grows), enforce a budget on pull requests.
- [CLI](/docs/reference/cli#budget), every budget flag.
