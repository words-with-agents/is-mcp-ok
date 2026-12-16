---
title: Diagnostic Codes and rules
description: Each Diagnostic Code, advice rule and answer cause an is-mcp-ok report holds, what triggers it, and how to fix it.
navigation.order: 3
navigation.title: Codes and rules
icon: i-lucide-list-checks
---

Every finding in a report links here. A Diagnostic Code covers a `tools/list` problem in one or more clients; the advice rules and answer causes are is-mcp-ok's own, at `info`. [CLI](/docs/reference/cli#exit-codes) says which of them fail a run.

## Run in CI

See [Run in CI](/docs/guide/ci) for workflow examples and exit-code guidance.

## Diagnostic Codes

Severity reflects how serious and certain the reported problem is, not just what a client does. Tool exclusion or request failure can be a `warn` rather than an `error` when the failure is inferred. Use `--max-warnings 0` if you want either severity to fail CI.

### MCP0001

**Tools have no display title.** The tool has no non-empty string in `annotations.title`. Clients show the bare name instead. A top-level `title` isn't enough: Claude Code's transcript ignores it, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a title and flags tools without one. Add `title` to the tool's annotations.

### MCP0002

**Tools don't say whether they only read.** The Connectors Directory expects `readOnlyHint: true` for tools that only read or `destructiveHint: true` for tools that change or delete data. It warns if neither is `true`, including when both are `false`. ChatGPT separately asks users who select “Allow read-only tools” to confirm calls to tools without a boolean `readOnlyHint`. If the tool already declares `destructiveHint: true`, that prompt is expected. The ChatGPT finding alone is informational.

### MCP0003

**Tool names that clients reject.** The name is longer than 64 characters, or holds a character other than letters, digits, `_`, `-` and `.`. The Connectors Directory rejects it. Rename the tool.

### MCP0005

**Clients leave tools out.** A client leaves the tool or the whole server out, or the request fails, such as Claude Code with a schema that isn't valid draft 2020-12, or VS Code with one that isn't valid draft-07. This is the only code that is an `error`.

### MCP0006

**Clients cut long text.** A client cuts a description, the server's instructions, or the schema to a length limit. The message gives the measured length and the limit.

### MCP0007

**Clients rewrite names or schemas.** A client renames the tool, replaces an empty description, reads an `enum` as a string, or flattens the schema's root.

### MCP0008

**Clients drop schema rules.** A client drops a constraint a model can get wrong that no description states, shrinks a large schema, or deletes a root combinator. State the constraint in the property's description, or keep the schema small enough.

### MCP0009

**Clients shorten the server's instructions.** A client shows the model less of the server: no instructions under tool search, or fewer tools than the server sends.

### MCP0010

**Annotations aren't valid.** The tool's `annotations` are not an object, set `title` to something other than a string, set `readOnlyHint`, `destructiveHint`, `idempotentHint` or `openWorldHint` to something other than a boolean, or hold a serialized Zod schema (`_def`, `~standard`, `_zod`). The MCP TypeScript SDK's client rejects the whole `tools/list` response in the first two cases, which loses every tool on that page. A serialized schema is usually one passed where `server.tool()` expects annotations, and the tool then ships with an empty input schema. When MCP0010 reports a tool, MCP0001 and MCP0002 don't report its missing title and hints too.

