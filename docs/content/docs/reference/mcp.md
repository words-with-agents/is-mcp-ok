---
title: Diagnostic Codes and rules
description: Every Diagnostic Code, list advice rule, answer cause and answer advice rule reported by is-mcp-ok, with triggers and fixes.
navigation.order: 4
navigation.title: Codes and rules
icon: i-lucide-list-checks
---

Every Diagnostic Code links here, and `--full` prints each code's link (answer client findings link to their client source; advice prints no link). See [What fails a run](/docs/guide#what-fails-a-run) for exit rules.

```sh
npx is-mcp-ok tools.json --full
```

<!-- prettier-ignore -->
```text [Output]
budget: 125 Claude tokens for the tools list at 2.4 characters a token, plus 0 for the instructions
  tool       description  input  output  total
  get_order           26     54       0    125
✖ 1 error for tools.json: 1 tool, 9 clients checked

error MCP0005  tools.json  get_order: order id left out or failing in Claude Code
├▶ why: Tool `get_order` of MCP server "an MCP server" is left out, or makes requests fail, in Claude Code. Claude Code excludes `get_order`: the top-level property name "order id" is not 1 to 64 ASCII letters, digits, `_`, `.` or `-`.
├▶ fix: Rename the property to 1 to 64 characters from `A-Z`, `a-z`, `0-9`, `_`, `.` and `-`.
╰▶ see: https://ismcpok.dev/docs/reference/mcp#mcp0005
```

## Diagnostic Codes

### MCP0001

