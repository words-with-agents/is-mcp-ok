---
title: Check answers
description: Check what an MCP server's answers cost the model, from a recorded session, sample calls, or one saved result.
navigation.order: 4
icon: i-lucide-message-square-reply
---

`tools/list` says what a server offers. What its answers cost the model shows only in the calls a client makes. is-mcp-ok checks answers three ways: from a recorded session, from sample calls it makes itself, or one result at a time.

## A recorded session

A session is a `tools/list` file with the calls a client made:

```json [mcp-session.json]
{
  "initialize": {
    "protocolVersion": "2025-06-18",
    "serverInfo": { "name": "shop" },
    "instructions": "…"
  },
  "tools": [{ "name": "search_orders", "inputSchema": { "type": "object" } }],
  "calls": [
    {
      "name": "search_orders",
      "arguments": { "query": "late", "limit": 5 },
      "result": { "content": [{ "type": "text", "text": "…" }], "isError": false }
    }
  ]
}
```

```sh
npx is-mcp-ok mcp-session.json
```

`initialize` and `arguments` are optional. Keep each `result` exactly as it came back, or the JSON-RPC response that carries it. Reformatted text changes what the checks measure. A file that isn't a session exits `2` with every problem in it, each with its JSON path and without its values.

Your coding agent is already connected to the server, so it can record the session with its own client. See [Coding agents](/docs/guide/agents#record-a-session).

## Sample calls

With a URL, `--call` makes the calls itself after `tools/list`, in the same MCP session, and checks each answer in memory. It saves nothing.

```json [samples.json]
[{ "name": "search_orders", "arguments": { "query": "late", "limit": 5 } }]
```

```sh
npx is-mcp-ok https://mcp.example.com/mcp --call samples.json
```

It calls only tools listed with `annotations.readOnlyHint: true`. Every other entry is named under "not called" with its reason: not in `tools/list`, not marked read-only, or the call failed. `--json` lists them in `refused` as `{ name, reason }`, without arguments or error text.

Each call gets 30 seconds and the whole read 2 minutes. `--call` works with `--header` and `--login`, and not with a file, which records its calls in `calls`.

## One result

On npm `0.1.1`, use `check-result` to check a single saved `tools/call` result from stdin:

```sh
npx is-mcp-ok@0.1.1 check-result --tool search_orders --tools tools.json < result.json
```

With the [preview CLI](/docs/guide/installation#try-the-preview-cli), pass the file directly, or use `-` to read from stdin. This build replaces `check-result` with these forms:

```sh
pnpm exec is-mcp-ok result.json --tool search_orders --tools tools.json
pnpm exec is-mcp-ok - --tool search_orders < result.json
```

`--tool` names the tool that answered. `--tools` takes the server's `tools/list`, in any form the CLI reads. Without it, the checks that need the list are skipped: the [`uuid`](/docs/reference/mcp#uuid) cause, the tool's own result limits, and naming another tool as a next step.

It exits `1` when a client check warns on the result, and `0` when none does.

## On ismcpok.dev

### Calls from your tab

Choose **Try tools** from any report tab. Your tab reads the server's `tools/list` and shows tools marked `readOnlyHint: true`, each with arguments drafted from its input schema: the schema's first example, its default, its first `enum` value, or else the least value it allows. Edit them to look like real use; a `null` marks a value is-mcp-ok couldn't make up. Read-only is the server's claim, not a guarantee, so pick only the calls you trust, then choose **Call**. The report opens **Token cost** with the results. Nothing is called before that, so opening a shared link calls no tool. After a [direct browser sign-in](/docs/guide/servers#on-ismcpokdev), calls use your account and none starts picked. When ismcpok.dev handles the sign-in, you get the report without the sample step.

The calls run from your tab and the answers are checked there; they never reach ismcpok.dev. **Back to report** closes the picker without calling any tools. A server that doesn't let web pages call it, such as one without CORS headers, can't be reached from the tab; the report says so and offers your coding agent's prompt instead.

### A session link

`--web` turns a session into a link to the report:

```sh
npx is-mcp-ok mcp-session.json --web
npx is-mcp-ok https://mcp.example.com/mcp --call samples.json --web
```

It prints `https://ismcpok.dev/session#s=…`, with the session compressed into the part after `#`. A browser never sends that part to a server, so ismcpok.dev serves a plain page and your tab builds the report. The link holds the server's real answers: share it only with people who may see them. If the link is too long, open [ismcpok.dev/session](https://ismcpok.dev/session) and drop `mcp-session.json` onto the page, which reads it in the tab. For files over 16 MiB, use `is-mcp-ok mcp-session.json --json` instead.

### Validate a session

An agent that can run neither the CLI nor a browser can send a session to `POST https://ismcpok.dev/api/mcp/session`, or `{ "link": "…" }` with a session link. It answers `{ "ok": true, "tools", "calls" }`, or `422` with `{ "ok": false, "errors" }`, the same errors `is-mcp-ok <file>` prints. This is the one route that receives answers: it parses the session, answers, and discards it, storing nothing and logging nothing, and its counter holds only whether the check passed. `is-mcp-ok <file>`, `--web` and the session page run the same check without sending anything.

## What an answer reports

Each call becomes one entry of `answers`:

- **Size**: `chars` and `tokens`, at 2.2 characters per token, the median of the recorded answers.
- **Causes**: what in a JSON answer the model could do without, such as [`null`](/docs/reference/mcp#null) fields, a [`constant-column`](/docs/reference/mcp#constant-column), or [`indent`](/docs/reference/mcp#indent) from pretty-printing. `removable` applies them all at once.
- **Advice**: an error answer that names no next step, `structuredContent` with keys the text leaves out, or a large list that sends every row in full. See [Answer advice](/docs/reference/mcp#answer-advice).
- **Client findings**: what each client does with the result, such as Claude Code saving a large one to a file.

A client finding at `warn` fails the run. None of them is an `error`, since the client still gets the answer, but it cuts it, saves it to a file, or drops the part the model needed. Causes and advice never fail it.
