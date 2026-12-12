<script setup lang="ts">
import { computed, nextTick, reactive, ref, useId, watch } from "vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import CopyIcon from "./CopyIcon.vue";
import { nth } from "~/lib/nth";
import { copied, hideTip, tipUnder } from "../lib/ui";
import {
  andList,
  plural,
  type McpCheckDiagnostic,
  mcpAnchor,
  mcpDocs,
  mcpHash,
  type McpProblem,
  mcpMd as md,
  problemClients,
  problemTitle,
  problemTools,
  sharedFix,
  sharedHead,
} from "../lib/mcp";

/**
  One problem: its title and Diagnostic Code, the clients it hits (unfolding to what each one does), then each fix once
  above the tools that take it, as one wrapped line of names. Tools that differ only in a quoted value (`sharedFix()`)
  show the fix with "…" and their own fix on hover or through a disclosure; a sentence every fix starts with (`sharedHead()`) shows once above
  all the tools, and what some add shows above those. Each `target` object requests opening at its anchor, and
  `link` asks the view to copy the link to an anchor. A fix every one of the server's `tools` takes says so instead of
  naming them, unless each tool has its own value. Only a shared link starts unfolded.
*/
const props = defineProps<{
  problem: McpProblem;
  labels: Record<string, string>;
  tools?: number;
  target?: { anchor: string };
  grouped?: boolean;
  noCopy?: boolean;
}>();
const emit = defineEmits<{ link: [anchor: string] }>();

// Past this many tools, all but the first FIRST fold away.
const FOLD = 40;
const FIRST = 30;

const hits = computed(() => [...props.problem.clients.entries()]);
const label = (id: string) => props.labels[id] ?? id;

const open = ref(!!props.target);
watch(
  () => props.target,
  (t) => t && (open.value = true),
);
const reach = computed(() => {
  const count = problemTools(props.problem);
  if (!count) return "server";
  return props.tools && props.tools > 1
    ? `${count} of ${props.tools} tools`
    : plural(count, "tool");
});
const clients = computed(() => andList(problemClients(props.problem).map(label)) || "The MCP spec");
const summary = computed(() => {
  const { code, severity, items } = props.problem;
  const title = problemTitle(code);
  if (severity === "info") return { title: code === "MCP0002" ? "Read-only permissions" : title };
  if (code === "MCP0001") return { title, hint: "Give each tool a readable `annotations.title`." };
  if (code === "MCP0002") {
    // ChatGPT only flags an absent readOnlyHint. Explicit false needs the tool's own advice.
    if (items.every((d) => d.findings.some((f) => f.client === "chatgpt")))
      return {
        title: "Mark read-only tools",
        hint: "Set `annotations.readOnlyHint` to `true` only for tools that never change data.",
      };
    return { title, hint: "Match the hints to what each tool can read, change or delete." };
  }
  if (code === "MCP0003")
    return { title, hint: "Use up to 64 letters, digits, underscores, hyphens or dots." };
  return { title };
});

type Section = { fix?: string; rows: McpCheckDiagnostic[]; tip?: boolean };
const items = computed(() => props.problem.items);
const rowIndexes = computed(() => new Map(items.value.map((row, index) => [row, index])));
const same = computed(() => new Set(items.value.map((d) => d.fix)).size === 1);
function groupFixes(rows: McpCheckDiagnostic[], fixes: string[], skipEmpty = false) {
  const groups = new Map<string, McpCheckDiagnostic[]>();
  rows.forEach((row, index) => {
    const fix = nth(fixes, index);
    if (skipEmpty && !fix) return;
    const group = groups.get(fix);
    if (group) group.push(row);
    else groups.set(fix, [row]);
  });
  return groups;
}
/**
  The tools in sections, each under the fix they share. With no fix shared by several tools, `fix` is undefined and
  each tool shows its own beside it.
*/
const sections = computed<Section[]>(() => {
  const all = items.value;
  if (same.value) return [{ fix: nth(all, 0).fix, rows: all }];
  const fixes = all.map((d) => d.fix);
  const s = sharedFix(fixes);
  if (s) return [{ fix: s.fix, rows: all, tip: true }];
  const h = sharedHead(fixes);
  if (h) {
    const more = groupFixes(all, h.rest, true);
    return [{ fix: h.head, rows: all }, ...[...more].map(([fix, rows]) => ({ fix, rows }))];
  }
  const byFix = groupFixes(all, fixes);
  if (byFix.size < all.length) return [...byFix].map(([fix, rows]) => ({ fix, rows }));
  return [{ rows: all }];
});
// A problem about the server alone, with one fix, has no tools to list.
const listed = computed(() => !(same.value && items.value.every((d) => d.tool === undefined)));

const own = computed(() =>
  items.value.length === 1 ? mcpAnchor(nth(items.value, 0)) : props.problem.code,
);
const everyTool = (sec: Section) =>
  !!sec.fix &&
  !sec.tip &&
  (props.tools ?? 0) > 1 &&
  sec.rows.every((row) => row.tool !== undefined) &&
  new Set(sec.rows.map((row) => row.tool)).size === props.tools;
