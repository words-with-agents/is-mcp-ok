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

Every text run prints the budget table, sorted by `total`, largest first:

```sh
is-mcp-ok tools.json --client codex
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

`--max-tokens <n>` exits `1` past `<n>` Claude tokens. With `--baseline <file>`, `--max-increase <n|n%>` exits `1` past `<n>` tokens or `<n>` percent growth:

```sh
pnpm exec is-mcp-ok http://localhost:3000/mcp --baseline mcp-tools.json --max-increase 5%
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
✖ 6 warnings, 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 9 clients checked, budget +244 Claude tokens (+12.6%), over --max-increase 5%

warn  MCP0001  ask_wiki_question: no annotations.title; add title: "Ask Wiki Question"
├▶ why: MCP tool "ask_wiki_question" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Ask Wiki Question", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `ask_wiki_question`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Ask Wiki Question"` to the tool's annotations.
warn  MCP0001  read_wiki_contents: no annotations.title; add title: "Read Wiki Contents"
├▶ why: MCP tool "read_wiki_contents" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Read Wiki Contents", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `read_wiki_contents`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Read Wiki Contents"` to the tool's annotations.
warn  MCP0001  read_wiki_structure: no annotations.title; add title: "Read Wiki Structure"
├▶ why: MCP tool "read_wiki_structure" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Read Wiki Structure", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `read_wiki_structure`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Read Wiki Structure"` to the tool's annotations.
warn  MCP0002  ask_wiki_question: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "ask_wiki_question" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn  MCP0002  read_wiki_contents: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "read_wiki_contents" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn  MCP0002  read_wiki_structure: neither readOnlyHint nor destructiveHint is true
├▶ why: MCP tool "read_wiki_structure" of MCP server "DeepWiki" sets neither `readOnlyHint` nor `destructiveHint` to true in its tools/list entry. Anthropic's Connectors Directory requires `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data. ChatGPT doesn't treat it as read-only because it has no `readOnlyHint`, so users who set the plugin's permissions to "Allow read-only tools" must confirm every call.
╰▶ fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
info  list/description-no-when  ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool.
╰▶ fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.

next: is-mcp-ok '<url>' --baseline mcp-tools.json --max-increase 5% --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

To accept intentional growth, run `--save` again and commit the file.

## Limits

Tokens divide characters by `2.4` (`ratio`); Claude measures `2.4` to `2.9` characters per token on `tools/list`. Both sides of a `--baseline` diff use the running CLI's ratio, so a ratio change never looks like growth. Tool rows round individually while the total rounds after summing characters, so rows can stay unchanged when the total shifts.

With `--baseline`, `--json` adds `budgetDiff`: `ratio`, `before`, `after`, `delta`, `share`, `instructions` (`before`, `after`, `delta`), `tools` and `unchanged`. See [List advice](/docs/reference/mcp#list-advice) for non-failing list rules.

## Next

- [Run in CI](/docs/guide/ci#fail-when-the-tools-list-grows), enforce a budget on pull requests.
- [CLI](/docs/reference/cli#budget), every budget flag.
