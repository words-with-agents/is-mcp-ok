# is-mcp-ok

Checks an MCP server's `tools/list` against what each MCP client does with it: names a client renames or drops, schemas it rejects or rewrites, missing annotations, and results it truncates. Runs in Node, the browser and a Cloudflare Worker.

```ts
import { checkMcpToolList, fetchMcpToolList } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, d.message);
```

`mcpReport(list)` returns the diagnostics with a client-by-tool matrix. Each diagnostic code is documented at [ismcpok.dev/docs/reference/mcp](https://ismcpok.dev/docs/reference/mcp), and `mcpDocsUrl(code)` gives its anchor.

The CLI is `npx is-mcp-ok <url>`, and the website is [ismcpok.dev](https://ismcpok.dev).

It started as part of [loadsheet](https://github.com/words-with-agents/loadsheet). MIT licensed.
