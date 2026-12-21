<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the report ships as a Vue library without Nuxt
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import McpReportTools from "./McpReportTools.vue";
import McpAdvice from "./McpAdvice.vue";
import McpAnswers from "./McpAnswers.vue";
import McpBudget from "./McpBudget.vue";
import McpClients from "./McpClients.vue";
import McpProblem from "./McpProblem.vue";
import McpStatusIcon from "./McpStatusIcon.vue";
import {
  type McpCheck,
  type McpProblem as McpProblemGroup,
  mcpProblems,
  mcpVerdict,
  mcpTarget,
  plural,
  problemClients,
  problemLabel,
  problemTools,
} from "../lib/mcp";
import { fmt } from "../lib/format";

const props = defineProps<{
  report: McpCheck;
  server?: string;
  anchor?: string;
  shareable?: boolean;
  showTools?: boolean;
  showCalls?: boolean;
  sampling?: boolean;
}>();
const emit = defineEmits<{ link: [anchor: string]; navigate: [anchor: string] }>();
const r = computed(() => props.report);
const labels = computed(() => Object.fromEntries(r.value.clients.map((c) => [c.id, c.label])));
const problems = computed(() => mcpProblems(r.value));
const real = computed(() => problems.value.filter((p) => p.severity !== "info"));
const notes = computed(() => problems.value.filter((p) => p.severity === "info"));
const verdict = computed(() => mcpVerdict(r.value, problems.value));
const tab = ref<"fixes" | "clients" | "cost" | "tools">(props.showCalls ? "cost" : "fixes");

const code = ref("");
const current = computed(() => real.value.find((p) => p.code === code.value) ?? real.value[0]);
const groups = computed(() =>
  (["error", "warn"] as const)
    .map((severity) => ({
      label: severity === "error" ? "Blocking" : "Warnings",
      issues: real.value.filter((p) => p.severity === severity),
    }))
    .filter((g) => g.issues.length),
);
function scope(p: McpProblemGroup) {
  const clients = problemClients(p);
  const [first] = clients;
  const who =
    first && clients.length === 1
      ? first === "claude-directory"
        ? "Claude connector directory"
        : labels.value[first]
      : plural(clients.length, "client");
  const count = problemTools(p);
  return [count ? plural(count, "tool") : "Server", clients.length && who]
    .filter(Boolean)
    .join(" · ");
}

