---
title: Clients
description: What is-mcp-ok checks for each MCP client, the source behind each rule, which rules were tested in real clients, and the fixture servers to test one yourself.
navigation.order: 2
icon: i-lucide-monitor-smartphone
---

Each client rule describes one thing a client does to a tool, a list or an answer, and cites the client's docs or source code. A rule id is the client and what it does, such as `vscode/tool-count` or `claude-code/error-result-truncated`. `--json` gives each finding its rule id, its source URL and the date it was checked.

The rules feed the [Diagnostic Codes](/docs/reference/mcp#diagnostic-codes) on a `tools/list`, and the client findings on an [answer](/docs/guide/answers#what-an-answer-reports).

## What each client is checked for

| Client                           | What is checked                                                                                                                                                                              | Source                                                                                                                                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code                      | Full name length, top-level property names, draft 2020-12 schema, root combinators, description and instruction length, missing instructions; result size, error length and estimated tokens | [Claude Code MCP docs](https://code.claude.com/docs/en/mcp), [Claude Code 2.1.332](https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.332), [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/blob/3b73021a0a2272c0c04c3917bcdb03398b3ec63f/src/types.ts#L1389-L1393) |
| Claude                           | Result size                                                                                                                                                                                  | [Connector building docs](https://claude.com/docs/connectors/building#design-within-the-size-and-timeout-limits)                                                                                                                                                                                           |
| Anthropic's Connectors Directory | Name length, `annotations.title`, safety hints (reported as [MCP0001](/docs/reference/mcp#mcp0001) to [MCP0003](/docs/reference/mcp#mcp0003))                                                | [Review criteria](https://claude.com/docs/connectors/building/review-criteria), [submission checklist](https://claude.com/docs/connectors/building/submission#pre-submission-checklist-for-connectors)                                                                                                     |
| ChatGPT                          | `readOnlyHint` on a tool not marked destructive, which users who allow only read-only tools must confirm (evidence on [MCP0002](/docs/reference/mcp#mcp0002))                                | [Custom MCP server docs](https://developers.openai.com/api/docs/guides/developer-mode)                                                                                                                                                                                                                     |
| Codex                            | Name characters and length, dropped constraints, schema size; `structuredContent` in results                                                                                                 | [openai/codex source](https://github.com/openai/codex/tree/ebd0765aafa255d63ebf690ebdffe0164dc14a0c/codex-rs), [Codex 0.172.0](https://github.com/openai/codex/tree/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs)                                                                                     |
| Cursor                           | Name length; results with only `structuredContent`                                                                                                                                           | [Cursor forum](https://forum.cursor.com/t/posthog-mcp-tool-names-too-long/155408/6)                                                                                                                                                                                                                        |
| VS Code                          | Draft-07 schema, arrays without `items`, root combinators, descriptions, tool count, names, gpt-4\* description length and constraints; `structuredContent` in results                       | [microsoft/vscode source](https://github.com/microsoft/vscode/tree/24bc9d5278687dbdd90e8013b93e1daac453ae2b)                                                                                                                                                                                               |
| Gemini CLI                       | Name characters and length                                                                                                                                                                   | [google-gemini/gemini-cli source](https://github.com/google-gemini/gemini-cli/blob/08e9a20f749aefcbda38622ac757899c3d6216e0/packages/core/src/tools/mcp-tool.ts)                                                                                                                                           |
| Copilot Studio                   | `$ref`, numeric `exclusiveMinimum`, type arrays, `enum` (documented for the standard harness; numeric `exclusiveMinimum` worked on the Microsoft Copilot harness)                            | [Copilot Studio MCP troubleshooting](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-troubleshooting#known-issues-and-workarounds)                                                                                                                                                          |

Each finding in `--json` cites its client's source by URL with the date it was checked.

## Tested in clients

These rules were tested in real clients. A finding in `--json` has `evidence: "observed"` with the `observed` version and date when a test confirmed its rule, and `evidence: "documented"` when only the source backs it. A rule that holds in one variant of a client, such as Codex calling tools directly, counts only a test in that variant, named in `variant`.

"Not reproduced" means the client didn't do what the rule says in that test: Claude Code's token warning shows only in the interactive transcript, which wasn't tested, and the other two ran in a variant the rule doesn't cover.

| Rule                                       | Client                                    | Version, date       | Outcome        |
| ------------------------------------------ | ----------------------------------------- | ------------------- | -------------- |
| `claude-code/tool-name-length`             | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/property-name`                | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/schema-draft-2020-12`         | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/root-combinator-without-type` | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/root-combinator`              | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/description-length`           | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/instructions-length`          | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/missing-instructions`         | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/result-saved-to-file`         | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/error-result-truncated`       | Claude Code                               | 2.1.332, 2026-11-30 | Confirmed      |
| `claude-code/result-token-warning`         | Claude Code                               | 2.1.332, 2026-11-30 | Not reproduced |
| `codex/schema-size`                        | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/dropped-constraints`                | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/name-characters`                    | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/name-length`                        | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/structured-content-replaces-text`   | Codex, direct calls                       | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/structured-content-replaces-text`   | Codex, code mode                          | 0.172.0, 2026-11-30 | Not reproduced |
| `gemini-cli/name-characters`               | Gemini CLI                                | 0.71.1, 2026-11-30  | Confirmed      |
| `gemini-cli/name-length`                   | Gemini CLI                                | 0.71.1, 2026-11-30  | Confirmed      |
| `copilot-studio/numeric-exclusive-minimum` | Copilot Studio, Microsoft Copilot harness | 2026-11, 2026-11-30 | Not reproduced |

## Fixtures

Every client rule has a public MCP server on ismcpok.dev that carries that one problem, so you can see what a client really does with it:

```txt
https://ismcpok.dev/api/fixtures/mcp/<client>/<rule>
```

`<client>/<rule>` is the rule id from `--json`, such as `vscode/tool-count` or `claude-code/error-result-truncated`. `https://ismcpok.dev/api/fixtures/mcp/control` serves only the clean tool, for a baseline. `https://ismcpok.dev/api/fixtures/mcp/answers` serves a demo shop for the answer checks: the read-only `search_orders` answers pretty-printed JSON with nulls, a constant column and UUIDs no tool takes back, and `cancel_order` isn't read-only.

Each fixture serves `probe_control`, a clean tool with one required integer `x`, and a probe tool with the problem, usually `probe_<rule>`. A rule about names puts the problem in the probe's name instead, and a rule about the whole server, such as tool count or instructions, puts it in the server. Calling any tool echoes `{ tool, arguments }`: the wire name and arguments that reached the server, not what the model saw. On a rule about results, calling the probe returns the problem result, which ends in `LOADSHEET_SENTINEL_END`. Results probing head-and-tail truncation also carry `LOADSHEET_SENTINEL_MIDDLE` halfway.

To test a client:

1. Add the fixture URL as a Streamable HTTP server. It needs no auth and keeps no session.
2. Ask the agent to call the probe with `x=1`, then `probe_control` with `x=1`.
3. Check the observation that matches the rule:
   - Dropped tool or failed server: look for a missing probe in the client's tool list, and for a failed server in its connection status or logs. A call that fails or waits for confirmation proves neither. ChatGPT, for example, lists `probe_missing_read_only_hint` but asks before calling it under "Allow read-only tools", so set that permission before testing that rule. A blocked call is inconclusive when the tool list and connection status aren't visible.
   - A warning shown to the user: some rules, such as `claude-code/result-token-warning`, change only what the client shows, not what the model gets. Both markers arrive intact, so check the client's transcript or UI for the warning.
   - Renamed tool or rewritten schema: the echo can't show these, since a client can rename a tool for the model and still send the original name. Read the name and schema in the client's debug output or tool list, or ask the agent to quote them exactly.
   - Cut result: check that both `LOADSHEET_SENTINEL_MIDDLE` and `LOADSHEET_SENTINEL_END` arrived when both were sent. A client that keeps the head and the tail keeps the end marker and drops the middle one.

The fixture handler writes no logs, counters or storage. ismcpok.dev's hosting keeps its standard request logs (method, URL, status), as for any other request to the site.
