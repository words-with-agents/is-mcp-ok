<h1><img src="https://raw.githubusercontent.com/words-with-agents/is-mcp-ok/main/docs/public/logo.svg" alt="" height="28"> is-mcp-ok</h1>

<!-- automd:comark-badges packages=is-mcp-ok -->

[![npm version](https://comark-ui.onmax.me/badge.svg?source=npm-version&package=is-mcp-ok&label=is-mcp-ok&icon=npm)](https://www.npmjs.com/package/is-mcp-ok)
[![npm downloads](https://comark-ui.onmax.me/badge.svg?source=npm-downloads&package=is-mcp-ok&period=month&icon=npm)](https://www.npmjs.com/package/is-mcp-ok)
[![CI](https://comark-ui.onmax.me/badge.svg?source=github-actions&repository=words-with-agents%2Fis-mcp-ok&workflow=ci.yml&icon=github)](https://github.com/words-with-agents/is-mcp-ok/actions/workflows/ci.yml)
[![license: MIT](https://comark-ui.onmax.me/badge.svg?label=license&value=MIT)](./LICENSE)

<!-- /automd -->

[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=ismcpok.dev)](https://ismcpok.dev/docs)

is-mcp-ok checks an MCP server's `tools/list` against what each MCP client does with it. Claude Code, Claude, Anthropic's Connectors Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio each drop, cut or rewrite different things, and the server never hears about it. is-mcp-ok lists what each one does, worst first, with the fix. It also reports what the list costs in Claude tokens, and, from a recorded session or sample calls, what each answer costs.

[Check a server](https://ismcpok.dev) · [Docs](https://ismcpok.dev/docs) · [Installation](https://ismcpok.dev/docs/guide/installation)

## Check a server

With Node.js 22.12 or later:

```sh
npx is-mcp-ok@latest https://mcp.example.com/mcp          # read a running server over Streamable HTTP
npx is-mcp-ok@latest https://mcp.example.com/mcp --login  # sign in with OAuth first
npx is-mcp-ok@latest tools.json                           # check a saved tools/list or session
npx is-mcp-ok@latest result.json --tool search_orders --tools tools.json
```

The last line checks one `tools/call` result against `tools.json`; pass `-` to read from stdin. See [Check answers](https://ismcpok.dev/docs/guide/answers#check-one-result).

Each finding names its code, its tool and its fix:

```txt
warn  MCP0001  tools.json  ask_wiki_question: no annotations.title; add title: "Ask Wiki Question"
├▶ why: MCP tool "ask_wiki_question" of MCP server "DeepWiki" has no non-empty string in `annotations.title` in its tools/list entry. It has a top-level title "Ask Wiki Question", which some client surfaces ignore: Claude Code's transcript, for example, shows the bare name `ask_wiki_question`, and clients on the 2025-03-26 revision know only `annotations.title`. Anthropic's Connectors Directory review asks every tool for a `title` and hint annotations, and its portal flags tools missing them; it has flagged tools that set only the top-level `title`.
╰▶ fix: Add `title: "Ask Wiki Question"` to the tool's annotations.
```

It exits `1` on a list error or an answer's client warning, so it can fail CI; `--max-warnings 0` fails on list warnings too. Headers and tokens are never printed, and the output names only the server's origin.

To check what a server's answers cost, have your coding agent record a session by pasting this into it: `Read https://ismcpok.dev/mcp-session.md and follow it to measure what the answers of the MCP server at <url> cost in tokens.` The page tells it to call only read-only tools, record the session, and give you a link to the report on ismcpok.dev or the report itself.

## In your tests

The same checks run in Node, the browser and a Cloudflare Worker:

```ts
import { checkMcpToolList, fetchMcpToolList, mcpDocsUrl } from "is-mcp-ok";

const list = await fetchMcpToolList("https://mcp.example.com/mcp");
for (const d of checkMcpToolList(list)) console.log(d.code, d.severity, mcpDocsUrl(d.code));
```

## Inspect a server in Vite DevTools

If your Vite app serves MCP over Streamable HTTP, install the plugin and point it at that path.

```sh
npm install -D is-mcp-ok @vitejs/devtools
```

```ts
// vite.config.ts
import { DevTools } from "@vitejs/devtools";
import { mcpInspector } from "is-mcp-ok/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [DevTools(), mcpInspector({ endpoint: "/mcp" })],
});
```

Open **MCP client** in the Vite DevTools dock. You can inspect every tool and run those marked with `readOnlyHint: true`. Run a read-only tool, then open **Doctor** to check the list and the result without running the tool again. Switch connections to inspect Vite DevTools' own MCP server when it advertises one.

Use a path on the app's origin, including any base path, without a query or fragment. The app connection uses your app session. The DevTools connection sends no cookies. For a server that requires a bearer token, open **Server** and check the URL. If you already have access to public tools, select **Reconnect with a token**. Each connection keeps its own token in memory. Token entry requires HTTPS or localhost. If your server restarts and ends its session, the client starts a new one and keeps your inputs. Reconnecting never repeats a tool call, so press **Run tool** again.

The panel ships with Vue and loads only in development. Try the [vanilla Vite example](examples/vite-devtools) with a tool, a prompt, a resource and a skill.

## Embed the Vue console

With Vue 3.5, show the same report as ismcpok.dev from a tools list you already have.

```vue
<script setup lang="ts">
import { mcpReport, normalizeToolList } from "is-mcp-ok";
import { McpClient } from "is-mcp-ok/console";
import "is-mcp-ok/console.css";

const report = mcpReport(
  normalizeToolList({ tools: [{ name: "search", inputSchema: { type: "object" } }] }),
);
</script>

<template>
  <McpClient :report="report" />
</template>
```

With a report, the client opens **Doctor**. Switch to **Tools** to filter tools, see their cost and jump to a finding. This mode needs no connection. To check a client-specific server alias, pass `{ serverName }` as the second argument to `mcpReport`.

For a live connection, pass `<McpClient :client="adapter" />`. The [Vite DevTools adapter](docs/app/lib/inspector.ts) implements `McpClientAdapter` over Streamable HTTP. Import the same stylesheet in each host.

- Supply `connections` and `list({ id, kind }, signal)`. Each list returns all items of that kind. The navigation groups the supported lists by account. Opening a skill reads its `skill://` entry file. Listen to `@catalog` for searchable items and call an entry’s `select()` when the user chooses it. Pass `loading` while connecting to reserve space for navigation.
- Add `call`, `prompt` or `read` to enable the matching actions. Each method receives an input and an abort signal. The host checks permissions and keeps credentials private. Doctor lists the problems beside the fix you picked and narrows both to one client or tool. Token cost estimates input size and the latest output for each tool in this session. Neither view calls a tool.
- Use `v-model:connection`, `v-model:view` and `v-model:selected` to keep state in your router. Pass `servers` and handle `@connect` to offer account setup. Use `railActions` for account controls and `server`, `arguments` and `error` for custom views. The `result` slot receives the outcome and a `code` component for the Formatted tab. A resource that holds a JSON list of objects skips the slot and shows searchable entries. The client supplies JSON and Request tabs. Use `serverActions` to add controls below the server URL and keep the shared details.

The smaller components remain available inside a `<div class="ismcpok">`. Use `McpConsole` for the report alone, `McpExplorer` for a searchable item list and `McpAnswers` for the cost and findings of a tool response. The checker and CLI work without Vue.

For the same light and dark logo as the site and Vite DevTools, import `is-mcp-ok/logo.svg`.

## Repository

`src` is the `is-mcp-ok` package on npm, with the CLI in `src/cli`. `docs` is ismcpok.dev: the check page at `/`, its API and fixture servers, and the docs at `/docs`. `SPEC.md` describes how the parts fit, and `AGENTS.md` lists the rules a change must keep.

It started as part of [loadsheet](https://github.com/words-with-agents/loadsheet).

## License

MIT
