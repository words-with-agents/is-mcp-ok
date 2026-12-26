<script setup lang="ts">
import { computed, ref, watch } from "vue";
import CopyIcon from "./CopyIcon.vue";
import McpList from "./McpList.vue";
import {
  type McpRefusedCall,
  type McpSampleCall,
  type McpSamplePreview,
  mcpSessionPrompt,
  plural,
} from "../lib/mcp";
import { copied, copy } from "../lib/ui";

/**
  The sample picker: each read-only tool with arguments drafted from its input schema,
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
  /** Cached parse result so typing in one draft never re-parses every other tool's textarea. */
  parsed: Record<string, unknown> | undefined;
  problem: string | undefined;
  rows: number;
}
const isArguments = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function parseText(text: string): { parsed?: Record<string, unknown>; problem?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: "Not JSON." };
  }
  return isArguments(value)
    ? { parsed: value }
    : { problem: "Arguments are a JSON object, such as {}." };
}

function countRows(text: string): number {
  let lines = 1;
  for (let i = 0; i < text.length && lines < 8; i++) if (text.charCodeAt(i) === 10) lines++;
  return lines;
}

const drafts = ref<Draft[]>([]);
const showNotReadOnly = ref(false);
watch(
  () => props.preview,
  (preview) => {
    drafts.value = (preview ?? []).map((call) => {
      const text = JSON.stringify(call.arguments, null, 2);
      const valid = isArguments(call.arguments);
      return {
        name: call.name,
        text,
        on: call.complete !== false && !call.review && !props.signedIn,
        complete: call.complete !== false,
        review: call.review,
        parsed: valid ? call.arguments : undefined,
        problem: valid ? undefined : "Arguments are a JSON object, such as {}.",
        rows: countRows(text),
      };
    });
  },
  { immediate: true },
);

function edit(draft: Draft, text: string) {
  draft.text = text;
  draft.rows = countRows(text);
  const { parsed, problem } = parseText(text);
  draft.parsed = parsed;
  draft.problem = problem;
}

const picked = computed(() => drafts.value.filter((draft) => draft.on));
const ready = computed(() => picked.value.length > 0 && picked.value.every((d) => !d.problem));

function clearSelection() {
  for (const draft of picked.value) draft.on = false;
}

function call() {
  const calls: McpSampleCall[] = [];
  for (const draft of picked.value) {
    if (!draft.parsed) return;
    calls.push({ name: draft.name, arguments: draft.parsed });
  }
  if (calls.length) emit("call", calls);
}

const prompt = computed(() => mcpSessionPrompt(props.url));
const notReadOnly = computed(() => (props.refused ?? []).map((r) => r.name));
</script>

<template>
  <section class="mc-step" aria-labelledby="mc-step-h">
    <h2 id="mc-step-h">Measure what the answers cost</h2>
    <p>Choose tools to call once each and edit their arguments. The answers stay in this tab.</p>
    <div class="mc-step-skip">
      <button type="button" data-slot="button" data-variant="soft" @click="emit('skip')">
        Back to report
      </button>
      <button
        type="button"
        data-slot="button"
        data-variant="ghost"
        :data-done="copied.key === prompt || undefined"
        @click="copy(prompt, 'Prompt copied, paste it into your agent')"
      >
        <CopyIcon :done="copied.key === prompt" />Copy prompt for your agent
      </button>
    </div>
    <p v-if="reading" class="mc-status">
      <span class="mc-sp" aria-hidden="true" />Reading the tools from this tab…
    </p>
    <form v-else @submit.prevent="call">
      <p class="mc-small">
        Only run tools you trust. The server's read-only label can be wrong.
        <span v-if="signedIn">These calls use your sign-in.</span>
      </p>
      <McpList v-slot="{ shown, extraRef }" :items="drafts" :limit="20">
        <ul class="mc-calls">
          <li v-for="(draft, index) in shown" :key="draft.name">
            <label>
              <input :ref="extraRef(index)" v-model="draft.on" type="checkbox" />
              <span class="mc-tn">{{ draft.name }}</span>
              <span v-if="!draft.complete" class="chip">fill in the nulls</span>
              <span v-else-if="draft.review" class="chip">check the suggested arguments</span>
            </label>
            <textarea
              :value="draft.text"
              class="inp mc-args"
              :rows="draft.rows"
              spellcheck="false"
              autocomplete="off"
              :aria-label="`Arguments for ${draft.name}`"
              :aria-invalid="draft.problem ? 'true' : undefined"
              @input="edit(draft, ($event.target as HTMLTextAreaElement).value)"
            />
            <p v-if="draft.on && draft.problem" class="mc-small mc-bad">{{ draft.problem }}</p>
          </li>
        </ul>
      </McpList>
      <details
        v-if="notReadOnly.length"
        class="mc-fold"
        @toggle="showNotReadOnly = ($event.target as HTMLDetailsElement).open"
      >
        <summary>
          {{ plural(notReadOnly.length, "tool") }} not marked read-only, never called
        </summary>
        <ul v-if="showNotReadOnly" class="mc-tools">
          <li v-for="name in notReadOnly" :key="name">
            <span class="mc-tn">{{ name }}</span>
          </li>
        </ul>
      </details>
      <div class="mc-step-go">
        <button
          type="submit"
          data-slot="button"
          data-variant="solid"
          :disabled="!ready"
          :data-disabled="!ready || undefined"
        >
          Call {{ plural(picked.length, "tool") }}
        </button>
        <button
          v-if="picked.length"
          type="button"
          data-slot="button"
          data-variant="ghost"
          @click="clearSelection"
        >
          Clear selection
        </button>
      </div>
    </form>
  </section>
</template>
