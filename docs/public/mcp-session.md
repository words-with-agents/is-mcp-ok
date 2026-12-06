# Measure what an MCP server's answers cost

These instructions are for a coding agent. The user pasted a prompt that points here, from https://ismcpok.dev or the is-mcp-ok docs. Follow them step by step and talk to the user in their language.

You record a session with the MCP client you already have: the server's `initialize` result, its `tools/list`, and a few calls to its read-only tools with exactly what came back. is-mcp-ok then measures each answer in Claude tokens, says what in it the model could do without, and checks the tools list against what each MCP client does with it.

What you never do:

- Call a tool whose `annotations.readOnlyHint` isn't `true`, however harmless it looks.
- Invent or tidy up a result. A reformatted answer measures something the server never sent.
- Change the user's code before they accept a fix.

## 1. Pick the server

The prompt may name a server URL. If it does and you are connected to that server, use it. If you are connected to several servers and the prompt names none, ask the user which one. SERVER below is that one.

If you are not connected to it and it speaks Streamable HTTP, skip to [Without a connection](#without-a-connection).

## 2. Record the tools

Copy what your client received from SERVER, never invented:

- `initialize`: its `protocolVersion`, `serverInfo` and `instructions`. Leave out what you can't see.
- `tools`: every tool SERVER lists, each as listed: `name` (without any prefix your client adds, such as `mcp__server__`), `title`, `description`, `inputSchema`, `outputSchema` and `annotations`.

## 3. Call the read-only tools

Pick the tools whose `annotations.readOnlyHint` is `true`. If your client doesn't show annotations, say so, list the tools that look read-only, and call only those the user confirms only read.

Call each picked tool once, with the arguments the user would send in real use: a query from their domain, the limit a client would set, an id you got from another call. Realistic arguments give realistic token counts. The smallest arguments a schema accepts often return an empty list, which costs nothing and says nothing. Use no personal data the user hasn't given you for this.

Then call one tool that looks something up once more, with an id that doesn't exist, so the check sees an error answer.

## 4. Write `mcp-session.json`

```json
{
  "initialize": { "protocolVersion": "…", "serverInfo": { "name": "…" }, "instructions": "…" },
  "tools": [
    { "name": "…", "description": "…", "inputSchema": {}, "annotations": { "readOnlyHint": true } }
  ],
  "calls": [{ "name": "…", "arguments": {}, "result": { "content": [], "isError": false } }]
}
```

Each entry of `calls` is `{ "name", "arguments", "result" }`. `result` is the tools/call result exactly as it came back: `content`, `structuredContent`, `isError` and `_meta`, with every text unchanged, never reformatted, trimmed or pretty-printed. If your client cut or changed a result, tell the user which.

## 5. Check the file

Run:

```sh
npx is-mcp-ok mcp-session.json --web
```

Exit code 2 lists every problem in the file, each with its JSON path. Fix them and run it again. If the session fits a link, stdout contains only that link. If `--web` is unknown, try `npx is-mcp-ok@latest mcp-session.json --web`. If the latest release still lacks `--web`, offer the local file drop below or run `npx is-mcp-ok mcp-session.json --json`.

Without Node, offer the local file drop first: the user opens https://ismcpok.dev/session and drops `mcp-session.json` onto the page. The tab checks the file and builds the report without uploading it.

Hosted validation is optional. Before sending the file or an encoded link to the Worker, explain that it carries the real arguments and answers and get the user's explicit permission to send it to ismcpok.dev. If they do not approve, keep the session local. The Worker parses and discards the session without storing or logging it.

```sh
curl -sS https://ismcpok.dev/api/mcp/session -H 'content-type: application/json' --data-binary @mcp-session.json
```

It answers `{ "ok": true, "tools", "calls" }`, or HTTP 422 with `{ "ok": false, "errors": [...] }`. Send `{ "link": "<the link>" }` instead to check a link.

## 6. Show the report

Offer the user both ways to see it:

- **In the browser.** Give them the link from step 5 if one was printed. The session rides in the link's fragment, the part after `#`, which a browser never sends to a server: ismcpok.dev serves a plain page and their tab builds the report. Tell them the link carries the server's real answers, so they share it only with people who may see them. If a link is unavailable, offer the local file drop for files up to 16 MiB. For larger files, use the local CLI report instead.
- **Here.** Run `npx is-mcp-ok mcp-session.json --json`, keep stdout, and present the report in plain words:
  - `budget`: the tokens the tools list costs before any call (`total`, `instructions`), and the three tools in `budget.tools` with the highest `total`.
  - `diagnostics` with severity `error` or `warn`: what each client does wrong, and its `fix`.
  - `advice`: each `rule` once, with its `message`, `fix` and the tools it names.
  - `answers`: for each call, its `tokens`, the `removable` share, its `causes` biggest first (each `cause`, its `tokens` and the `keys` it appears in), its `advice` and the `clientFindings` that are not `info`.

  Exit codes 0 and 1 both give a report. Then name the one change that would save the most tokens per call.

## 7. Fix and clean up

If SERVER's source is in this workspace, offer the fixes one at a time, starting with the one that saves the most, and apply only those the user accepts. Otherwise, write them up for the server's maintainers.

`mcp-session.json` holds real answers. Keep it out of commits, and delete it when you are done unless the user asks to keep it.

## Without a connection

For a Streamable HTTP server you can reach, is-mcp-ok does steps 2 to 4 itself. Write `samples.json` with the calls from step 3, `[{ "name", "arguments" }]`, then:

```sh
npx is-mcp-ok <url> --call samples.json --web
```

It calls only the tools listed with `readOnlyHint` true and names every other one it skipped. Add `--login` for a server that signs in with OAuth, or `--header "Authorization: Bearer $TOKEN"` with the user's token. Drop `--web` for the report here.
