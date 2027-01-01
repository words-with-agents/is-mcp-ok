<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the result viewer also renders in a standalone iframe
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef } from "vue";
import { Tabs, TabsItem } from "comark-tabs/vue";
import { Pre } from "comark-code/vue";
import type { McpOutcome } from "../lib/client";
import { isMcpItem, type McpItem } from "../lib/items";
import McpEntries from "./McpEntries.vue";
import McpJson from "./McpJson.vue";
import McpStatusIcon from "./McpStatusIcon.vue";

const props = defineProps<{ outcome: McpOutcome; request: McpItem }>();
const root = useTemplateRef<HTMLElement>("root");
const pretty = ref(false);
// Defer building hidden JSON/Request trees and megabyte strings until the visitor switches to those tabs.
const opened = reactive({ json: false, request: false });
let tabObserver: MutationObserver | undefined;
function syncTabs() {
  const tabs = root.value?.querySelectorAll(".ct-tab");
  if (tabs?.[1]?.getAttribute("aria-selected") === "true") opened.json = true;
  if (tabs?.[2]?.getAttribute("aria-selected") === "true") opened.request = true;
  if (opened.json && opened.request) tabObserver?.disconnect();
}
onMounted(() => {
  syncTabs();
  if (!root.value || typeof MutationObserver === "undefined") return;
  // comark-tabs flips aria-selected in a bubbling document listener, so observe the attribute directly.
  tabObserver = new MutationObserver(syncTabs);
  tabObserver.observe(root.value, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-selected"],
  });
});
onBeforeUnmount(() => tabObserver?.disconnect());
const data = computed(() => props.outcome.error ?? props.outcome.result ?? {});
const failed = computed(() => props.outcome.error || props.outcome.result?.isError);
// The viewer re-renders on every keystroke in the arguments, and these strings can be megabytes.
const json = computed(() => JSON.stringify(data.value, null, 2));
const sent = computed(() => JSON.stringify(props.request, null, 2));
const text = computed(() => {
  const { result, error } = props.outcome;
  if (error) return error.message;
  const blocks = result?.content ?? result?.messages ?? result?.contents;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .flatMap((block) => {
      const content = block?.content ?? block;
      return typeof content?.text === "string" ? [content.text] : [];
    })
    .join("\n\n");
});
// Hosts render a result's text their own way. A resource that holds a list reads the same in all of them.
const entries = computed(() => {
  if (props.request.method !== "resources/read" || failed.value) return;
  try {
    const list: unknown = JSON.parse(
      text.value,
      (_key: string, value: unknown, context?: { source?: string }) => {
        if (typeof value !== "number" || context?.source === String(value)) return value;
        // Keep the original digits for display and search, or show raw text in engines without source access.
        if (!context?.source || !("rawJSON" in JSON) || typeof JSON.rawJSON !== "function")
          throw new RangeError();
        return JSON.rawJSON(context.source);
      },
    );
    return Array.isArray(list) && list.length && list.every(isMcpItem) ? list : undefined;
  } catch {
    // Keep the original text when the resource cannot be parsed losslessly.
  }
});
</script>

<template>
  <div ref="root" class="mc-result">
    <span role="status" :class="failed ? 's-error' : 's-ok'">
      <McpStatusIcon :status="failed ? 'error' : 'ok'" />
      {{ outcome.error ? "Protocol error" : failed ? "Tool error" : "OK" }}
      <span title="Time from sending the request to receiving this response"
        >{{ outcome.durationMs }} ms</span
      >
    </span>
    <Tabs :labels="['Formatted', 'JSON', 'Request']" :magic="false">
      <TabsItem :index="1" label="Formatted">
        <McpEntries v-if="entries" :entries />
        <slot v-else :outcome :code="Pre" :text :request>
          <Pre :wrap="true"><code>{{ text || json }}</code></Pre>
        </slot>
      </TabsItem>
      <TabsItem :index="2" label="JSON">
        <template v-if="opened.json">
          <button type="button" class="mc-retry" :aria-pressed="pretty" @click="pretty = !pretty">
            {{ pretty ? "Show tree" : "Pretty JSON" }}
          </button>
          <Pre :wrap="true" :class="{ 'mc-tree-source': !pretty }"><code>{{ json }}</code></Pre>
          <template v-if="!pretty">
            <McpJson v-for="(value, key) in data" :key="key" :field="String(key)" :value />
          </template>
        </template>
      </TabsItem>
      <TabsItem :index="3" label="Request">
        <Pre v-if="opened.request" :wrap="true"><code>{{ sent }}</code></Pre>
      </TabsItem>
    </Tabs>
  </div>
</template>
