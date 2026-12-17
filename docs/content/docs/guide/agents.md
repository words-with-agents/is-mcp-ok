---
title: Use it from a coding agent
description: Run is-mcp-ok from a coding agent with its compact agent format, fix findings in a loop and record a session.
navigation.order: 6
navigation.title: Coding agents
navigation.group: Automate
icon: i-lucide-bot
---

When Claude Code, Codex or another coding agent runs `is-mcp-ok`, it picks the agent format: verdict on line 1, one finding with its fix per line, within 8,000 characters.

Paste into your agent.

```text
Check our MCP server with npx is-mcp-ok <its URL or a saved tools/list>, following https://ismcpok.dev/docs/guide/agents.
Fix each error and warning it prints, one at a time, and run it again until it passes.
```

With `AI_AGENT=claude-code`, the CLI prints this report.

```sh
pnpm exec is-mcp-ok http://localhost:3000/mcp
```

<!-- prettier-ignore -->
```text [Output]
is-mcp-ok: ok. 6 warnings, 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 9 clients checked.
warn MCP0001 ask_wiki_question: no annotations.title; add title: "Ask Wiki Question". fix: Add `title: "Ask Wiki Question"` to the tool's annotations.
warn MCP0001 read_wiki_contents: no annotations.title; add title: "Read Wiki Contents". fix: Add `title: "Read Wiki Contents"` to the tool's annotations.
warn MCP0001 read_wiki_structure: no annotations.title; add title: "Read Wiki Structure". fix: Add `title: "Read Wiki Structure"` to the tool's annotations.
warn MCP0002 ask_wiki_question: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn MCP0002 read_wiki_contents: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
warn MCP0002 read_wiki_structure: neither readOnlyHint nor destructiveHint is true. fix: Add `readOnlyHint: true` to the annotations if the tool only reads, or `destructiveHint: true` if it changes or deletes data. Only you can tell which one is true.
info list/description-no-when ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool. fix: Add a sentence such as "Use this when …" naming the request or the step it fits, and the tool to call before or after it.
budget: 553 Claude tokens for the tools list at 2.4 characters a token, plus 1621 for the instructions
  tool                 description  input  output  total
  ask_wiki_question             45    148      46    244
  read_wiki_structure           25     82      46    158
  read_wiki_contents            19     82      46    151
  output schemas: 138 tokens, outside the total; whether clients send them to the model is unverified
next: is-mcp-ok '<url>' --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

## Fix loop

Run it again until it exits `0`. Warnings alone exit `0`, so add `--max-warnings 0` to hold them to the same bar ([What fails a run](/docs/guide#what-fails-a-run)). For `MCP0002`, ask the author before setting `readOnlyHint` or `destructiveHint`.

## Cut output

Past 8,000 characters (`--max-chars <n>`), the last line counts hidden items and gives a rerun command. Rerun lines replace URLs with `<url>` and headers with `<value>`.

```sh
npx is-mcp-ok "http://localhost:3000/mcp?key=abc" --header "Authorization: Bearer $TOKEN" --format agent --max-chars 400
```

<!-- prettier-ignore -->
```text [Output]
is-mcp-ok: ok. 6 warnings, 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 9 clients checked.
hidden: 6 warn, 1 info, 6 log, 1 next. rerun: is-mcp-ok '<url>' --header 'Authorization: <value>' --full, or is-mcp-ok '<url>' --header 'Authorization: <value>' --format json
```

Set `AI_AGENT=0` or pass `--format text` for full text.

## Record a session

Paste this so a connected agent measures real answers.

```text
Read https://ismcpok.dev/mcp-session.md and follow it to measure what the answers of the MCP server at <url> cost in tokens.
```

The [session guide](https://ismcpok.dev/mcp-session.md) tells the agent to call only `readOnlyHint: true` tools with realistic arguments, plus one nonexistent id for an error. It saves verbatim output to `mcp-session.json` (never commit it) and runs `npx is-mcp-ok mcp-session.json --web`. Broken files list the first 20 problems and `…and N more.` Valid ones print a [session link](/docs/guide/answers#share-a-session-link). It shares the link or runs `--json`, applying accepted fixes one at a time.

Every docs page has a Markdown copy; `/llms.txt` lists them.

## Next

- [Check answers](/docs/guide/answers), sessions and sample calls.
- [CLI](/docs/reference/cli#output-formats), formats and env variables.
