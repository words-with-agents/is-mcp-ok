# is-mcp-ok

Checks a remote MCP server's `tools/list` (and, when asked, its read-only tool answers) against what each MCP client does with them. One library, one CLI, one website.

`SPEC.md` maps the library (`src`), the CLI (`src/cli`) and the site (`docs`): which module does what and which test guards it. Update it when a change moves a responsibility.

## Rules

- The library runs in a Cloudflare Worker and in the browser. It imports no Node builtin, no Ajv at runtime and no other workspace package. `vp lint` rejects the imports.
- Code is never compiled at runtime: no `eval`, no `new Function`. Ajv's meta-schema validators are generated ahead of time into `src/generated/` by `test/generated.test.ts`, which fails when the files are stale; after updating ajv, run `vp test generated -u`.
- `fetch` never follows redirects, in the library, the CLI and the site's server. Redirects are refused, not followed.
- The library has no runtime dependencies. The CLI's own dependencies, such as readerly, are devDependencies that `vp pack` bundles into `dist`.
- A report holds counts, rule ids, pointers and key names, never a tool argument, an answer's value or error text. The privacy test checks every fixture for its sentinel.
- Only the CLI parses argv. Its `bin` is separate from the entry that runs in Workers.
- The server never calls a tool and rejects a body with `calls`. Sample calls run from the visitor's tab or the CLI, with `readOnlyHint: true` tools only.
- Tokens, URLs, hosts and tool names never reach a log or a counter. Counters hold one count per UTC day and outcome.
- Each client rule cites its source. Observations record what a real client did with the rule's fixture.
- There is one site and one deploy. Staging copies are not part of the setup.
- `mcpDocsUrl(code)` links to an anchor of `docs/content/docs/reference/mcp.md`. Keep each code's and cause's heading or `{#id}` when you edit that page; `test/docs-anchors.test.ts` checks them.
- The fixtures served by the site are public. A fixture holds invented data only.
- If a change contradicts a statement in AGENTS.md or SPEC.md, fix that statement in the same commit. Docs describe the current state.

## Git and releases

- Push to `main` directly, or open a pull request for a review. Before a push, run `pnpm build`, `pnpm check` and `pnpm test`; tests run the built package, so build first. Never force-push `main`.
- A merge into `main` opens a `release/v*` pull request; merging it publishes to npm through trusted publishing.
- A new public package needs its npm name claimed with a trusted publisher before its first release.
- Keep plans, notes and status reports out of the repository.
