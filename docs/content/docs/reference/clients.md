---
title: Clients
description: What is-mcp-ok checks for nine MCP clients, each numeric limit and source, real-client test results and fixture servers.
navigation.order: 3
icon: i-lucide-monitor-smartphone
---

A rule checks one client behavior, identified by a rule id (`<client>/<name>`, such as `vscode/tool-count`). In `--json`, each finding cites its rule id, source URL and date checked (such as `2026-11-25`). Rules back [Diagnostic Codes](/docs/reference/mcp#diagnostic-codes) and [answer](/docs/guide/answers) findings.

## What each client is checked for

| Client                           | Checked and limits                                                                                                                                                                                                                                                                                                                                                     | Source                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code                      | Full name `mcp__<server>__<tool>` (`128` chars), top-level property names (`^[A-Za-z0-9_.-]{1,64}$`), draft 2020-12, root combinators, description and instructions (`4,096`, deferred `16,384`), missing instructions; result size (`50,000`, or `_meta["anthropic/maxResultSizeChars"]` up to `500,000`), error cut (`11,024` to `5,000`+`5,000`), tokens (`10,000`) | [Docs](https://code.claude.com/docs/en/mcp), [2.1.332](https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.332), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk/blob/3b73021a0a2272c0c04c3917bcdb03398b3ec63f/src/types.ts#L1389-L1393)                                      |
| Claude                           | Result size (`150,000` chars)                                                                                                                                                                                                                                                                                                                                          | [Connector docs](https://claude.com/docs/connectors/building#design-within-the-size-and-timeout-limits)                                                                                                                                                                                                  |
| Anthropic's Connectors Directory | Name (`64` chars), `annotations.title`, safety hints ([MCP0001](/docs/reference/mcp#mcp0001)–[MCP0003](/docs/reference/mcp#mcp0003))                                                                                                                                                                                                                                   | [Review criteria](https://claude.com/docs/connectors/building/review-criteria), [Checklist](https://claude.com/docs/connectors/building/submission#pre-submission-checklist-for-connectors)                                                                                                              |
| ChatGPT                          | `readOnlyHint` unless destructive ([MCP0002](/docs/reference/mcp#mcp0002))                                                                                                                                                                                                                                                                                             | [Developer mode](https://developers.openai.com/api/docs/guides/developer-mode)                                                                                                                                                                                                                           |
| Codex                            | Name chars and length (`128`), dropped constraints, untyped schemas, schema size (`5,000` bytes); `structuredContent`                                                                                                                                                                                                                                                  | [codex-rs](https://github.com/openai/codex/tree/ebd0765aafa255d63ebf690ebdffe0164dc14a0c/codex-rs), [0.172.0](https://github.com/openai/codex/tree/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs), [0.180.0](https://github.com/openai/codex/tree/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs) |
| Cursor                           | Name (`60` chars); `structuredContent`-only results                                                                                                                                                                                                                                                                                                                    | [Cursor forum](https://forum.cursor.com/t/posthog-mcp-tool-names-too-long/155408/6)                                                                                                                                                                                                                      |
| VS Code                          | Draft-07, arrays without `items`, root combinators, descriptions, tool count (`128`), name chars and `mcp_` id (`64`), gpt-4\* description (`1,024`) and constraints; `structuredContent`                                                                                                                                                                              | [vscode source](https://github.com/microsoft/vscode/tree/24bc9d5278687dbdd90e8013b93e1daac453ae2b)                                                                                                                                                                                                       |
| Gemini CLI                       | Name chars and length (`63`)                                                                                                                                                                                                                                                                                                                                           | [mcp-tool.ts](https://github.com/google-gemini/gemini-cli/blob/08e9a20f749aefcbda38622ac757899c3d6216e0/packages/core/src/tools/mcp-tool.ts)                                                                                                                                                             |
| Copilot Studio                   | `$ref`, integer `exclusiveMinimum`, type arrays, `enum` (standard harness)                                                                                                                                                                                                                                                                                             | [Troubleshooting](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-troubleshooting#known-issues-and-workarounds)                                                                                                                                                                           |

## Tested in clients

An observation records testing a rule in a real client. In `--json`, `evidence` is `"observed"` (with `observed` version and date) when confirmed, else `"documented"`. Variant-scoped rules (such as Codex `direct-calls`) count only observations in that `variant`. "Not reproduced" marks Claude Code's untested transcript warning and two tests in uncovered variants.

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
| `codex/untyped-schema`                     | Codex                                     | 0.180.0, 2026-12-31 | Confirmed      |
| `codex/assumed-string`                     | Codex                                     | 0.180.0, 2026-12-31 | Confirmed      |
| `codex/name-characters`                    | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/name-length`                        | Codex                                     | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/structured-content-replaces-text`   | Codex, direct calls                       | 0.172.0, 2026-11-30 | Confirmed      |
| `codex/structured-content-replaces-text`   | Codex, code mode                          | 0.172.0, 2026-11-30 | Not reproduced |
| `gemini-cli/name-characters`               | Gemini CLI                                | 0.71.1, 2026-11-30  | Confirmed      |
| `gemini-cli/name-length`                   | Gemini CLI                                | 0.71.1, 2026-11-30  | Confirmed      |
| `copilot-studio/numeric-exclusive-minimum` | Copilot Studio, Microsoft Copilot harness | 2026-11, 2026-11-30 | Not reproduced |

## Fixtures

A fixture is a stateless MCP server at `https://ismcpok.dev/api/fixtures/mcp/<client>/<rule>` for one rule (offline in `is-mcp-ok/fixtures` via `mcpFixtures` and `mcpControlFixture`). `/control` serves `probe_control` (one integer `x`); `/answers` serves a demo shop (`search_orders`, read-only; `cancel_order`, not read-only).

Each rule fixture pairs `probe_control` with a probe (`probe_<rule>`, or a name or server issue). Calls echo wire `{ tool, arguments }`. Result probes end in `LOADSHEET_SENTINEL_END`, plus `LOADSHEET_SENTINEL_MIDDLE` halfway for head-and-tail cuts.

1. Add the URL as a Streamable HTTP server (no auth or session).
2. Ask the agent to call the probe with `x=1`, then `probe_control` with `x=1`.
3. Inspect the client.

| Rule kind                     | Where to look                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| Dropped tool or failed server | Tool list or connection logs (a failed or prompted call proves neither).            |
| Confirmation prompt           | Enable ChatGPT's "Allow read-only tools", then call `probe_missing_read_only_hint`. |
| UI warning                    | Client transcript or UI (`claude-code/result-token-warning`).                       |
| Renamed or rewritten          | Debug output or tool list, not the wire echo.                                       |
| Cut result                    | Confirm both `LOADSHEET_SENTINEL_MIDDLE` and `LOADSHEET_SENTINEL_END` arrived.      |

Fixture handlers write no logs, counters or storage; standard hosting request logs still apply.
