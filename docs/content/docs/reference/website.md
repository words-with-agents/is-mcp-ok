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
| Live catalog            | Sends requests directly to the MCP server and may save tool inputs       | Nothing                                                                                               |
| Direct sign-in          | Exchanges code, holds token in memory, checks list                       | Callback query on `/` (`code`, `state`, `iss`) and sign-in event names via `POST /api/mcp/event`      |
| Hosted sign-in          | Starts fresh sign-in                                                     | Exchanges code once, reads list, discards token                                                       |
| Sample calls            | Drafts args (`null` if unknown), calls chosen `readOnlyHint: true` tools | Nothing                                                                                               |
| Session link / drop     | Reads `#s=…` or dropped `mcp-session.json`                               | Plain page (`#` never sent)                                                                           |
| `POST /api/mcp/session` | Nothing                                                                  | Validates session or `{ "link" }`, returns `{ ok, tools, calls }` or `422` `{ ok, errors }`, discards |

For endpoints without a query string or fragment, the live catalog saves tool inputs in `localStorage` as you edit them, even if you never call the tool. Choose **Clear inputs** to remove the current draft or clear site data for ismcpok.dev to remove all drafts.

## Hosted sign-in and tab state

Hosted sign-in runs only if the tab cannot reach the server or its OAuth endpoints. The server and OAuth endpoints must share an HTTPS origin supporting the client metadata document `https://ismcpok.dev/oauth/web-client.json` (redirect `https://ismcpok.dev/`). The site never saves tokens or calls tools.

Direct sign-in never sends the PKCE verifier or access token to the hosted exchange.

The tab keeps a pending sign-in in session storage for up to 10 minutes. Before the exchange it clears that entry, removes the code from the address bar and checks `iss`. Shared links never call tools. Sample calls require a click on **Call**. Hosted sign-in disables sample calls. Direct sign-in preselects none. If the server blocks CORS from your tab, the report offers the coding-agent prompt instead. The `POST /api/mcp/session` route stores and logs nothing (counting pass/fail only); local CLI and `/session` checks upload nothing. Focusing the empty URL field or pointing at an example sends one empty request to start the server. Opening a report link sends its `url` to the site, which puts the server's name in the page title for link previews. Standard hosting request logs still apply, without query strings.