const selected = (row: McpCheckDiagnostic) => props.target?.anchor === mcpAnchor(row);
const lists = computed(() => {
  const groups = sections.value.map((sec) => ({ ...sec, summary: everyTool(sec) }));
  if (!props.target) return groups.map((sec) => (sec.summary ? { ...sec, rows: [] } : sec));
  const named = new Set(groups.filter((sec) => !sec.summary).flatMap((sec) => sec.rows));
  return groups.map((sec) =>
    sec.summary
      ? { ...sec, rows: sec.rows.filter((row) => selected(row) && !named.has(row)) }
      : sec,
  );
});
// A tool can sit under the shared sentence and under what its own fix adds; its id goes on the first that names it.
const firstIn = computed(() => {
  const at = new Map<McpCheckDiagnostic, number>();
  lists.value.forEach((sec, index) => sec.rows.forEach((row) => at.has(row) || at.set(row, index)));
  return at;
});
const rowId = (d: McpCheckDiagnostic, n: number) =>
  d.tool === undefined || firstIn.value.get(d) !== n ? undefined : mcpAnchor(d);
const on = (d: McpCheckDiagnostic, n: number) =>
  selected(d) && firstIn.value.get(d) === n ? "" : undefined;
const unfolded = reactive(new Set<number>());
const exact = reactive(new Set<McpCheckDiagnostic>());
const prefix = useId();
const exactId = (row: McpCheckDiagnostic) => `${prefix}-fix-${rowIndexes.value.get(row)}`;
function toggleFix(row: McpCheckDiagnostic) {
  if (!exact.delete(row)) exact.add(row);
}
/** A section's tools on screen: past FOLD, the first FIRST until unfolded or a shared link points past them. */
const shown = (sec: Section, n: number) =>
  sec.rows.length <= FOLD || unfolded.has(n) || sec.rows.slice(FIRST).some(selected)
    ? sec.rows
    : sec.rows.slice(0, FIRST);
async function showAll(index: number, event: MouseEvent) {
  const list = event.currentTarget instanceof Element ? event.currentTarget.closest("ul") : null;
  unfolded.add(index);
  await nextTick();
  const first = list?.querySelector<HTMLElement>(`:scope > li:nth-child(${FIRST + 1})`);
  (first?.querySelector<HTMLElement>("a, button") ?? first)?.focus();
}
</script>

<template>
  <li
    class="mc-prob"
    :class="`s-${problem.severity}`"
    :data-on="target ? '' : undefined"
    :tabindex="target ? -1 : undefined"
  >
    <details class="mc-pd" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
      <summary class="mc-pt">
        <span class="mc-action">
          <b>
            <McpStatusIcon v-if="!grouped" :status="problem.severity" />
            <span class="sr"
              >{{ problem.severity === "warn" ? "Warning" : problem.severity }} ·
            </span>
            {{ summary.title }}
          </b>
          <span v-if="summary.hint" class="mc-hint" v-html="md(summary.hint)" />
          <span v-if="!grouped" class="mc-reach">{{ clients }} · {{ reach }}</span>
        </span>
        <span class="mc-rule mono">{{ problem.code }}</span>
      </summary>
      <div class="mc-pl">
        <a class="mc-code" :href="mcpDocs(problem.code)" target="_blank" rel="noopener">{{
          problem.code
        }}</a>
        <button
          v-if="!noCopy"
          type="button"
          data-slot="button"
          data-size="sm"
          class="cp"
          :data-done="copied.key === `link:${own}` || undefined"
          :aria-label="`Copy a link to ${problem.code}`"
          @click="emit('link', own)"
        >
          <CopyIcon link :done="copied.key === `link:${own}`" />
        </button>
      </div>
      <ul v-if="hits.length" class="mc-why">
        <li v-for="[id, f] in hits" :key="id">
          <b>{{ label(id) }}</b>{{ f.severity === "info" ? " (note)" : "" }} ·
          <span v-html="md(f.message)" />
          <template v-if="f.source?.url">
            <a :href="f.source.url" target="_blank" rel="noopener">Source</a>
          </template>
        </li>
      </ul>
      <template v-for="(sec, n) in lists" :key="n">
        <p v-if="sec.fix" class="mc-fix" v-html="md(sec.fix)" />
        <p v-if="listed && sec.summary" class="mc-tools">All {{ tools }} tools</p>
        <ul v-if="listed && sec.rows.length" :class="sec.fix ? 'mc-tools' : 'mc-per'">
          <li
            v-for="d in shown(sec, n)"
            :id="rowId(d, n)"
            :key="rowIndexes.get(d)"
            :data-on="on(d, n)"
            :tabindex="d.tool === undefined || on(d, n) !== undefined ? -1 : undefined"
          >
            <a
              v-if="d.tool !== undefined && !noCopy"
              class="mc-tn"
              :href="mcpHash(mcpAnchor(d))"
              :aria-describedby="sec.tip ? exactId(d) : undefined"
              @click.prevent="emit('link', mcpAnchor(d))"
              @mouseenter="sec.tip && tipUnder($event, md(d.fix))"
              @mouseleave="hideTip"
              >{{ d.tool }}</a
            ><span v-else class="mc-tn">{{ d.tool ?? "server" }}</span>
            <template v-if="sec.tip">
              <button
                type="button"
                class="mc-link mc-exact-toggle"
                :aria-label="`Fix for ${d.tool ?? 'the server'}`"
                :aria-expanded="exact.has(d)"
                :aria-controls="exactId(d)"
                @click="toggleFix(d)"
              >
                Fix
              </button>
              <p v-show="exact.has(d)" :id="exactId(d)" class="mc-exact" v-html="md(d.fix)" />
            </template>
            <span v-if="!sec.fix" v-html="md(d.fix)" />
          </li>
          <li v-if="shown(sec, n).length < sec.rows.length">
            <button type="button" class="mc-link" @click="showAll(n, $event)">
              {{ sec.rows.length - FIRST }} more
            </button>
          </li>
        </ul>
      </template>
    </details>
  </li>
</template>
