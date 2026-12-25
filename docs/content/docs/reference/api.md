---
title: Library API
description: Package entry points, runtime requirements, exported functions, options, errors and constants of the is-mcp-ok library.
navigation.order: 2
icon: i-lucide-braces
---

The `is-mcp-ok` library has zero runtime dependencies, uses no Node.js builtins and never compiles code at runtime. It runs in Node.js 22.12+, browsers and Cloudflare Workers (tested in `workerd` without `nodejs_compat`). Its `fetch` never follows redirects.

## Package entries

| Entry                    | Exports                                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `is-mcp-ok`              | Checkers, report, budget, fetch, session and OAuth functions, constants and types.                                                           |
| `is-mcp-ok/answer`       | Answer and tool-result checks (`checkMcpAnswer`, `checkMcpToolResult`, `answerCauses`, advice and text helpers), without schema validators.  |
| `is-mcp-ok/budget`       | Token budget functions and constants (`mcpBudget`, `mcpBudgetCost`, `mcpBudgetDiff`, `claudeTokens`, `MCP_CHARS_PER_TOKEN`).                 |
| `is-mcp-ok/fetch`        | Streamable HTTP fetchers (`fetchMcpToolList`, `fetchMcpSession`, `McpFetchError`).                                                           |
| `is-mcp-ok/fixtures`     | `mcpFixtures` (`McpRuleFixture`: `rule`, `client`, `fail`, `pass`, `options`, `server`), `mcpControlFixture`, sentinel and server constants. |
| `is-mcp-ok/vite`         | `mcpInspector` Vite DevTools plugin (in repository README).                                                                                  |
| `is-mcp-ok/console`      | Vue 3.5 console components (`McpClient`, `McpConsole`, `McpExplorer`, `McpAnswers`; styles `is-mcp-ok/console.css`; in README).              |
| `is-mcp-ok/logo.svg`     | Light and dark SVG logo.                                                                                                                     |
| `is-mcp-ok/package.json` | Package manifest.                                                                                                                            |

## Exports

