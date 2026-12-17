---
title: Run in CI
description: Run is-mcp-ok in CI to fail pull requests on broken tools or token growth and publish Markdown summaries and annotations.
navigation.order: 7
navigation.group: Automate
icon: i-lucide-workflow
---

There is no GitHub Action to install. Add a CLI step in any CI with Node.js 22.12 or later. Run `pnpm exec is-mcp-ok` from a dev dependency so your lockfile pins the version, or pin `npx is-mcp-ok@0.3.3` so new releases never change results unexpectedly.

| Your server                   | Pass to the CLI                                      |
| ----------------------------- | ---------------------------------------------------- |
| Started by the job            | [Local URL](#check-a-server-the-job-starts)          |
| Deployed (preview or staging) | [URL with a secret token](#check-a-deployed-server)  |
| Stdio or unreachable          | [Saved list](/docs/guide/servers#check-a-saved-list) |

See [What fails a run](/docs/guide#what-fails-a-run) for `--max-warnings 0` and [Exit codes](/docs/reference/cli#exit-codes) for the exit codes.

## Check a server the job starts

Start the server, wait until it answers, then check it:

```yaml [.github/workflows/checks.yml]
- run: pnpm install --frozen-lockfile
- name: Check the MCP server
  run: |
    nohup pnpm dev --port 3000 > dev.log 2>&1 &
    for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000/ && break; sleep 1; done
    pnpm exec is-mcp-ok http://localhost:3000/mcp --max-warnings 0
```

## Check a deployed server

Pass the token from a secret. It goes only to the server and is never printed:

```yaml [.github/workflows/checks.yml]
- name: Check the staging MCP server
  run: |
    pnpm exec is-mcp-ok https://staging.example.com/mcp --header "Authorization: Bearer $MCP_TOKEN" --max-warnings 0
  env:
    MCP_TOKEN: ${{ secrets.MCP_TOKEN }}
```

## Fail when the tools list grows

Commit a [baseline](/docs/guide/budget#save-a-baseline) with `--save mcp-tools.json`, then compare pull requests against it. This works in forks without a token:

```yaml [.github/workflows/checks.yml]
- name: Check the MCP server
  run: pnpm exec is-mcp-ok http://localhost:3000/mcp --baseline mcp-tools.json --max-increase 5%
```

To accept growth, re-run `--save` and commit `mcp-tools.json`. To compare with production instead, save production first:

```yaml [.github/workflows/checks.yml]
- run: pnpm exec is-mcp-ok https://example.com/mcp --save base.json
- run: pnpm exec is-mcp-ok http://localhost:3000/mcp --baseline base.json --max-increase 5%
```

## Publish summaries and annotations

A summary is the Markdown report `--summary <file>` appends to a file. It holds the verdict, a findings table linking each code, the budget and any baseline diff, never headers, tokens or URL paths. Tables cap at 50 rows and cells at 512 characters. On a pre-report failure, it appends a failure heading and keeps the original exit code.

Pass `$GITHUB_STEP_SUMMARY` for the GitHub summary page:

```yaml [.github/workflows/checks.yml]
- name: Check the MCP server
  run: pnpm exec is-mcp-ok http://localhost:3000/mcp --baseline mcp-tools.json --max-increase 5% --summary "$GITHUB_STEP_SUMMARY"
```

<!-- prettier-ignore -->
```md [step-summary.md]
### ❌ is-mcp-ok failed

6 warnings, 1 info for MCP server DeepWiki 4.0.2 at http://localhost:3000: 3 tools, 9 clients checked, budget +244 Claude tokens (+12.6%), over --max-increase 5%

|  | Code | Finding |
| --- | --- | --- |
| warn | [MCP0001](https://ismcpok.dev/docs/reference/mcp#mcp0001) | ask_wiki_question: no annotations.title; add title: "Ask Wiki Question" |
| warn | [MCP0001](https://ismcpok.dev/docs/reference/mcp#mcp0001) | read_wiki_contents: no annotations.title; add title: "Read Wiki Contents" |
| warn | [MCP0001](https://ismcpok.dev/docs/reference/mcp#mcp0001) | read_wiki_structure: no annotations.title; add title: "Read Wiki Structure" |
| warn | [MCP0002](https://ismcpok.dev/docs/reference/mcp#mcp0002) | ask_wiki_question: neither readOnlyHint nor destructiveHint is true |
| warn | [MCP0002](https://ismcpok.dev/docs/reference/mcp#mcp0002) | read_wiki_contents: neither readOnlyHint nor destructiveHint is true |
| warn | [MCP0002](https://ismcpok.dev/docs/reference/mcp#mcp0002) | read_wiki_structure: neither readOnlyHint nor destructiveHint is true |
| info | `list/description-no-when` | ask_wiki_question, read_wiki_contents, read_wiki_structure: The description never says when to use the tool. |

**Budget:** 2174 Claude tokens before any call: 553 for the tools list, 1621 for the instructions.

**Budget vs `mcp-tools.json`:** 1930 → 2174, +244 Claude tokens (+12.6%)

|  | Before | After | Change |
| --- | --: | --: | --: |
| ask_wiki_question (new) | – | 244 | +244 |

2 tools unchanged.
```

With `GITHUB_ACTIONS=true`, the `text` output of a file check also prints one annotation per warning or error on stderr, at most 10 of each. A URL check prints none:

```sh
GITHUB_ACTIONS=true CI=true npx is-mcp-ok tools.json --quiet
```

<!-- prettier-ignore -->
```text [Stderr]
::warning title=MCP0001,file=tools.json::ask_wiki_question: no annotations.title; add title: "Ask Wiki Question"%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0001
::warning title=MCP0001,file=tools.json::read_wiki_contents: no annotations.title; add title: "Read Wiki Contents"%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0001
::warning title=MCP0001,file=tools.json::read_wiki_structure: no annotations.title; add title: "Read Wiki Structure"%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0001
::warning title=MCP0002,file=tools.json::ask_wiki_question: neither readOnlyHint nor destructiveHint is true%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0002
::warning title=MCP0002,file=tools.json::read_wiki_contents: neither readOnlyHint nor destructiveHint is true%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0002
::warning title=MCP0002,file=tools.json::read_wiki_structure: neither readOnlyHint nor destructiveHint is true%0Ahttps://ismcpok.dev/docs/reference/mcp#mcp0002
```

::collapsible{name="Post the summary as a pull request comment"}

Write the summary to a temp file and post it with [marocchino/sticky-pull-request-comment](https://github.com/marocchino/sticky-pull-request-comment) (pin `@v2` to a commit SHA in your workflow). `!cancelled()` posts after a failed check if a summary exists. Fork pull requests lack `pull-requests: write`, so `$GITHUB_STEP_SUMMARY` works everywhere.

```yaml [.github/workflows/checks.yml]
permissions:
  contents: read
  pull-requests: write
steps:
  - name: Check the MCP server
    id: mcp-check
    run: |
      summary=$(mktemp "$RUNNER_TEMP/is-mcp-ok.XXXXXX")
      status=0
      pnpm exec is-mcp-ok http://localhost:3000/mcp --baseline mcp-tools.json --max-increase 5% --summary "$summary" || status=$?
      if [ -s "$summary" ]; then
        printf 'summary=%s\n' "$summary" >> "$GITHUB_OUTPUT"
      fi
      exit "$status"
  - if: ${{ !cancelled() && github.event_name == 'pull_request' && steps.mcp-check.outputs.summary != '' }}
    uses: marocchino/sticky-pull-request-comment@v2
    with:
      header: is-mcp-ok
      path: ${{ steps.mcp-check.outputs.summary }}
```

::

## Next

- [Set a token budget](/docs/guide/budget), baseline format and rounding rules.
- [Check tools in your tests](/docs/guide/testing), assert client limits in Vitest.
- [CLI](/docs/reference/cli), every flag and exit code.
