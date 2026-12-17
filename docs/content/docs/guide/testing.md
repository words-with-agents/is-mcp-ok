---
title: Check tools in your tests
description: Assert MCP client limits and tool results inside Vitest end-to-end tests using the is-mcp-ok library.
navigation.order: 8
navigation.title: Tests
navigation.group: Automate
icon: i-lucide-flask-conical
---

The CLI never calls a tool on its own. Import `is-mcp-ok` (zero runtime dependencies) in an end-to-end test to check both `tools/list` and every `tools/call` result.

## Check every tool and result

Install `is-mcp-ok` ([Quick start](/docs/guide/installation#install-as-a-dev-dependency)). Connect with the MCP SDK, supply inputs in `./mcp-arguments`, and assert [`checkMcpToolResult`](/docs/reference/api#checkmcptoolresult) and [`checkMcpClientLimits`](/docs/reference/api#checkmcpclientlimits):

```ts [tests/e2e/mcp.spec.ts]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { checkMcpClientLimits, checkMcpToolResult, formatMcpFindings } from "is-mcp-ok";
import { expect, test } from "vitest";
import { sampleArguments } from "./mcp-arguments";

test("every client gets every tool intact", async () => {
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp")));
  const tools = [];
  let cursor: string | undefined;

  do {
    const page = await client.listTools(cursor === undefined ? undefined : { cursor });
    tools.push(...page.tools);
    for (const tool of page.tools) {
      const result = await client.callTool({
        name: tool.name,
        arguments: sampleArguments[tool.name],
      });
      expect(formatMcpFindings(checkMcpToolResult(result, { tool }))).toBe("");
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);

  expect(formatMcpFindings(checkMcpClientLimits({ tools }, { serverName: "shop" }))).toBe("");
});
```

Call each page's tools before listing the next page. `listTools` replaces the SDK's cached `outputSchema` validators. Keep the full `tools` array for tool-count checks.

## Read test failures

[`formatMcpFindings`](/docs/reference/api#formatmcpfindings) prints `warn` and `error` findings worst first, returning `""` when clean:

```sh
npx vitest run
```

<!-- prettier-ignore -->
```text [Output]
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/e2e/mcp.spec.ts > every client gets every tool intact
AssertionError: expected 'warn codex/structured-content-replace…' to be '' // Object.is equality

- Expected
+ Received

+ warn codex/structured-content-replaces-text probe_structured_content_replaces_text at /structuredContent
+   When Codex calls MCP tools directly (models without code mode, such as gpt-5.5), it sends the model only `structuredContent` as JSON, so the text in `content`, which says something else, never reaches it. In code mode, the default for gpt-5.6 and gpt-6 models, the script gets both.
+   fix: Put everything the model needs in `structuredContent`, or make the text content the same JSON.
+   source: https://github.com/openai/codex/blob/3d86e43b075adeba2193ec5c22ac92f55afd82e6/codex-rs/protocol/src/models.rs#L2500-L2506
+
+ warn vscode/structured-content-replaces-text probe_structured_content_replaces_text at /structuredContent
+   VS Code gives the model `structuredContent` in place of the text in `content`, which says something else, so that text never reaches it.
+   fix: Put everything the model needs in `structuredContent`, or make the text content the same JSON.
+   source: https://github.com/microsoft/vscode/blob/24bc9d5278687dbdd90e8013b93e1daac453ae2b/src/vs/workbench/contrib/mcp/common/mcpLanguageModelToolContribution.ts#L331-L337

 ❯ tests/e2e/mcp.spec.ts:21:71
     19|         arguments: sampleArguments[tool.name],
     20|       });
     21|       expect(formatMcpFindings(checkMcpToolResult(result, { tool }))).…
       |                                                                       ^
     22|     }
     23|     cursor = page.nextCursor;

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯
```

Fail on `warn`, not only `error`. No client check on an answer is an `error`, so checking only errors skips answers. Pass `{ severity: "info" }` to include `info`.

## Next

- [Library API](/docs/reference/api), the exported functions and their options.
- [Run in CI](/docs/guide/ci), run the CLI beside your tests.
