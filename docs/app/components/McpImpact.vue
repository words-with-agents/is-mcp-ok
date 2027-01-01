<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the UI tests mount the report without Nuxt
import { computed, ref, watch } from "vue";
import { fmt } from "../lib/format";
import { nth } from "../lib/nth";
import {
  type McpProblem,
  hasInvalidInputNames,
  mcpAnchor,
  mcpDocs,
  mcpMd,
  plural,
  problemLabel,
  problemTools,
} from "../lib/mcp";
import McpClientMark from "./McpClientMark.vue";
import McpStatusIcon from "./McpStatusIcon.vue";

const props = defineProps<{
  problem: McpProblem;
  labels: Record<string, string>;
  tools: number;
  hideAvailability?: boolean;
  server?: string;
  target?: { anchor: string };
}>();

const index = ref(0);
const preview = ref(false);
watch(
  () => [props.problem, props.target],
  () => {
    index.value = Math.max(
      0,
      props.problem.items.findIndex((d) => mcpAnchor(d) === props.target?.anchor),
    );
    preview.value = false;
  },
  { immediate: true },
);
const item = computed(() => nth(props.problem.items, index.value));
const count = computed(() => problemTools(props.problem));
const invalidNames = computed(() => hasInvalidInputNames(props.problem));
const renames = computed(() => {
  if (!invalidNames.value) return;
  const rows = [];
  for (const diagnostic of props.problem.items) {
    const changes = [];
    const destinations = new Set<string>();
    for (const { pointer } of diagnostic.findings) {
      const key = pointer?.slice("/inputSchema/properties/".length);
      // A replacement is only useful if it resolves every invalid name in the group.
      if (!key?.includes(" ") || !/^[a-zA-Z0-9_. -]{1,64}$/.test(key)) return;
      const replacement = key.replaceAll(" ", "_");
      if (destinations.has(replacement)) return;
      destinations.add(replacement);
      changes.push({ key, replacement });
    }
    rows.push(changes);
  }
  return rows;
});
// The checker writes this fix, so the line to add can be shown where it goes.
const title = computed(() =>
  props.problem.code === "MCP0001" ? item.value.fix.match(/^Add `(title: .+)` to/)?.[1] : undefined,
);
const message = computed(
  () =>
    item.value.findings.find((finding) => finding.severity === item.value.severity)?.message ??
    item.value.message ??
    item.value.findings[0]?.message,
);
const heading = computed(() => {
  if (invalidNames.value)
    return preview.value
      ? `Claude Code could use ${plural(props.tools, "tool")}`
      : `Claude Code skips ${plural(count.value, "tool")}`;
  if (props.problem.code === "MCP0001")
    return `Give ${count.value === 1 ? "this tool" : "each tool"} a readable name`;
  return problemLabel(props.problem);
});
</script>

<template>
  <div class="mc-impact">
    <div class="mc-signal">
      <strong
        ><McpStatusIcon :status="problem.severity" />{{
          { error: "Error", warn: "Warning", info: "Note" }[problem.severity]
        }}</strong
      >
      <a :href="mcpDocs(problem.code)" target="_blank" rel="noopener">{{ problem.code }}</a>
      <button
        v-if="renames && !hideAvailability"
        type="button"
        role="switch"
        :aria-checked="preview"
        @click="preview = !preview"
      >
        Preview fix
      </button>
    </div>
    <h2>{{ heading }}</h2>
    <p v-if="renames">
      Use underscores for spaces. Check for name conflicts and update the handler and callers.
    </p>
    <p v-else-if="message" v-html="mcpMd(message)" />
    <div v-if="invalidNames && !hideAvailability" class="mc-availability" aria-live="polite">
      <div v-for="client in [false, true]" :key="String(client)" class="mc-range">
        <span v-if="client"><McpClientMark id="claude-code" label="Claude Code" />Claude Code</span>
        <span v-else><span class="mono" aria-hidden="true">{}</span>{{ server || "Server" }}</span>
        <div v-if="tools <= 40" class="mc-blocks" aria-hidden="true">
          <i
            v-for="n in tools"
            :key="n"
            :class="{ affected: client && n > tools - count, restored: preview }"
          />
        </div>
        <svg
          v-else
          width="100%"
          height="16"
          :viewBox="`0 0 ${tools} 1`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect :width="tools" height="1" :fill="client ? 'currentColor' : 'var(--input)'" />
          <rect
            v-if="client"
            :x="tools - count"
            :width="count"
            height="1"
            class="affected"
            :class="{ restored: preview }"
            :fill="preview ? 'var(--s-ok)' : 'var(--skipped)'"
          />
        </svg>
        <b>{{ client && !preview ? tools - count : tools }}<span class="sr"> tools</span></b>
      </div>
    </div>
    <h3>Suggested change</h3>
    <div class="mc-change">
      <div v-if="item.tool !== undefined || problem.items.length > 1" class="mc-file">
        <span v-if="problem.items.length > 1" class="mc-select">
          <select v-model="index" aria-label="Affected tool">
            <option v-for="(row, i) in problem.items" :key="i" :value="i">
              {{ row.tool ?? "Server" }}
            </option>
          </select>
        </span>
        <span v-else class="mono">{{ item.tool }}</span>
        <template v-if="problem.items.length > 1">
          <small>{{ index + 1 }} / {{ problem.items.length }}</small>
          <button type="button" aria-label="Previous tool" :disabled="!index" @click="index--" />
          <button
            type="button"
            aria-label="Next tool"
            :disabled="index === problem.items.length - 1"
            @click="index++"
          />
        </template>
      </div>
      <div v-if="renames" class="mc-patch mono">
        <div>inputSchema.properties</div>
        <template v-for="change in renames[index]" :key="change.key">
          <div class="removed">− {{ JSON.stringify(change.key) }}</div>
          <div class="added">+ {{ JSON.stringify(change.replacement) }}</div>
        </template>
      </div>
      <div v-else-if="title" class="mc-patch mono">
        <div>annotations: {</div>
        <div class="added">+ {{ title }},</div>
        <div>}</div>
      </div>
      <div v-else class="mc-instruction">
        <p v-html="mcpMd(item.fix)" />
        <template v-for="f in item.findings" :key="f.rule">
          <p v-if="f.measured" class="mc-small">
            {{ labels[f.client] }} · {{ fmt(f.measured.value) }} {{ f.measured.unit }} · limit
            {{ fmt(f.measured.limit) }}
          </p>
        </template>
      </div>
    </div>
  </div>
</template>
