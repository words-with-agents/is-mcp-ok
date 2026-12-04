<script setup lang="ts">
import CopyButton from "./CopyButton.vue";
import CopyIcon from "./CopyIcon.vue";
import { copied, copy } from "../lib/ui";

/**
  What the home shows under the form before any check: two parts of a report as small working examples, the questions
  people ask first, and the CLI step for CI. The examples are fixed: the fix is MCP0005 on an invented `run_query`, the
  token bars are DeepWiki's three tools as ismcpok.dev counted them, and the terminal is lines the CLI prints for a
  tools list whose `run_query` has `"required": true`, with the target shown as a URL's origin.
*/
const FIX_PROMPT =
  'Fix `run_query` in my MCP server. Its input schema has `"required": true`. Make `required` an array of property names valid in JSON Schema draft 2020-12 and draft-07 so Claude Code and VS Code keep the tool.';

const BUDGET = [
  { tool: "ask_wiki_question", name: 5, description: 45, input: 148, output: 46 },
  { tool: "read_wiki_structure", name: 5, description: 25, input: 82, output: 46 },
  { tool: "read_wiki_contents", name: 4, description: 19, input: 82, output: 46 },
].map((t) => ({ ...t, total: t.name + t.description + t.input + t.output }));
const MOST = Math.max(...BUDGET.map((t) => t.total));
const TOTAL = BUDGET.reduce((n, t) => n + t.total, 0);
const PARTS = ["description", "input", "output"] as const;

const STEP = `- name: Check MCP server
  run: >
    npx is-mcp-ok@0.1.1 https://mcp.example.com/mcp
    --header "Authorization: Bearer $MCP_TOKEN" --max-warnings 0
  env:
    MCP_TOKEN: \${{ secrets.MCP_TOKEN }}`;

const TERM = `$ npx is-mcp-ok@0.1.1 https://mcp.example.com/mcp --max-warnings 0
✖ 1 error, 1 info for https://mcp.example.com: 4 tools, 9 clients checked

error MCP0005  https://mcp.example.com  run_query: inputSchema left out or failing in Claude Code and VS Code
╰▶ fix: Make the input schema valid draft 2020-12, …
Error: Process completed with exit code 1.`;
</script>

<template>
  <div class="hm">
    <section class="w hm-sec" aria-labelledby="hm-get">
      <h2 id="hm-get" class="px">Why tools fail, plus Claude token cost</h2>
      <div class="hm-cards">
        <article class="hm-card">
          <div class="hm-stage">
            <p class="hm-prob">
              <span class="hm-code mono">MCP0005</span
              ><span>Claude Code and VS Code drop <code>run_query</code> with no error.</span>
            </p>
            <p class="hm-fix">
              Change <code>required</code> from <code>true</code> to an array of property names in
              the input schema.
            </p>
            <p class="mc-small">
              Source:
              <a
                href="https://code.claude.com/docs/en/mcp#tools-with-invalid-input-schemas"
                rel="noopener"
                >code.claude.com/docs/en/mcp</a
              >
            </p>
            <div>
              <button
                type="button"
                data-slot="button"
                data-variant="solid"
                :data-done="copied.key === FIX_PROMPT || undefined"
                @click="copy(FIX_PROMPT, 'Prompt copied, paste it into your agent')"
              >
                <CopyIcon :done="copied.key === FIX_PROMPT" />Copy prompt
              </button>
            </div>
          </div>
          <div class="hm-txt">
            <h3>Fixes backed by each client's rules</h3>
            <p>See which clients drop a tool, then copy a prompt for your coding agent.</p>
          </div>
        </article>
        <article class="hm-card">
          <div class="hm-stage">
            <ul
              class="hm-bud"
              role="img"
              :aria-label="`Claude tokens per tool for DeepWiki: ${BUDGET.map((t) => `${t.tool} ${t.total}`).join(', ')}, ${TOTAL} in all`"
            >
              <li v-for="t in BUDGET" :key="t.tool">
                <div class="hm-row mono">
                  <span>{{ t.tool }}</span><span class="num">{{ t.total }}</span>
                </div>
                <div class="hm-seg" :style="{ '--w': `${(t.total / MOST) * 100}%` }">
                  <i :style="{ '--f': t.name }" />
                  <i v-for="p in PARTS" :key="p" :data-part="p" :style="{ '--f': t[p] }" />
                </div>
              </li>
            </ul>
            <p class="hm-key mono">
              <span v-for="p in PARTS" :key="p" :data-part="p">{{ p }}</span>
            </p>
            <p class="hm-tot mono">
              <span>DeepWiki, 3 tools</span><span class="num">{{ TOTAL }} Claude tokens</span>
            </p>
          </div>
          <div class="hm-txt">
            <h3>Context cost before the first message</h3>
            <p>Every tool's name, description and schemas go to the model on each conversation.</p>
          </div>
        </article>
      </div>
    </section>

    <section class="w hm-sec" aria-labelledby="hm-faq">
      <h2 id="hm-faq" class="px">Questions</h2>
      <div class="hm-faq">
        <details open>
          <summary>Why would a client drop a spec-valid tool?</summary>
          <p>
            Each client adds its own rules. When a tool fails them, the client can drop it with no
            error.
          </p>
        </details>
        <details>
          <summary>Does it call my tools?</summary>
          <p>
            No. It reads <code>tools/list</code> once. Optional sample calls run from your tab,
            read-only tools only.
          </p>
        </details>
        <details>
          <summary>Does it work with sign-in?</summary>
          <p>
            Yes. The token stays in your tab. Or run <code>npx is-mcp-ok &lt;url&gt; --login</code>.
          </p>
        </details>
        <details>
          <summary>What about local or stdio?</summary>
          <p>Save <code>tools/list</code> as JSON and run <code>npx is-mcp-ok tools.json</code>.</p>
        </details>
      </div>
    </section>

    <section class="w hm-sec" aria-labelledby="hm-ci">
      <h2 id="hm-ci" class="px">Fail CI before clients drop a tool</h2>
      <p class="hm-sub">
        The CLI needs no GitHub Action and exits 1 on failure in any Node.js 22.12+ CI.
      </p>
      <div class="hm-step">
        <div class="hm-bar mono">
          <span>.github/workflows/checks.yml</span>
          <CopyButton :text="STEP" label="Copy the CI step" />
        </div>
        <pre class="mono">{{ STEP }}</pre>
      </div>
      <pre class="hm-term mono" aria-label="What the step prints when the check fails">{{
        TERM
      }}</pre>
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a class="hm-more" href="/docs/guide/ci">Read the CI guide →</a>
    </section>

    <footer class="w hm-foot">
      <!-- doctor-disable-next-line nuxt/routing/prefer-nuxtlink -- Mcp.vue renders without Nuxt in test/ui, so it has no NuxtLink -->
      <a href="/docs">Docs</a>
      <a href="https://github.com/words-with-agents/is-mcp-ok">GitHub</a>
      <span>MIT</span>
      <span class="grow" />
      <a href="https://github.com/words-with-agents">By Words With Agents</a>
    </footer>
  </div>
</template>
