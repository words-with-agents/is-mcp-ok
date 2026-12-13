<script setup lang="ts">
import { computed } from "vue";
import McpList from "./McpList.vue";
import { fmt } from "../lib/format";
import {
  type McpCheckAnswer,
  adviceTitle,
  adviceWhere,
  causeTitle,
  mcpMd,
  percent,
  placesOf,
  plural,
} from "../lib/mcp";
const props = defineProps<{ answers: McpCheckAnswer[]; labels: Record<string, string> }>();

const total = computed(() => props.answers.reduce((n, a) => n + a.tokens, 0));
const savings = computed(() => props.answers.reduce((n, a) => n + a.removable.tokens, 0));
const rows = computed(() =>
  [...props.answers].sort((a, b) => b.removable.tokens - a.removable.tokens),
);
const causes = (a: McpCheckAnswer) => [...a.causes].sort((x, y) => y.tokens - x.tokens);
</script>

<template>
  <section class="mc-sec" aria-labelledby="mc-answers">
    <h3 id="mc-answers" class="mc-sh">
      {{ plural(answers.length, "answer") }} · ~{{ fmt(total) }} tokens
      <span class="mc-saving">~{{ fmt(savings) }} removable</span>
    </h3>
    <div class="mc-list">
      <p class="mc-caption">Removable tokens / total</p>
      <McpList v-slot="{ shown, extraRef }" :items="rows">
        <details v-for="(a, index) in shown" :key="a.call" name="answer">
          <summary :ref="extraRef(index)">
            <span class="mc-tn">{{ a.tool }}</span>
            <span v-if="a.isError" class="s-error">error</span>
            <span class="mc-amount"
              >{{ fmt(a.removable.tokens) }} <span>of {{ fmt(a.tokens) }}</span></span
            >
          </summary>
          <div class="mc-breakdown">
            <p>
              Call {{ a.call + 1 }} · {{ percent(a.removable.share) }} removable.
              <template v-if="a.causes.length > 1">Causes can overlap.</template>
            </p>
            <p v-for="c in causes(a)" :key="c.cause">
              {{ causeTitle(c.cause) }}
              <template v-if="c.keys?.length">
                <code v-for="k in c.keys" :key="k" class="mc-key">{{ k }}</code>
              </template>
              <span v-else class="mc-where">{{ placesOf(c.count) }}</span>
              · {{ fmt(c.tokens) }} tokens ({{ percent(c.share) }})
            </p>
            <div v-if="a.advice.length || a.clientFindings.length" class="mc-anote">
              <ul>
                <li v-for="(x, i) in a.advice" :key="`a${i}`">
                  <i class="mc-dot s-info" />
                  <span>
                    <b>{{ adviceTitle(x.rule) }}</b>
                    <span v-html="mcpMd(x.message)" />
                    <code v-for="k in x.keys ?? []" :key="k" class="mc-key">{{ k }}</code>
                    <span v-if="adviceWhere(x)" class="mc-where">{{ adviceWhere(x) }}</span>
                    <span class="mc-own" v-html="mcpMd(x.fix)" />
                  </span>
                </li>
                <li v-for="(f, i) in a.clientFindings" :key="`f${i}`">
                  <i class="mc-dot" :class="`s-${f.severity}`" />
                  <span
                    ><b>{{ labels[f.client] ?? f.client }}</b>
                    <span v-html="mcpMd(f.message)" />
                    <a v-if="f.source?.url" :href="f.source.url" target="_blank" rel="noopener"
                      >Source</a
                    ></span
                  >
                </li>
              </ul>
            </div>
          </div>
        </details>
      </McpList>
    </div>
  </section>
</template>