// The problem the URL fragment points at: marked, unfolded and scrolled to whenever a result lands or the fragment changes.
// Shallow, so `target.problem` stays the very object `problems` holds and the cards can compare against it.
const target = shallowRef<ReturnType<typeof mcpTarget>>();
// A card's id is its code, on the first card of each code: notes on a code can follow its problems.
const cardIds = computed(() => {
  const ids = new Map<McpProblemGroup, string>();
  for (const p of problems.value) if (![...ids.values()].includes(p.code)) ids.set(p, p.code);
  return ids;
});
const reportMain = useTemplateRef<HTMLElement>("reportMain");
async function aim(focus = false, anchor = props.anchor ?? "") {
  target.value = mcpTarget(problems.value, anchor);
  if (!target.value) return;
  const problem = target.value.problem;
  tab.value = problem.severity === "info" ? "clients" : "fixes";
  if (tab.value === "fixes") code.value = problem.code;
  await nextTick();
  const el =
    reportMain.value?.querySelector<HTMLElement>(".mc-prob[data-on] li[data-on]") ??
    reportMain.value?.querySelector<HTMLElement>(".mc-prob[data-on]");
  if (focus) el?.focus({ preventScroll: true });
  el?.scrollIntoView({
    block: "center",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

watch(
  [r, () => props.showCalls, () => props.sampling],
  () => {
    code.value = "";
    tab.value = props.showCalls ? "cost" : "fixes";
    if (!props.showCalls) void aim();
  },
  { flush: "post" },
);
watch(
  () => props.anchor,
  () => aim(),
);
onMounted(() => aim());
function link(anchor: string) {
  target.value = mcpTarget(problems.value, anchor);
  emit("link", anchor);
}
function go(anchor: string) {
  emit("navigate", anchor);
  void aim(true, anchor);
}
defineExpose({ go });
</script>

<template>
  <div ref="reportMain" class="mc-main mc-res">
    <nav class="mc-tabs" aria-label="Report">
      <button type="button" :aria-pressed="tab === 'fixes'" @click="tab = 'fixes'">
        Fixes <span>{{ real.length }}</span>
      </button>
      <button type="button" :aria-pressed="tab === 'clients'" @click="tab = 'clients'">
        Clients
      </button>
      <button
        v-if="r.advice.length || r.budget.tools.length || r.answers.length || showCalls"
        type="button"
        :aria-pressed="tab === 'cost'"
        @click="tab = 'cost'"
      >
        Token cost
      </button>
      <button
        v-if="showTools && r.matrix.tools.length"
        type="button"
        :aria-pressed="tab === 'tools'"
        @click="tab = 'tools'"
      >
        Tools
      </button>
      <slot name="actions" />
    </nav>
    <McpReportTools v-if="tab === 'tools'" :report="r" @navigate="go" />
    <section v-show="tab === 'fixes'" aria-label="Fixes">
      <div v-if="current" class="mc-split" :class="{ 'mc-single': real.length === 1 }">
        <template v-if="real.length > 1">
          <span class="mc-select">
            <select
              class="mc-picker"
              :value="current.code"
              aria-label="Choose a problem"
              @change="code = ($event.target as HTMLSelectElement).value"
            >
              <optgroup v-for="group in groups" :key="group.label" :label="group.label">
                <option v-for="p in group.issues" :key="p.code" :value="p.code">
                  {{ problemLabel(p) }}
                </option>
              </optgroup>
            </select>
          </span>
          <aside aria-label="Problems">
            <div v-for="group in groups" :key="group.label">
              <h2 v-if="groups.length > 1">
                {{ group.label }} <span>{{ group.issues.length }}</span>
              </h2>
              <button
                v-for="p in group.issues"
                :key="p.code"
                type="button"
                :aria-pressed="current.code === p.code"
                @click="code = p.code"
              >
                <span>{{ problemLabel(p) }}<small>{{ scope(p) }}</small></span>
              </button>
            </div>
          </aside>
        </template>
        <ol class="mc-probs">
          <McpProblem
            :id="current.code"
            :key="current.code"
            :problem="current"
            :server="r.server?.name || server"
            :labels="labels"
            :tools="r.toolCount"
            :target="target?.problem === current ? target : undefined"
            :no-copy="!shareable"
            @link="link"
          />
        </ol>
      </div>
      <h2 v-else class="mc-summary">
        <McpStatusIcon :status="verdict.status" />{{ verdict.detail }}
      </h2>
    </section>
    <section v-show="tab === 'clients'" class="mc-checks" aria-label="Client checks">
      <McpClients :report="r" @go="go">
        <h2 class="mc-summary">
          Overall compatibility: <b v-if="verdict.title">{{ verdict.title }}</b>{{ verdict.detail }}
        </h2>
      </McpClients>
      <template v-if="notes.length">
        <h3 class="mc-notes">Notes on client behavior (all checked clients)</h3>
        <ol class="mc-probs">
          <McpProblem
            v-for="p in notes"
            :id="cardIds.get(p)"
            :key="p.code"
            :problem="p"
            :labels="labels"
            :tools="r.toolCount"
            :target="target?.problem === p ? target : undefined"
            :no-copy="!shareable"
            @link="link"
          />
        </ol>
      </template>
    </section>
    <section v-show="tab === 'cost'" class="mc-measurements" aria-label="Token cost">
      <McpAnswers v-if="r.answers.length && !sampling" :answers="r.answers" :labels="labels" />
      <details
        v-if="r.advice.length || r.budget.tools.length"
        :open="!r.answers.length && !showCalls"
      >
        <summary class="mc-sh">Tools list · ~{{ fmt(r.budget.total) }} tokens</summary>
        <McpBudget v-if="r.budget.tools.length" :budget="r.budget" />
        <details v-if="r.advice.length" class="mc-advice">
          <summary>Advice on the tools list</summary>
          <McpAdvice :advice="r.advice" />
        </details>
      </details>
      <slot name="samples" />
    </section>
  </div>
</template>
