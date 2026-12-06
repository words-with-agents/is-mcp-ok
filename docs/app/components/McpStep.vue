<script setup lang="ts">
import { computed, ref, watch } from "vue";
import CopyIcon from "./CopyIcon.vue";
import {
  type McpRefusedCall,
  type McpSampleCall,
  type McpSamplePreview,
  mcpSessionPrompt,
  plural,
} from "../lib/mcp";
import { copied, copy } from "../lib/ui";

/**
  The step between the tools list and the report: each read-only tool with arguments drafted from its input schema,
  which the visitor edits, picks and has this tab call (`call`), or skips (`skip`) for a report without answers. While
  the host is still `reading` the tools, only the skip and the agent's prompt show. A visitor without a sign-in starts
  with every complete draft picked; with one, the calls would use their account, so none is.
*/
const props = defineProps<{
  url: string;
  reading?: boolean;
  preview?: McpSamplePreview[];
  refused?: McpRefusedCall[];
  signedIn?: boolean;
}>();
const emit = defineEmits<{ call: [calls: McpSampleCall[]]; skip: [] }>();

interface Draft {
  name: string;
  text: string;
  on: boolean;
  complete: boolean;
  review?: boolean;
}
const drafts = ref<Draft[]>([]);
watch(
  () => props.preview,
  (preview) => {
    drafts.value = (preview ?? []).map((call) => ({
      name: call.name,
      text: JSON.stringify(call.arguments, null, 2),
      on: call.complete !== false && !call.review && !props.signedIn,
      complete: call.complete !== false,
      review: call.review,
    }));
  },
  { immediate: true },
);

/** A draft's arguments, or why they can't be sent. */
function parse(draft: Draft): Record<string, unknown> | string {
  let value: unknown;
  try {
    value = JSON.parse(draft.text);
  } catch {
    return "Not JSON.";
  }
  return isArguments(value) ? value : "Arguments are a JSON object, such as {}.";
}
const isArguments = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const problem = (draft: Draft) => {
  const parsed = parse(draft);
  return typeof parsed === "string" ? parsed : undefined;
};
const picked = computed(() => drafts.value.filter((draft) => draft.on));
const ready = computed(() => picked.value.length > 0 && picked.value.every((d) => !problem(d)));
const rows = (text: string) => Math.min(8, text.split("\n").length);

function call() {
  const calls: McpSampleCall[] = [];
  for (const draft of picked.value) {
    const args = parse(draft);
    if (typeof args === "string") return;
    calls.push({ name: draft.name, arguments: args });
  }
  if (calls.length) emit("call", calls);
}

const prompt = computed(() => mcpSessionPrompt(props.url));
const notReadOnly = computed(() => (props.refused ?? []).map((r) => r.name));
</script>

<template>
  <section class="mc-step" aria-labelledby="mc-step-h">
    <h2 id="mc-step-h" class="px">Measure what the answers cost</h2>
    <p v-if="reading" class="mc-status">
      <span class="mc-sp" aria-hidden="true" />Reading the tools from this tab…
    </p>
    <form v-else @submit.prevent="call">
      <p class="mc-small">
        Pick the read-only tools this tab calls, once each, and edit the arguments to look like real
        use. Read-only is the server's claim, not a guarantee{{
          signedIn ? ", and the calls use your sign-in" : ""
        }}. The answers stay in this tab; nothing goes to ismcpok.dev.
      </p>
      <ul class="mc-calls">
        <li v-for="draft in drafts" :key="draft.name">
          <label>
            <input v-model="draft.on" type="checkbox" />
            <span class="mc-tn">{{ draft.name }}</span>
            <span v-if="!draft.complete" class="chip">fill in the nulls</span>
            <span v-else-if="draft.review" class="chip">check the suggested arguments</span>
          </label>
          <textarea
            v-model="draft.text"
            class="inp mc-args"
            :rows="rows(draft.text)"
            spellcheck="false"
            autocomplete="off"
            :aria-label="`Arguments for ${draft.name}`"
            :aria-invalid="problem(draft) ? 'true' : undefined"
          />
          <p v-if="draft.on && problem(draft)" class="mc-small mc-bad">{{ problem(draft) }}</p>
        </li>
      </ul>
      <details v-if="notReadOnly.length" class="mc-fold">
        <summary>
          {{ plural(notReadOnly.length, "tool") }} not marked read-only, never called
        </summary>
        <ul class="mc-tools">
          <li v-for="name in notReadOnly" :key="name">
            <span class="mc-tn">{{ name }}</span>
          </li>
        </ul>
      </details>
      <div class="mc-step-go">
        <button type="submit" data-slot="button" data-variant="solid" :disabled="!ready">
          Call {{ plural(picked.length, "tool") }} and show the report
        </button>
      </div>
    </form>
    <div class="mc-step-skip">
      <button type="button" data-slot="button" data-variant="ghost" @click="emit('skip')">
        Skip: report without answers
      </button>
      <span class="mc-small">Not recommended. The report then can't say what answers cost.</span>
    </div>
    <div class="mc-agent">
      <p class="mc-small">
        Or let your coding agent do it. It knows what the tools are for, so it picks realistic
        arguments, and it reaches servers this tab can't.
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
    </div>
  </section>
</template>
