<script setup lang="ts">
import { computed } from "vue";
import CopyIcon from "./CopyIcon.vue";
import { type McpRefusedCall, mcpSessionPrompt, refusalText, sampleFailureText } from "../lib/mcp";
import { copied, copy } from "../lib/ui";

/**
  The sample calls under the report: which tools were called, which weren't and why, and a way back to the step
  (`reopen`) when it has drafts to offer. When the tab couldn't reach the server (`failed`), or no call was made, the
  agent's prompt takes over: the agent records the session with its own client. It only renders what the host passes.
*/
const props = defineProps<{
  url: string;
  /** The tools whose answers are on the page. */
  sampled: string[];
  refused?: McpRefusedCall[];
  /** The step has drafts to offer again. */
  canReopen?: boolean;
  /** True while the host is calling. */
  sampling?: boolean;
  /** Why the tab couldn't read the tools or call them. */
  failed?: { reason: string; status?: number };
  /** No tool is marked read-only, so the step had nothing to offer. */
  noReadOnly?: boolean;
}>();
defineEmits<{ reopen: [] }>();

const called = computed(() => [...new Set(props.sampled)]);
const groups = computed(() => [
  { label: "Not called", calls: props.refused?.filter((r) => r.reason !== "failed") },
  { label: "Failed calls", calls: props.refused?.filter((r) => r.reason === "failed") },
]);
const prompt = computed(() => mcpSessionPrompt(props.url));
</script>

<template>
  <section class="mc-sec" aria-labelledby="mc-samples">
    <h3 id="mc-samples" class="mc-sh">Sample calls</h3>
    <p v-if="sampling" class="mc-status">
      <span class="mc-sp" aria-hidden="true" />Calling from this tab…
    </p>
    <p v-else-if="failed" class="mc-small">
      {{ called.length ? "Showing answers from the previous run." : "No tools were called." }}
      {{ sampleFailureText(failed) }}
    </p>
    <p v-else-if="noReadOnly" class="mc-none">No tool is marked read-only, so none is called.</p>
    <template v-if="called.length && !sampling">
      <p class="mc-who">Called</p>
      <ul class="mc-tools mc-called">
        <li v-for="name in called" :key="name">
          <span class="mc-tn">{{ name }}</span>
        </li>
      </ul>
    </template>
    <template v-for="group in groups" :key="group.label">
      <template v-if="group.calls?.length && !sampling">
        <p class="mc-who">{{ group.label }}</p>
        <ul class="mc-per">
          <li v-for="(r, i) in group.calls" :key="i">
            <span class="mc-tn">{{ r.name }}</span>
            <span>{{ refusalText(r) }}</span>
          </li>
        </ul>
      </template>
    </template>
    <div v-if="canReopen && !sampling">
      <button type="button" data-slot="button" data-size="sm" @click="$emit('reopen')">
        {{ called.length ? "Change the calls" : "Pick tools to call" }}
      </button>
    </div>
    <template
      v-if="!called.length && !sampling && !noReadOnly && (!canReopen || failed || refused?.length)"
    >
      <p class="mc-small">
        To measure answer costs, ask your agent to record a session with read-only tools.
      </p>
      <div>
        <button
          type="button"
          data-slot="button"
          :data-done="copied.key === prompt || undefined"
          @click="copy(prompt, 'Prompt copied, paste it into your agent')"
        >
          <CopyIcon :done="copied.key === prompt" />Copy prompt for your agent
        </button>
      </div>
    </template>
  </section>
</template>
