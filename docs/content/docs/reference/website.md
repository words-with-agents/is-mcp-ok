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
| `POST /api/mcp/session` | Nothing                                                                  | Validates session or `{ "link" }`, returns `{ ok, tools, calls }` or `422` `{ ok, errors }`, discards |

## Hosted sign-in and tab state

Hosted sign-in runs only when the tab cannot reach the server or its OAuth endpoints. It needs the server and those endpoints on one HTTPS origin that supports the client metadata document `https://ismcpok.dev/oauth/web-client.json` (redirect `https://ismcpok.dev/`). The site never saves tokens or calls tools.

The tab keeps a pending sign-in in session storage for up to 10 minutes. Before the exchange it clears that entry, removes the code from the address bar and checks `iss`. Opening a shared link never calls a tool, and sample calls run only after you click **Call**. Sample calls are unavailable after a hosted sign-in, and none starts preselected after a direct sign-in. If the server blocks CORS from your tab, the report offers the coding-agent prompt instead. The `POST /api/mcp/session` route stores and logs nothing (counting pass/fail only); local CLI and `/session` checks upload nothing. Standard hosting request logs still apply.