MCP0004, indented JSON in tool output, needs the server's source, so is-mcp-ok doesn't report it as a code. In a recorded answer, the indentation seen on the wire is the [`indent`](#indent) cause.

## List advice

`advice` holds the `list/*` rules on `initialize` and `tools/list`. See [Budget](/docs/guide/budget#list-advice).

| Rule                            | Reported when                                                                                                                                                                                      | Fix                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `list/no-instructions`          | The list has an `initialize` result without `instructions`. A list without `initialize` isn't checked.                                                                                             | Add instructions: what the server is for, and which tool to call first.                           |
| `list/description-no-when`      | A tool's description never says when to use it, such as "Use this when …" or "call it before …".                                                                                                   | Name the request or step the tool fits, and the tool to call before or after it.                  |
| `list/description-short`        | A tool's description is under 40 characters: about one short clause, too little for what the tool does, when to use it and what it returns. A missing description is `list/description-no-when`'s. | Write a few sentences: what it does, when to use it and when not to, what it returns, its limits. |
| `list/description-shouts`       | A description has `MUST`, `NEVER`, `ALWAYS`, `IMPORTANT` or `CRITICAL` in capitals. Current models follow plain instructions closely, so the emphasis makes them over-apply the rule.              | State the rule once in plain case, with the reason.                                               |
| `list/description-example`      | A description has an example call: an `Example:` line, a code fence, or the tool's own name followed by `(`. The model copies examples literally.                                                  | Describe each parameter in its schema, and use enums or formats that carry the intent.            |
| `list/parameter-no-description` | An input property has no `description`, or an empty one. The advice lists the names and counts them.                                                                                               | Say what each parameter means, its format or unit, and what happens when it is left out.          |
| `list/too-many-tools`           | The list has more than 30 tools. Clients that load the full catalog up front spend tokens on all its schemas; clients with tool search can defer loading some schemas.                             | Merge overlapping tools, or split the server by task.                                             |
| `list/output-dotted-keys`       | The output schema has property names with dots, which read like paths into nested objects.                                                                                                         | Nest the object, or rename the keys without dots.                                                 |
| `list/output-mixed-keys`        | The output schema mixes key styles: snake_case, camelCase and kebab-case.                                                                                                                          | Spell every output key in one style, the one the input parameters use.                            |
| `list/output-open-object`       | The output schema has an object with no `properties`, no `patternProperties` and no typed `additionalProperties`.                                                                                  | List its properties, or type its values with `additionalProperties` when it is a map.             |
| `list/concept-spellings`        | Two or more tools spell one input parameter different ways, such as `orderId` and `order_id`.                                                                                                      | Give the parameter one spelling in every tool.                                                    |

## Answer causes

Each entry of `answers` has `causes`: what in the answer the model could do without. See [Answers](/docs/guide/answers). Causes are read from JSON: each text item that holds a JSON object or array, or the structured content when there is no text. An error answer, or one that isn't JSON, has none.

| Cause                                 | What it counts                                                                                                                                                                      | Tokens at |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| [`constant-column`]{#constant-column} | In an array of three or more objects, a field with the same value in every row. Removing it keeps the field in the first row only.                                                  | 2.2       |
| [`null`]{#null}                       | Every empty value of a field: `null`, `""`, `[]` and `{}`, with its key.                                                                                                            | 2.2       |
| [`uuid`]{#uuid}                       | Fields holding a UUID, or a list of them, when no listed tool takes an id back: no `format: "uuid"`, UUID `pattern` or property named like `id` or `orderId`. Needs the tools list. | 1.5       |
| [`color`]{#color}                     | Fields holding a CSS color: hex, `rgb()` or `hsl()`.                                                                                                                                | 2.2       |
| [`dotted-prefix`]{#dotted-prefix}     | Key prefixes such as `order.customer.` that two or more keys share, or that appear three or more times. Removing one strips it, or nests its keys under it when names would clash.  | 2.0       |
| [`decimals`]{#decimals}               | Numbers with more than four decimals, rounded to two, or to two significant digits below 1.                                                                                         | 2.2       |
| [`midnight`]{#midnight}               | Timestamps at `T00:00:00` under a key where every timestamp is at midnight, so the key could hold dates.                                                                            | 2.2       |
| [`indent`]{#indent}                   | Indentation and line breaks in pretty-printed JSON text: what each item loses when sent compact. MCP0004 on the wire.                                                               | 3.4       |

Each cause has its `chars`, `tokens`, `count` (how many places), `share` of the answer's tokens and, when each place is identifier-like, the `keys` it appears under. Each cause is measured on its own against the whole answer, so causes overlap and their shares don't add up. `removable` applies every cause in sequence, in the order above with `indent` last, and measures what that removes together. It is never the sum of the causes, and never more than the answer.

## Answer advice

Each answer's `advice` holds the `answer/*` rules:

| Rule                              | Reported when                                                                                                                                                                                                                                                                                                          | Fix                                                                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `answer/raw-http-error`           | The answer passes on an HTTP failure as the backend sent it, such as `Request failed with status code 500`, `[404] Not Found`, an HTML error page or a JSON error body, and names no next step. `status` holds the HTTP status when there is one.                                                                      | Catch the failed request in the tool and say what went wrong in the tool's terms: the argument to change, the tool to call first, or whether a retry helps.                                                  |
| `answer/error-no-next-step`       | An answer with `isError: true` names no next step: no word such as "retry", "use", "valid values" or "did you mean", and no other listed tool.                                                                                                                                                                         | Say what to do next: the valid values, the argument to change, the tool to call first, or whether a retry helps.                                                                                             |
| `answer/text-structured-mismatch` | `structuredContent` holds keys the text leaves out, so a client that shows the model only the text loses them. Paging keys, such as `nextCursor` or `hasMore`, come first, since without them the model never learns there is more.                                                                                    | Put every key the model needs in the text too, paging keys first, or make the text the JSON of `structuredContent`.                                                                                          |
| `answer/list-details`             | The answer is over 10,000 tokens, and at least half of it, leaving out indentation, is fields longer than 200 characters that more than half the rows of one list carry, such as a search that returns every match's schema. The list has ten rows or more. `keys` names the fields and `count` is the number of rows. | Keep every row, but send the long fields only in the first few. Shorten them to one line or drop them in the rest, and say in the tool's description how to get a full row, such as by its exact name or id. |

An answer not marked `isError` counts as a raw HTTP error only when the failure is all its text.
A bracketed status like `[404]` is not enough on its own: it could be an ID in a successful answer.

## What a report holds

The `budget`, `advice` and `answers` sections hold counts, rule ids, JSON pointers into the tool or the answer, and key names that look like identifiers: at most 64 characters, not a UUID or a number. When any key in a group doesn't look like one, the report gives only its `count`. A report never holds a value from an answer, the arguments of a call, or the text of an error.