- **Severity:** `warn`
- **Reported when:** The tool has no non-empty string in `annotations.title` (a top-level `title` is not enough).
- **Why it matters:** Claude Code's transcript and 2025-03-26 clients ignore a top-level `title` and show the bare tool name.
- **Clients:** [Anthropic's Connectors Directory](/docs/reference/clients)
- **Fix:** Add `title` to the tool's `annotations`.

### MCP0002

- **Severity:** `warn` (`info` for the ChatGPT finding alone)
- **Reported when:** Neither `readOnlyHint` nor `destructiveHint` is `true` (including both `false`), or `readOnlyHint` is not a boolean without `destructiveHint: true`.
- **Why it matters:** Connectors Directory review requires a safety hint, and ChatGPT prompts users under "Allow read-only tools" to confirm every call.
- **Clients:** [Anthropic's Connectors Directory, ChatGPT](/docs/reference/clients)
- **Fix:** Set `readOnlyHint: true` for read-only tools or `destructiveHint: true` for tools that modify or delete data.

### MCP0003

- **Severity:** `warn`
- **Reported when:** The tool name is empty, over 64 characters, or uses characters outside letters, digits, `_`, `-` and `.`.
- **Why it matters:** MCP forbids other characters and the Connectors Directory rejects names past 64 characters.
- **Clients:** [Anthropic's Connectors Directory, Claude Code, Codex, Cursor, VS Code, Gemini CLI](/docs/reference/clients) (and MCP's own character set even with no client finding)
- **Fix:** Rename the tool to at most 64 letters, digits, `_`, `-` or `.`.

### MCP0005

- **Severity:** `error` (`warn` when inferred or on Copilot Studio without `--copilot-studio-standard`)
- **Reported when:** A client leaves the tool or whole server out, for example when two tools share a name or one field has the wrong type, or requests fail.
- **Why it matters:** The model never receives the tool, or requests fail without notifying the server.
- **Clients:** [Claude Code, Codex, VS Code, Gemini CLI, Copilot Studio](/docs/reference/clients)
- **Fix:** Follow the finding's `fix:` line.

### MCP0006

- **Severity:** `warn`
- **Reported when:** A description or server `instructions` passes a client length limit (the message prints the measured value and limit), or a schema `type` lists several types in Copilot Studio.
- **Why it matters:** Truncated text reaches the model incomplete, hurting tool choice and arguments.
- **Clients:** [Claude Code, VS Code, Copilot Studio](/docs/reference/clients)
- **Fix:** Shorten the text within the limit or use a single JSON Schema `type`.

### MCP0007

- **Severity:** `warn` or `info`
- **Reported when:** A client renames the tool, replaces an empty description, reads an `enum` or an open type as a string, changes the text of an `enum`, or flattens a root combinator.
- **Why it matters:** The model sees a different name, description or schema than the server sent.
- **Clients:** [Claude Code, Codex, Cursor, VS Code, Gemini CLI, Copilot Studio](/docs/reference/clients)
- **Fix:** Use safe short names, write a description, declare types, and keep combinators inside `properties`.

### MCP0008

- **Severity:** `warn` or `info`
- **Reported when:** A client drops schema constraints or the description of an untyped schema, shrinks a large schema, or deletes a root combinator.
- **Why it matters:** The model never sees dropped bounds and sends invalid arguments.
- **Clients:** [Codex, VS Code](/docs/reference/clients)
- **Fix:** State constraints in property descriptions, keep schemas compact, and move combinators into `properties`.

### MCP0009

- **Severity:** `warn` or `info`
- **Reported when:** Server `instructions` are missing under tool search, or the server lists more tools than the client keeps.
- **Why it matters:** The model receives less context about when to search for or pick your tools.
- **Clients:** [Claude Code, VS Code](/docs/reference/clients)
- **Fix:** Return `instructions` from `initialize` and stay within 128 tools.

### MCP0010

- **Severity:** `warn`
- **Reported when:** `annotations` is not an object, sets `title` to a non-string or `readOnlyHint`, `destructiveHint`, `idempotentHint` or `openWorldHint` to a non-boolean, or holds a serialized Zod schema (`_def`, `~standard`, `_zod`, or Zod 4 `def`).
- **Why it matters:** The MCP TypeScript SDK rejects the whole `tools/list` page on invalid types, and a serialized schema usually leaves `inputSchema` empty.
- **Clients:** MCP TypeScript SDK clients
- **Fix:** Pass `annotations` as a plain object (schemas go in `inputSchema`). When `MCP0010` reports a tool, `MCP0001` and `MCP0002` are suppressed.

The code `MCP0004` is not reported here; wire indentation in answers is the [`indent`](#indent) cause.

## List advice

| Rule                            | Reported when                                                                                                                    | Fix                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `list/no-instructions`          | `initialize` is present without `instructions` (lists without `initialize` are skipped).                                         | Add `instructions` stating what the server does and which tool to call first.    |
| `list/description-no-when`      | Description never says when to use the tool (such as "Use this when …").                                                         | Name the request or step the tool fits and adjacent tools.                       |
| `list/description-short`        | Description is under 40 characters (missing descriptions trigger `list/description-no-when`).                                    | State what it does, when to use it and not to, what it returns and limits.       |
| `list/description-shouts`       | Description contains `MUST`, `NEVER`, `ALWAYS`, `IMPORTANT` or `CRITICAL` in capitals.                                           | State the rule in plain case with the reason.                                    |
| `list/description-example`      | Description has an `Example:` line, code fence or `<tool>(`.                                                                     | Describe parameters in the schema using enums and formats.                       |
| `list/parameter-no-description` | Input property has no `description` or an empty one (lists names and count).                                                     | State meaning, format or unit, and omission behavior.                            |
| `list/too-many-tools`           | List has more than 30 tools.                                                                                                     | Merge overlapping tools or split the server by task.                             |
| `list/output-dotted-keys`       | Output schema has property names with dots.                                                                                      | Nest the object or rename keys without dots.                                     |
| `list/output-mixed-keys`        | Output schema mixes `snake_case`, `camelCase` and `kebab-case`.                                                                  | Use one style across output keys, matching inputs.                               |
| `list/output-open-object`       | Output object has no `properties`, `patternProperties` or typed `additionalProperties`.                                          | List properties or type map values with `additionalProperties`.                  |
| `list/concept-spellings`        | Two or more tools spell one input parameter differently (such as `orderId` and `order_id`).                                      | Use one spelling in every tool.                                                  |
| `browser/no-page`               | A request for `text/html` to the URL gets neither a redirect nor an HTML page (a 405 or 401 JSON error). Only URL checks run it. | Redirect browsers to the docs, or answer a short page that says what the URL is. |

## Answer causes

Causes read JSON text items (or `structuredContent` when no text is present); errors and non-JSON answers have none.

| Cause                                 | What it counts                                                                                                                              | Chars/token |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| [`constant-column`]{#constant-column} | In an array of 3+ objects, a field identical in every row (keeping first row only).                                                         | 2.2         |
| [`null`]{#null}                       | Empty values (`null`, `""`, `[]`, `{}`) with their key.                                                                                     | 2.2         |
| [`uuid`]{#uuid}                       | UUIDs when no listed tool takes an id back (`format: "uuid"`, UUID `pattern` or `id`/`*Id` property). Needs tools list.                     | 1.5         |
| [`color`]{#color}                     | CSS colors (hex, `rgb()`, `hsl()`).                                                                                                         | 2.2         |
| [`dotted-prefix`]{#dotted-prefix}     | Prefixes such as `order.customer.` shared by 2+ keys or appearing 3+ times (stripped, or nested on clash).                                  | 2.0         |
| [`decimals`]{#decimals}               | Numbers with >4 decimals, rounded to 2 decimals at `>= 1` or 3 significant digits below `1` (`0.123456` → `0.123`, `0.0123456` → `0.0123`). | 2.2         |
| [`midnight`]{#midnight}               | `T00:00:00` timestamps under a key where every timestamp is at midnight.                                                                    | 2.2         |
| [`indent`]{#indent}                   | Indentation and line breaks in pretty-printed JSON text.                                                                                    | 3.4         |

Each cause has `chars`, `tokens`, `count`, `share` and identifier-like `keys`. Causes measure independently so shares overlap; `removable` applies them in table order (`indent` last) and never exceeds the answer.

## Answer advice

| Rule                              | Reported when                                                                                                                                                                                                                                                | Fix                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `answer/raw-http-error`           | Passes through a backend HTTP failure (`Request failed with status code 500`, `[404] Not Found`, HTML/JSON error) with no next step (`status` holds HTTP code). Without `isError`, requires the failure to be all text; bare `[404]` alone does not trigger. | Catch the failure and explain in the tool's terms what to change, call first or retry.         |
| `answer/error-no-next-step`       | `isError: true` names no next step ("retry", "use", "valid values", "did you mean" or another listed tool).                                                                                                                                                  | Say what to do next: valid values, argument fix, prerequisite tool or retry.                   |
| `answer/text-structured-mismatch` | `structuredContent` holds keys absent from text (`pointer` targets a missing paging key such as `nextCursor` or `hasMore` first; `keys` are sorted).                                                                                                         | Put needed keys in text (paging keys first) or serialize `structuredContent` as text.          |
| `answer/list-details`             | Answer is over `10,000` tokens, >= half (excluding indentation) is fields over `200` chars on > half of a list of >= `10` rows (`keys` names fields, `count` rows).                                                                                          | Keep all rows, send long fields on the first few only, and document how to fetch one full row. |
