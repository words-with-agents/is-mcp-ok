#!/usr/bin/env node
// `is-mcp-ok <url | file>` checks a server or a saved tools/list or session; `is-mcp-ok check-result`
// checks one tools/call result piped on stdin; `is-mcp-ok mcp` serves both checks over stdio, and
// only it loads @agntn/tools and the MCP SDK.
const argv = process.argv.slice(2);

if (argv[0] === "check-result")
  await import("./check-result.ts").then(({ run }) => run(argv.slice(1)));
else if (argv[0] === "mcp") await import("./mcp.ts").then(({ run }) => run(argv.slice(1)));
else await import("./check.ts").then(({ run }) => run(argv));
