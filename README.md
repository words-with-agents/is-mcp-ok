# is-mcp-ok

Checks an MCP server's tools against what each MCP client does with them.

This repository holds the checker's library, CLI and website, moved out of [loadsheet](https://github.com/words-with-agents/loadsheet) with their history. The code is being restructured: the library still lives in `packages/mcp` as `@loadsheet/mcp`, and the CLI and site are in `packages/loadsheet` and `apps/site` until they are ported.

## Develop

```sh
pnpm install
pnpm build
pnpm check
pnpm test
```

MIT licensed.
