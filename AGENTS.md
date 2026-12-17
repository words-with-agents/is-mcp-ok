# is-mcp-ok

Checks a remote MCP server's `tools/list` (and, when asked, its read-only tool answers) against what each MCP client does with them. One library (`src`), one CLI (`src/cli`), one website (`docs`, ismcpok.dev: the check page at `/` and the docs at `/docs`). `SPEC.md` maps which module does what and which test guards it; update it when a change moves a responsibility.

## Rules

- **No backwards compatibility.** When a format, flag, name or behaviour changes, delete the old one in the same change: no alias, fallback, migration, redirect or deprecation period, and no comment, test or doc about what it used to be. Code that reads the user's installed framework version or another tool's current format is not compatibility code.
- The library runs in a Cloudflare Worker and in the browser. It imports no Node builtin, no Ajv at runtime and no other workspace package. `vp lint` rejects the imports.
- Code is never compiled at runtime: no `eval`, no `new Function`. Ajv's meta-schema validators are generated ahead of time into `src/generated/`.
- The library has no runtime dependencies. The CLI's own dependencies, such as readerly, are devDependencies that `vp pack` bundles into `dist`. Only the CLI parses argv, and its `bin` is separate from the entry that runs in Workers.
- `fetch` never follows redirects, in the library, the CLI and the site's server.
- A report holds counts, rule ids, pointers and key names, never a tool argument, an answer's value or error text. Tokens, URLs, hosts and tool names never reach a log or a counter; counters hold one count per UTC day and outcome.
- The server never calls a tool. `POST /api/mcp` rejects a body with `calls`. `POST /api/mcp/session` is the one route that receives a session's answers: it parses the session, answers `ok` or the parse errors (JSON paths and value-free messages), and discards it, with no storage, no log line and a counter of the outcome alone. The CLI (`is-mcp-ok <file>`, `--web`) and the session page run the same `checkMcpSession` locally, so nothing needs the route. Sample calls run from the visitor's tab or the CLI, with `readOnlyHint: true` tools only, and only the calls the visitor or the user picked.
- Each client rule cites its source. Observations record what a real client did with the rule's fixture. The fixtures the site serves are public and hold invented data only.
- There is one site and one deploy; Workers Builds deploys `main`. Staging copies are not part of the setup.

## Easy to break

- `mcpDocsUrl(code)` links to an anchor of `docs/content/docs/reference/mcp.md`. Keep each code's heading and each cause's `{#id}` when you edit that page; `test/docs-anchors.test.ts` checks them. Guides live in `docs/content/docs/guide/` and link into that page.
- The "Tested in clients" table in `docs/content/docs/reference/clients.md` lists `mcpObservations` in order. `docs/test/mcp.test.ts` checks it, so a new observation needs a row.
- `docs/STRUCTURE.md` gives each docs page one job and a word budget. Keep a page to its row when you edit it, and add a row there before you add a page.
- `test/generated.test.ts` fails when `src/generated/` is stale. After updating ajv, run `vp test generated -u`.
- Tests run the built package, so build first. `docs/test` imports `is-mcp-ok` from `dist` too.
- `test/privacy.test.ts` checks every session fixture for its sentinel. A new field in a report must not carry a value from an answer.
- The CLI's `--help` and `docs/content/docs/reference/cli.md` describe the same options. Change both together.

## Quick checks

| Change                        | Command                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| One module or rule            | `pnpm build && pnpm test run test/<file>.test.ts`                       |
| Reference page anchors        | `pnpm test run docs-anchors`                                            |
| The site's components         | `pnpm build && pnpm test run docs/test/ui`                              |
| Lint and format changed files | `vp check --fix <files>`                                                |
| Lint, format and types        | `pnpm check`                                                            |
| The docs site                 | `pnpm --filter is-mcp-ok-docs build`                                    |
| Vite Doctor on the repo       | `pnpm build && pnpm --filter is-mcp-ok-docs build && pnpm check:doctor` |
| Everything before a PR        | `pnpm ready`                                                            |

Run the site build before strict Doctor: `nuxt prepare` refreshes Doctor's manifest, but it does not generate the ViteHub rate-limit plugin that the manifest lists.

## Conventions

- Comments say why, never what.
- A `catch` that swallows an error says why in one line.
- A fallback needs a caller that produces that input.
- A Vite Doctor exception is a `doctor-disable-next-line <rule> -- <reason>` comment at the line, never a config change.
- Push to `main` directly, or open a pull request for a review. Never force-push `main`. A merge into `main` opens a `release/v*` pull request; merging it publishes to npm through trusted publishing.
- A new public package needs its npm name claimed with a trusted publisher before its first release.
- Keep plans, notes and status reports out of the repository.
- If a change contradicts a statement in AGENTS.md, SPEC.md or the docs, fix that statement in the same commit. Docs describe the current state.
