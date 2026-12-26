<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the result viewer also renders in a standalone iframe
import { computed, reactive, ref, useTemplateRef } from "vue";
import { Tabs, TabsItem } from "comark-tabs/vue";
import { Pre } from "comark-code/vue";
import type { McpOutcome } from "../lib/client";
import type { McpItem } from "../lib/items";
import McpJson from "./McpJson.vue";
import McpStatusIcon from "./McpStatusIcon.vue";

const props = defineProps<{ outcome: McpOutcome; request: McpItem }>();
const root = useTemplateRef<HTMLElement>("root");
const pretty = ref(false);
// Defer building hidden JSON/Request trees and megabyte strings until the visitor switches to those tabs.
const opened = reactive({ json: false, request: false });
function syncTabs() {
  queueMicrotask(() => {
    const tabs = root.value?.querySelectorAll(".ct-tab");
    if (tabs?.[1]?.getAttribute("aria-selected") === "true") opened.json = true;
    if (tabs?.[2]?.getAttribute("aria-selected") === "true") opened.request = true;
  });
}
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
</script>

<template>
  <div ref="root" class="mc-result" @click="syncTabs" @keydown="syncTabs">
    <span role="status" :class="failed ? 's-error' : 's-ok'">
      <McpStatusIcon :status="failed ? 'error' : 'ok'" />
      {{ outcome.error ? "Protocol error" : failed ? "Tool error" : "OK" }}
      <span title="Time from sending the request to receiving this response"
        >{{ outcome.durationMs }} ms</span
      >
    </span>
    <Tabs :labels="['Formatted', 'JSON', 'Request']" :magic="false">
      <TabsItem :index="1" label="Formatted">
        <slot :outcome :code="Pre" :text :request>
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
