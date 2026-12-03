#!/usr/bin/env node
// `is-mcp-ok <url | file>` checks a server or a saved tools/list or session, and
// `is-mcp-ok <file | -> --tool <name>` one tools/call result.
import { run } from "./check.ts";

process.exitCode = await run(process.argv.slice(2));
