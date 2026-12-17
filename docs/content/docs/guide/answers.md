---
title: Check answers
description: Measure MCP tool answers in Claude tokens and catch client truncation from a recorded session, sample calls or one saved result.
navigation.order: 4
navigation.group: Check
icon: i-lucide-message-square-reply
---

An answer is one `tools/call` result. Check answers from a recorded session, from sample calls, or one saved result at a time.

## Check a recorded session

A session is a `tools/list` JSON file with a `calls` array of `{ name, arguments, result }`. Both `initialize` and `arguments` are optional. Keep each `result` verbatim (the result or its JSON-RPC response), because reformatting changes `indent`.

```sh
is-mcp-ok mcp-session.json
```

<!-- prettier-ignore -->
```text [Output]
budget: 229 Claude tokens for the tools list at 2.4 characters a token, plus 43 for the instructions
  tool           description  input  output  total
  cancel_order            30     39       0    117
  search_orders           33     41       0    113
answers: 1 call, 285 Claude tokens, 219 removable (77%)
  search_orders (call 1): 285 tokens, 219 removable (77%)
    causes: uuid 88 (31%) in id; indent 61 (21%); constant-column 35 (12%) in organization, status; null 35 (12%) in coupon, note
⚠ 2 warnings, 1 info for MCP server loadsheet-fixture 1 at mcp-session.json: 2 tools, 9 clients checked

warn  MCP0001  mcp-session.json  search_orders: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "search_orders" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `search_orders`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
warn  MCP0001  mcp-session.json  cancel_order: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "cancel_order" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `cancel_order`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
info  list/parameter-no-description  cancel_order: An input parameter has no description.
╰▶ fix: Add a `description` to each parameter: what it means, its format or unit, and what happens when it is left out.

next: is-mcp-ok mcp-session.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
next: is-mcp-ok mcp-session.json --web   (prints a link that opens this report on ismcpok.dev)
```

