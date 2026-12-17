---
title: ismcpok.dev
description: See when to use ismcpok.dev instead of the CLI, what runs in your browser tab and what the site receives at each step.
navigation.order: 5
icon: i-lucide-globe
---

Use [ismcpok.dev](/) to check a public HTTPS server, sign in from a tab or open a [session link](/docs/guide/answers#share-a-session-link). Use the [CLI](/docs/reference/cli) for private or local servers, CI, baselines or keeping tokens local.

| Step                    | In your tab                                                              | Sent to ismcpok.dev                                                                                   |
| ----------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Public URL              | Shows report                                                             | Reads `tools/list` (`POST /api/mcp`, rejects `calls`)                                                 |
| Direct sign-in          | Exchanges code, holds token in memory, checks list                       | Nothing                                                                                               |
| Hosted sign-in          | Starts fresh sign-in                                                     | Exchanges code once, reads list, discards token                                                       |
| Sample calls            | Drafts args (`null` if unknown), calls chosen `readOnlyHint: true` tools | Nothing                                                                                               |
| Session link / drop     | Reads `#s=…` or dropped `mcp-session.json`                               | Plain page (`#` never sent)                                                                           |
| `POST /api/mcp/session` | —                                                                        | Validates session or `{ "link" }`, returns `{ ok, tools, calls }` or `422` `{ ok, errors }`, discards |

## Hosted sign-in and tab state

Hosted sign-in runs only when the tab cannot reach the server or OAuth endpoints, and both share one HTTPS origin supporting `https://ismcpok.dev/oauth/web-client.json` (redirect `https://ismcpok.dev/`). `ismcpok.dev` never saves tokens or calls tools.

The tab keeps pending sign-in state in session storage for 10 minutes, clears it and strips the code before exchange, and checks `iss`. Sample calls wait for **Call** (never on shared links, unavailable after hosted sign-in, none preselected after direct sign-in); blocked CORS offers the agent prompt. `POST /api/mcp/session` stores and logs nothing (counting pass/fail only); local CLI and `/session` checks upload nothing. Standard hosting request logs still apply.