| Export                                                         | Takes                                                                                                    | Returns / throws                                                                                                                                                                  |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkMcpToolList(input, opts?)`                               | List; `{ clients?, codes?, copilotStudioStandard?, serverName?, url?, definedTools? }`                   | `McpDiagnostic[]` in `MCP_TOOL_LIST_CODES` order. Throws `TypeError` on unknown client.                                                                                           |
| `checkMcpClientLimits(input, opts?)`                           | List; `{ clients?, copilotStudioStandard?, serverName? }`                                                | `McpFinding[]` (`serverName` is the client-config alias prefixed to tool names; defaults to 1 char). Throws `TypeError` on unknown client.                                        |
| `checkMcpToolResult(result, opts?)`                            | Result; `{ clients?, tool? }` (`tool` supplies `_meta` limits)                                           | `McpFinding[]`. Throws `TypeError` on unknown client.                                                                                                                             |
| `checkMcpAnswer(call, ctx?, opts?)`                            | `{ name, arguments?, result }`, `{ tool?, tools? }`, `{ index?, clients? }`                              | `McpAnswer` (skips `uuid` without `tools`). Throws `TypeError` on unknown client.                                                                                                 |
| `mcpReport(session, opts?)`                                    | `McpSession`; `{ clients?, copilotStudioStandard?, serverName?, url? }`                                  | `McpReport` (without CLI's `source`, `endpoint`, `refused`, `budgetDiff`). Throws `TypeError` on unknown client.                                                                  |
| `mcpClientSummary(report)`                                     | `McpReport`                                                                                              | Per-client counts (`toolCount`, `calls`, `protocol`, `clients` array).                                                                                                            |
| `fetchMcpToolList(url, opts?)`                                 | URL; `{ headers?, clientInfo?, timeout?, deadline?, maxBytes?, maxPages?, waitUntil?, signal?, fetch? }` | `Promise<McpToolList>`. Throws `McpFetchError`.                                                                                                                                   |
| `fetchMcpSession(url, opts)`                                   | URL; `{ calls, ...fetchOpts }`                                                                           | `Promise<{ session, refused }>`. Throws `McpFetchError`.                                                                                                                          |
| `formatMcpFindings(input, opts?)`                              | Findings, diagnostics, answer or report; `{ severity? }` (default `"warn"`)                              | Text worst-first, or `""` when empty.                                                                                                                                             |
| `mcpBudget(list, ratio?)`                                      | `McpToolList`; `ratio` (default `2.4`)                                                                   | `McpBudget`.                                                                                                                                                                      |
| `mcpBudgetCost(budget)`                                        | `McpBudget`                                                                                              | `budget.total + budget.instructions`.                                                                                                                                             |
| `mcpBudgetDiff(before, after)`                                 | Two `McpBudget`s                                                                                         | `McpBudgetDiff`. Throws `RangeError` on ratio mismatch.                                                                                                                           |
| `claudeTokens(chars, ratio)`                                   | Character count and ratio                                                                                | Estimated tokens (`MCP_CHARS_PER_TOKEN`: `list` 2.4, `answer` 2.2, `dottedPrefix` 2, `uuid` 1.5, `indent` 3.4).                                                                   |
| `listAdvice(list)`                                             | `McpToolList`                                                                                            | `McpAdvice[]` for `list/*` rules.                                                                                                                                                 |
| `checkMcpBrowser(url, options?)`                               | An endpoint URL                                                                                          | `Promise<McpAdvice[]>`: `browser/no-page` when `GET` with `Accept: text/html` gets neither a redirect nor an HTML page.                                                           |
| `normalizeToolList`, `normalizeSession`, `normalizeToolResult` | Unknown JSON                                                                                             | Normalized value; throws on invalid input.                                                                                                                                        |
| `checkMcpSession(input)`                                       | Unknown JSON                                                                                             | `{ ok: true, session }` or `{ ok: false, errors }` (first 20, then `…and N more.`).                                                                                               |
| `mcpSessionLink`, `readMcpSessionLink`                         | `McpSession`, `{ page?, max? }?` / link or `#s=` code                                                    | `Promise<{ link } \| { tooLong } \| { tooLargeBytes }>` (`32 KiB` / `16 MiB`); reader returns `Promise<McpSessionCheck>`.                                                         |
| `mcpDocsUrl(code)`                                             | Code or cause id                                                                                         | `https://ismcpok.dev/docs/reference/mcp#<lowercase>`.                                                                                                                             |
| Constants                                                      | None                                                                                                     | `MCP_CLIENTS`, `MCP_CLIENT_LABELS`, `MCP_CLIENT_VARIANTS`, `MCP_TOOL_LIST_CODES`, `isMcpClient`, `mcpClientRules`, `mcpObservations`, `MCP_SESSION_PAGE`, `MCP_SESSION_LINK_MAX`. |

## `checkMcpToolList`

Returns one `McpDiagnostic` per Diagnostic Code and tool. Pass `url` to name an unnamed server by origin, and `definedTools` to drop client renames covered by `MCP0003`.

```ts [check.mjs]
import { checkMcpToolList, fetchMcpToolList, mcpDocsUrl } from "is-mcp-ok";

const list = await fetchMcpToolList("http://localhost:3000/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, mcpDocsUrl(d.code));
```

```text [Output]
MCP0001 warn https://ismcpok.dev/docs/reference/mcp#mcp0001
MCP0001 warn https://ismcpok.dev/docs/reference/mcp#mcp0001
MCP0001 warn https://ismcpok.dev/docs/reference/mcp#mcp0001
MCP0002 warn https://ismcpok.dev/docs/reference/mcp#mcp0002
MCP0002 warn https://ismcpok.dev/docs/reference/mcp#mcp0002
MCP0002 warn https://ismcpok.dev/docs/reference/mcp#mcp0002
```

## `checkMcpClientLimits`

Returns each client finding with `source` and `evidence`. Filter by `clients`, or pass `codes` to `checkMcpToolList`.

```ts [clients.mjs]
import { checkMcpClientLimits, checkMcpToolList } from "is-mcp-ok";

const list = { tools: [{ name: "search", inputSchema: { type: "object" } }] };
const value = {
  limits: checkMcpClientLimits(list, { clients: ["claude-code", "vscode"] }),
  codes: checkMcpToolList(list, { codes: ["MCP0002"] }).map((d) => [d.code, d.tool, d.severity]),
};
console.log(JSON.stringify(value, null, 2));
```

<!-- prettier-ignore -->
```json [Output]
{
  "limits": [
    {
      "client": "vscode",
      "rule": "vscode/missing-description",
      "effect": "rewritten",
      "severity": "warn",
      "confidence": "high",
      "tool": "search",
      "pointer": "/description",
      "message": "VS Code gives `search` the description `<empty>` because it has none, so the model has only the name to go on.",
      "fix": "Describe what the tool does and when to call it.",
      "source": {
        "url": "https://github.com/microsoft/vscode/blob/24bc9d5278687dbdd90e8013b93e1daac453ae2b/src/vs/workbench/contrib/mcp/common/mcpServer.ts#L1094-L1098",
        "checked": "2026-11-25",
        "quote": "this._logger.warn(`Tool ${tool.name} does not have a description. Tools must be accurately described to be called`);\n\t\t\ttool.description = '<empty>';",
        "kind": "source"
      },
      "evidence": "documented"
    }
  ],
  "codes": [
    [
      "MCP0002",
      "search",
      "warn"
    ]
  ]
}
```

## `checkMcpToolResult`

Checks one `tools/call` result against client result rules.

```ts [result.mjs]
import { checkMcpToolResult } from "is-mcp-ok";
import { readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const { tools } = read("tools.json");
const result = read("result.json");

const value = checkMcpToolResult(result, {
  tool: tools.find((tool) => tool.name === "probe_structured_content_replaces_text"),
});
console.log(JSON.stringify(value, null, 2));
```

<!-- prettier-ignore -->
```json [Output]
[
  {
    "client": "codex",
    "rule": "codex/structured-content-replaces-text",
    "variant": "direct-calls",
    "effect": "stripped",
    "severity": "warn",
    "confidence": "medium",
    "tool": "probe_structured_content_replaces_text",
    "pointer": "/structuredContent",
    "message": "When Codex calls MCP tools directly (models without code mode, such as gpt-5.5), it sends the model only `structuredContent` as JSON, so the text in `content`, which says something else, never reaches it. In code mode, the default for gpt-5.6 and gpt-6 models, the script gets both.",
    "fix": "Put everything the model needs in `structuredContent`, or make the text content the same JSON.",
    "source": {
      "url": "https://github.com/openai/codex/blob/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs/protocol/src/models.rs#L2500-L2506",
      "checked": "2026-11-26",
      "quote": "if let Some(structured_content) = &self.structured_content\n            && !structured_content.is_null()\n        {\n            match serde_json::to_string(structured_content) {\n                Ok(serialized_structured_content) => {\n                    return FunctionCallOutputPayload {\n                        body: FunctionCallOutputBody::Text(serialized_structured_content),",
      "kind": "source"
    },
    "evidence": "observed",
    "observed": {
      "version": "0.172.0",
      "date": "2026-11-30",
      "variant": "direct-calls"
    }
  },
  {
    "client": "vscode",
    "rule": "vscode/structured-content-replaces-text",
    "effect": "stripped",
    "severity": "warn",
    "confidence": "high",
    "tool": "probe_structured_content_replaces_text",
    "pointer": "/structuredContent",
    "message": "VS Code gives the model `structuredContent` in place of the text in `content`, which says something else, so that text never reaches it.",
    "fix": "Put everything the model needs in `structuredContent`, or make the text content the same JSON.",
    "source": {
      "url": "https://github.com/microsoft/vscode/blob/24bc9d5278687dbdd90e8013b93e1daac453ae2b/src/vs/workbench/contrib/mcp/common/mcpLanguageModelToolContribution.ts#L331-L337",
      "checked": "2026-11-25",
      "quote": "// structured content 'represents the result of the tool call', so take\n\t\t\t\t// that in place of any textual description when present.",
      "kind": "source"
    },
    "evidence": "documented"
  }
]
```

## `mcpReport`

Returns the keys listed under [JSON keys](/docs/guide#json-keys).

```ts [report.mjs]
import { mcpReport, normalizeToolList } from "is-mcp-ok";

const value = mcpReport(
  normalizeToolList({ tools: [{ name: "search", inputSchema: { type: "object" } }] }),
);
console.log(JSON.stringify(value, null, 2));
```

## `fetchMcpToolList`

Sends protocol version `2025-11-25` over Streamable HTTP. Defaults are `timeout` `10,000` ms, `deadline` `30,000` ms, `maxBytes` `8 MiB`, `maxPages` `40` (under a Worker's 50 subrequests), and `clientInfo` `{ name: "is-mcp-ok", version }`. A read ends with a `DELETE` of its session, which it awaits unless `waitUntil` takes the promise, such as a Worker's `ctx.waitUntil`.

```ts [fetch.mjs]
import { fetchMcpToolList } from "is-mcp-ok";

const value = await fetchMcpToolList("http://localhost:3000/mcp");
console.log(JSON.stringify(value, null, 2));
```

<!-- prettier-ignore -->
```json [Output]
{
  "initialize": {
    "protocolVersion": "2025-11-25",
    "capabilities": {
      "tools": {
        "listChanged": false
      }
    },
    "serverInfo": {
      "name": "loadsheet-fixture",
      "version": "1"
    },
    "instructions": "A loadsheet fixture for control. Call probe_control and the other probe with x=1 and compare what comes back."
  },
  "tools": [
    {
      "name": "probe_control",
      "description": "Call me with x=1. The control: a clean schema every client should load unchanged.",
      "inputSchema": {
        "type": "object",
        "properties": {
          "x": {
            "type": "integer",
            "description": "Pass 1."
          }
        },
        "required": [
          "x"
        ]
      },
      "annotations": {
        "title": "Probe control",
        "readOnlyHint": true
      }
    }
  ]
}
```

Failures throw `McpFetchError` with `reason` (`invalid-url`, `http`, `timeout`, `too-large`, `too-many-pages`, `invalid-response` or `network`). HTTP errors also set `status`, plus `wwwAuthenticate` on `401` or `403`.

```ts [fetch-error.mjs]
import { fetchMcpToolList, McpFetchError } from "is-mcp-ok";

try {
  await fetchMcpToolList("http://localhost:3000/mcp");
} catch (error) {
  const value = {
    isMcpFetchError: error instanceof McpFetchError,
    name: error.name,
    message: error.message,
    reason: error.reason,
    status: error.status,
  };
  console.log(JSON.stringify(value, null, 2));
}
```

```json [Output]
{
  "isMcpFetchError": true,
  "name": "McpFetchError",
  "message": "initialize failed to send the request or read the response.",
  "reason": "network"
}
```

## `fetchMcpSession`

Reads the list, calls each listed `readOnlyHint: true` entry in `calls`, and returns `{ session, refused }`. Refused reasons are `not-listed`, `not-read-only`, `budget-exhausted` and `failed`.

```ts [session.mjs]
import { fetchMcpSession, formatMcpFindings, mcpReport } from "is-mcp-ok";

const calls = [
  { name: "search_orders", arguments: { query: "late" } },
  { name: "cancel_order", arguments: { order_number: 1001 } },
  { name: "not_a_tool" },
];
const { session, refused } = await fetchMcpSession("http://localhost:3000/mcp", { calls });
console.log(refused);
console.log(formatMcpFindings(mcpReport(session)));
```

<!-- prettier-ignore -->
```text [Output]
[
  { name: 'cancel_order', reason: 'not-read-only' },
  { name: 'not_a_tool', reason: 'not-listed' }
]
warn MCP0001 search_orders
  MCP tool "search_orders" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `search_orders`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
  fix: Add `title: "<Human-readable name>"` to the tool's annotations.
  docs: https://ismcpok.dev/docs/reference/mcp#mcp0001

warn MCP0001 cancel_order
  MCP tool "cancel_order" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `cancel_order`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
  fix: Add `title: "<Human-readable name>"` to the tool's annotations.
  docs: https://ismcpok.dev/docs/reference/mcp#mcp0001
```

## `formatMcpFindings`

Formats `warn` and `error` findings worst-first, returning `""` when none match. Pass `{ severity: "info" }` to include `info` ([Check tools in your tests](/docs/guide/testing#read-test-failures)).

```js [format-info.mjs]
import { checkMcpClientLimits, formatMcpFindings } from "is-mcp-ok";
const list = {
  tools: [{ name: "search.docs", description: "Search.", inputSchema: { type: "object" } }],
};
const findings = checkMcpClientLimits(list, { clients: ["codex"] });
console.log("default:", JSON.stringify(formatMcpFindings(findings)));
console.log(formatMcpFindings(findings, { severity: "info" }));
```

<!-- prettier-ignore -->
```text [Output]
default: ""
info codex/name-characters search.docs at /name
  Codex shows `search.docs` to the model as `search_docs`, replacing characters outside `A-Z`, `a-z`, `0-9` and `_`.
  fix: Use only letters, digits and `_` in the tool name if the model should see it unchanged.
  source: https://github.com/openai/codex/blob/ebd0765aafa255d63ebf690ebdffe0164dc14a0c/codex-rs/codex-mcp/src/mcp/mod.rs#L655-L672
```
