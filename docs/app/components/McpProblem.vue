<script setup lang="ts">
import { computed, nextTick, reactive, ref, useId, watch } from "vue";
import McpImpact from "./McpImpact.vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import CopyIcon from "./CopyIcon.vue";
import { nth } from "../lib/nth";
import { copied, hideTip, tipUnder } from "../lib/reportUi";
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
  tools: number;
  target?: { anchor: string };
  server?: string;
  noCopy?: boolean;
}>();
const emit = defineEmits<{ link: [anchor: string] }>();

// Past this many tools, all but the first FIRST fold away; each click reveals PAGE more.
const FOLD = 40;
const FIRST = 30;
const PAGE = 100;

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
  return props.tools > 1 ? `${count} of ${props.tools} tools` : plural(count, "tool");
});
const clients = computed(() => andList(problemClients(props.problem).map(label)) || "The MCP spec");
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
  props.tools > 1 &&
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
const limits = reactive(new Map<number, number>());
const exact = reactive(new Set<McpCheckDiagnostic>());
const prefix = useId();
const exactId = (row: McpCheckDiagnostic) => `${prefix}-fix-${rowIndexes.value.get(row)}`;
function toggleFix(row: McpCheckDiagnostic) {
  if (!exact.delete(row)) exact.add(row);
}
/** Each section's rows on screen: past FOLD, the first FIRST, growing by PAGE per click or to a deep-linked row. */
const shownLists = computed(() =>
  lists.value.map((sec, n) => {
    if (sec.rows.length <= FOLD) return sec.rows;
    let limit = limits.get(n) ?? FIRST;
    const hit = props.target ? sec.rows.findIndex(selected) : -1;
    if (hit >= limit) limit = Math.min(sec.rows.length, Math.max(limit, hit + 1));
    return limit >= sec.rows.length ? sec.rows : sec.rows.slice(0, limit);
  }),
);
const hiddenCount = (sec: Section, n: number) =>
  Math.max(0, sec.rows.length - (shownLists.value[n]?.length ?? 0));
async function showMore(index: number, event: MouseEvent) {
  const list = event.currentTarget instanceof Element ? event.currentTarget.closest("ul") : null;
  const before = shownLists.value[index]?.length ?? FIRST;
  limits.set(index, before + PAGE);
  await nextTick();
  const first = list?.querySelector<HTMLElement>(`:scope > li:nth-child(${before + 1})`);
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
    <McpImpact
      v-if="!$slots.clients && problem.severity !== 'info'"
      :problem
      :tools
      :labels
      :server
      :target
    />
    <details class="mc-pd" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
      <summary class="mc-pt">
        <template v-if="$slots.clients || problem.severity === 'info'">
          <span class="mc-action">
            <b
              ><McpStatusIcon :status="problem.severity" />{{
                problem.code === "MCP0002" && problem.severity === "info"
                  ? "Read-only permissions"
                  : problemTitle(problem.code)
              }}</b
            >
            <span class="mc-reach"><slot name="clients">{{ clients }}</slot> · {{ reach }}</span>
          </span>
          <span class="mc-rule mono">{{ problem.code }}</span>
        </template>
        <span v-else>Technical details</span>
      </summary>
      <McpImpact
        v-if="$slots.clients && open && problem.severity !== 'info'"
        :problem
        :tools
        :labels
        :server
        :target
      />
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
            v-for="d in shownLists[n]"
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
          <li v-if="hiddenCount(sec, n)">
            <button type="button" class="mc-link" @click="showMore(n, $event)">
              {{
                hiddenCount(sec, n) > PAGE
                  ? `Show ${PAGE} of ${hiddenCount(sec, n)} more`
                  : `${hiddenCount(sec, n)} more`
              }}
            </button>
          </li>
        </ul>
      </template>
    </details>
  </li>
</template>
