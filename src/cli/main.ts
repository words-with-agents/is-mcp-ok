#!/usr/bin/env node
// `is-mcp-ok <url | file>` checks a server or a saved tools/list or session, and
// `is-mcp-ok <file | -> --tool <name>` one tools/call result.
import pkg from "../../package.json" with { type: "json" };

const argv = process.argv.slice(2);
if (argv.length === 1 && !process.env.IS_MCP_OK_FORMAT) {
  if (argv[0] === "-v" || argv[0] === "--version") {
    process.stdout.write(`${pkg.version}\n`);
    process.exitCode = 0;
  } else if (argv[0] === "-h" || argv[0] === "--help") {
    const { usage } = await import("./usage.ts");
    process.stdout.write(usage);
    process.exitCode = 0;
  } else {
    const { run } = await import("./check.ts");
    process.exitCode = await run(argv);
  }
} else {
  const { run } = await import("./check.ts");
  process.exitCode = await run(argv);
}
