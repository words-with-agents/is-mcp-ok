<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the home page also renders in the standalone Vue SSR tests
import { ref } from "vue";
import CopyButton from "./CopyButton.vue";
import CopyIcon from "./CopyIcon.vue";
import McpDemo from "./McpDemo.vue";
import McpClientMark from "./McpClientMark.vue";
import McpViewIcon from "./McpViewIcon.vue";
import { mcpDocs } from "../lib/mcp";
import { copied, copy } from "../lib/ui";

const examples = [
  {
    tool: "run_query",
    title: "Find missing tools",
    code: "MCP0005",
    client: "claude-code",
    icon: "m167 52 8 8m0-8-8 8",
    prompt:
      'In the input schema for run_query, replace "required": true with "required": ["query"]. The query field is mandatory. Keep the other fields unchanged and verify the updated tools/list response with is-mcp-ok.',
  },
  {
    tool: "search.docs",
    title: "Keep tool names consistent",
    code: "MCP0007",
    client: "codex",
    icon: "M165 53h12l-3-3m3 9h-12l3 3",
    prompt:
      "Check that search_docs is available, then rename search.docs to search_docs in the MCP tool definition and update its references. Verify the name with is-mcp-ok.",
  },
  {
    tool: "list_orders",
    title: "Keep instructions visible",
    code: "MCP0006",
    client: "claude-code",
    icon: "M166 56h.1M171 56h.1M176 56h.1",
    prompt:
      "Check the description of list_orders and its input fields. Keep the tool description within 4,096 characters and each field description within 1,024. Put essential instructions first and verify the result with is-mcp-ok.",
  },
];

const command = "npx is-mcp-ok@0.3.3 tools.json --quiet";
const workflow = `- name: Check MCP tools
  run: >
    ${command}
    --summary "$GITHUB_STEP_SUMMARY"`;
const snippet = ref(workflow);
</script>

<template>
  <div>
    <section class="w hm-sec" aria-labelledby="hm-get">
      <h2 id="hm-get">Catch missing or renamed tools before your users do</h2>
      <p class="hm-intro">
        These three example tools use simulated data. Edit an argument to see results beside the
        diagnosis.
      </p>
      <McpDemo />
      <div class="hm-cards">
        <article class="hm-card" v-for="example in examples" :key="example.code">
          <div class="hm-stage" aria-hidden="true">
            <div class="hm-map" :data-code="example.code">
              <svg
                class="wire"
                viewBox="0 0 324 112"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M115 56H159" />
                <path
                  class="branches"
                  d="M183 56H194C230 56 221 24 257 24H284M194 56C230 56 221 88 257 88H284"
                />
                <circle cx="171" cy="56" r="12" fill="currentColor" fill-opacity=".08" />
                <path
                  :d="example.icon"
                  :stroke-width="example.code === 'MCP0006' ? 3 : undefined"
                />
              </svg>
              <span class="tool"><McpViewIcon name="tools" />{{ example.tool }}</span>
              <span class="client"
                ><McpClientMark :id="example.client" :label="example.client"
              /></span>
              <span class="client"><McpClientMark id="vscode" label="VS Code" /></span>
            </div>
          </div>
          <div class="hm-txt">
            <h3>{{ example.title }}</h3>
            <p v-if="example.code === 'MCP0005'">
              Spot invalid input schemas. Claude Code and VS Code skip <code>run_query</code> when
              <code>required</code> is a boolean instead of a list.
            </p>
            <p v-else-if="example.code === 'MCP0007'">
              See which names change on the way to the model. Codex and VS Code both turn
              <code>search.docs</code> into <code>search_docs</code>.
            </p>
            <p v-else>
              Check description limits. Claude Code keeps 4,096 characters for tools loaded up
              front. With GPT‑4, VS Code cuts field descriptions at 1,024.
            </p>
            <div class="actions">
              <button
                type="button"
                data-slot="button"
                data-variant="solid"
                :aria-label="`Copy prompt for ${example.tool}`"
                :data-done="copied.key === example.prompt || undefined"
                @click="copy(example.prompt, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === example.prompt" />Copy prompt
              </button>
              <a class="mono" :href="mcpDocs(example.code)" target="_blank" rel="noopener"
                >{{ example.code }} ↗</a
              >
            </div>
          </div>
        </article>
      </div>
    </section>
    <section class="w hm-sec" aria-labelledby="hm-faq">
      <h2 id="hm-faq">Common questions</h2>
      <div class="hm-faq">
        <details open>
          <summary>Which clients do you check?</summary>
          <p>
            We check your tool list against rules for Claude Code, Claude, Anthropic’s Connectors
            Directory, ChatGPT, Codex, Cursor, VS Code, Gemini CLI and Copilot Studio. The report
            links to the docs or source code behind each rule. We don’t launch the clients.
          </p>
        </details>
        <details>
          <summary>When and where do my tools run?</summary>
          <p>
            Check inspects all tool definitions and runs nothing. With <strong>Try tools</strong>,
            you can edit suggested arguments, choose any or all tools marked read-only, and confirm
            to run them in your browser. No tool runs automatically, and our server never calls your
            tools.
          </p>
        </details>
        <details>
          <summary>What if my server requires sign-in?</summary>
          <p>
            Paste the URL as usual. Before you sign in, you’ll see whether your browser or
            ismcpok.dev will fetch the tool list. From the CLI, run
            <code>npx is-mcp-ok@latest &lt;url&gt; --login</code>.
          </p>
        </details>
        <details>
          <summary>Can I check a local or stdio server?</summary>
          <p>
            Yes. Save the <code>tools/list</code> response as <code>tools.json</code>, then run
            <code>npx is-mcp-ok@latest tools.json</code> locally.
          </p>
        </details>
      </div>
    </section>
    <section class="w hm-sec" aria-labelledby="hm-ci">
      <h2 id="hm-ci">Catch missing tools before you merge</h2>
      <p class="hm-sub">
        Save the <code>tools/list</code> response as <code>tools.json</code>. Check it locally or
        fail a pull request when a client would skip a tool.
      </p>

      <div class="hm-step">
        <div class="hm-bar">
          <div role="radiogroup" aria-label="Run the check in">
            <label
              ><input v-model="snippet" type="radio" name="env" :value="workflow" />GitHub
              Actions</label
            >
            <label
              ><input v-model="snippet" type="radio" name="env" :value="command" />Terminal</label
            >
          </div>
          <CopyButton :text="snippet" label="Copy command or workflow step" />
        </div>
        <pre class="mono">{{ snippet }}</pre>
      </div>
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- the home also renders outside Nuxt in the UI tests -->
      <a class="hm-more" href="/docs/guide/ci">Set up the check in CI →</a>
    </section>
  </div>
</template>