Let your agent record `mcp-session.json` ([Record a session](/docs/guide/agents#record-a-session)). A broken file exits `2`. It lists the first 20 problems by JSON path (without values) and `…and N more.`.

```sh
is-mcp-ok mcp-session.json
```

<!-- prettier-ignore -->
```text [Output]
✖ mcp-session.json is not a tools/list or session: calls[0] is not a tools/call with a string `name`. calls[1] is not a tools/call with a string `name`. calls[2] is not a tools/call with a string `name`. calls[3] is not a tools/call with a string `name`. calls[4] is not a tools/call with a string `name`. calls[5] is not a tools/call with a string `name`. calls[6] is not a tools/call with a string `name`. calls[7] is not a tools/call with a string `name`. calls[8] is not a tools/call with a string `name`. calls[9] is not a tools/call with a string `name`. calls[10] is not a tools/call with a string `name`. calls[11] is not a tools/call with a string `name`. calls[12] is not a tools/call with a string `name`. calls[13] is not a tools/call with a string `name`. calls[14] is not a tools/call with a string `name`. calls[15] is not a tools/call with a string `name`. calls[16] is not a tools/call with a string `name`. calls[17] is not a tools/call with a string `name`. calls[18] is not a tools/call with a string `name`. calls[19] is not a tools/call with a string `name`. …and 5 more.
╰▶ fix: Run is-mcp-ok --help for every option.
```

## Run sample calls

A sample call is a read-only `tools/call` request `--call <file>` makes in the same session after `tools/list` on a URL. Answers stay in memory and nothing is saved.

```json [samples.json]
[
  { "name": "search_orders", "arguments": { "query": "late" } },
  { "name": "cancel_order", "arguments": { "order_number": 1001 } },
  { "name": "not_a_tool" }
]
```

```sh
is-mcp-ok http://localhost:3000/mcp --call samples.json
```

<!-- prettier-ignore -->
```text [Output]
budget: 229 Claude tokens for the tools list at 2.4 characters a token, plus 43 for the instructions
  tool           description  input  output  total
  cancel_order            30     39       0    117
  search_orders           33     41       0    113
answers: 1 call, 285 Claude tokens, 219 removable (77%)
  search_orders (call 1): 285 tokens, 219 removable (77%)
    causes: uuid 88 (31%) in id; indent 61 (21%); constant-column 35 (12%) in organization, status; null 35 (12%) in coupon, note
not called: 2 sample calls
  cancel_order: not marked read-only (annotations.readOnlyHint is not true)
  not_a_tool: not in tools/list
⚠ 2 warnings, 1 info for MCP server loadsheet-fixture 1 at http://localhost:3000: 2 tools, 9 clients checked

warn  MCP0001  search_orders: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "search_orders" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `search_orders`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
warn  MCP0001  cancel_order: no annotations.title; add title: "<Human-readable name>"
├▶ why: MCP tool "cancel_order" of MCP server "loadsheet-fixture" has no non-empty string in `annotations.title` in its tools/list entry. Clients show only the bare name `cancel_order`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them.
╰▶ fix: Add `title: "<Human-readable name>"` to the tool's annotations.
info  list/parameter-no-description  cancel_order: An input parameter has no description.
╰▶ fix: Add a `description` to each parameter: what it means, its format or unit, and what happens when it is left out.

next: is-mcp-ok '<url>' --call samples.json --full   (adds each code's link to https://ismcpok.dev/docs/reference/mcp)
```

Only tools with `annotations.readOnlyHint: true` are called. Other entries appear under `not called`: not in `tools/list`, not read-only, call failed, or response byte budget exhausted. In `--json`, `refused` holds `{ name, reason }`. Failed entries add `error` and HTTP `status` (when present), never arguments or error text. The `--call` flag works with `--header` and `--login`, not a file ([timeouts](/docs/reference/cli#limits)).

## Check one result

Pass a saved `tools/call` result, or `-` for stdin, with `--tool <name>`.

```sh
pnpm exec is-mcp-ok result.json --tool search_orders --tools tools.json
```

<!-- prettier-ignore -->
```text [Output]
search_orders: 285 tokens, 219 removable (77%)
  causes: uuid 88 (31%) in id; indent 61 (21%); constant-column 35 (12%) in organization, status; null 35 (12%) in coupon, note
✔ no problems for the answer of search_orders
```

```sh
pnpm exec is-mcp-ok - --tool search_orders < result.json
```

<!-- prettier-ignore -->
```text [Output]
search_orders: 285 tokens, 131 removable (46%)
  causes: indent 61 (21%); constant-column 35 (12%) in organization, status; null 35 (12%) in coupon, note
✔ no problems for the answer of search_orders, checked without the tools list

next: is-mcp-ok - --tool search_orders --tools <tools.json>   (adds the checks that need the tools list)
```

Without `--tools <file>`, [`uuid`](/docs/reference/mcp#uuid), tool `_meta` limits and next-step checks are skipped. If the tool is absent from `--tools`, `is-mcp-ok` prints `<name> is not in <file>.` and still runs.

## What fails a run

Any client `warn` on an answer exits `1` ([What fails a run](/docs/guide#what-fails-a-run)).

```sh
is-mcp-ok result.json --tool probe_structured_content_replaces_text --tools tools.json
```

<!-- prettier-ignore -->
```text [Output]
probe_structured_content_replaces_text: 31 tokens, 0 removable (0%)
✖ 2 warnings, 1 info for the answer of probe_structured_content_replaces_text

warn  codex/structured-content-replaces-text  result.json  probe_structured_content_replaces_text at /structuredContent: When Codex calls MCP tools directly (models without code mode, such as gpt-5.5), it sends the model only `structuredContent` as JSON, so the text in `content`, which says something else, never reaches it. In code mode, the default for gpt-5.6 and gpt-6 models, the script gets both.
╰▶ fix: Put everything the model needs in `structuredContent`, or make the text content the same JSON.
warn  vscode/structured-content-replaces-text  result.json  probe_structured_content_replaces_text at /structuredContent: VS Code gives the model `structuredContent` in place of the text in `content`, which says something else, so that text never reaches it.
╰▶ fix: Put everything the model needs in `structuredContent`, or make the text content the same JSON.
info  answer/text-structured-mismatch  result.json  probe_structured_content_replaces_text: The text leaves out keys that only structuredContent carries, so a client that shows the model only the text loses them.
╰▶ fix: Put every key the model needs in the text too, paging keys first, or make the text the JSON of structuredContent.
```

## Share a session link

With `--web`, the CLI prints a session link (`https://ismcpok.dev/session#s=…`) with the compressed session in its fragment.

```sh
is-mcp-ok mcp-session.json --web
```

<!-- prettier-ignore -->
```text [Output]
https://ismcpok.dev/session#s=zVPLjtswDPwVgZderMB24jx8K3ppTy1QtJdksaBlOlYrS1mJ3lfgfy9kF9kE3QfQS3sSQHKGM0P7CNpq1mj0I0F5hIN37JQz38kH7SyUkKd5IdOlzNaQQCB_S_6TbVwcttgRlGAc1qElYtnoe-49QQK3J3wGQwLaBva9Yu1sgBLeixNG_MaIxnmBNtyRF6ol9TOUglsSNXVOOL9Hqx8x4t8F4XxNPszEBzRGBEKv2uupJtgJowNHaDeLm9k5E6DcntRezEMCNQXl9YEntd8CCW71BdErGsRd6wIJ1Qd2HXnRIauWgkBx05N_mEECaK1j_O38CJ6w_mzNw0dtGUr2PY3xHHr-qlrqMM7wwyEqddUPUgxJPMqBPGsaGUbms7HAXtv9H06-oGfhGoFP6mICMxiGYUhOcSi0iswUx6tpTIPCWYqsb8RSPQjNQdi-q8i_mUKDJtC4e_pIbunv0xkFXE-Lz6a1ZdqTh2FIwNNNrz3VUG4vx6-G4SoBheb1Lwb9vu_I8vk1wCATjOShNxw7ylmmaGN7UsF0HxWPTwnHnRViN0kIOyjFNhaEOE5P7Ok61neQVisqsMjlvMmUXNQ5yg2tK7lURb1o5phXWbqD5Ak4OYrgLE2zswY7RjPW81lxVj-_47QznveCMzByH6amO5C9XOiYYsv2xpyVlesPE2FsTPUhedFnoTZ1RqtGrjGv5ELNa1ktqJDNElfVWm3qlLKXfebP-Zyn_51LzKpczeuFpKJZysVqvZFrrJSsqUmzfL4olqv1yy7nz7lczfJ_dc34XO3sAEP8f4Zf
```

```text [Output]
The link holds the server's answers. Share it only with people who may see them.
```

The second block goes to stderr. Browsers never send `#` fragments, so your tab builds the report ([ismcpok.dev](/docs/reference/website)). Past 32 KiB, drop `mcp-session.json` onto `https://ismcpok.dev/session`. Past 16 MiB, run `--json` instead.

## Next

- [Answer causes](/docs/reference/mcp#answer-causes), causes and answer advice.
- [Record a session](/docs/guide/agents#record-a-session), capture real answers.
- [ismcpok.dev](/docs/reference/website), what stays in your tab.
