<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- McpClients is mounted directly in the client navigation tests without Nuxt
import { computed } from "vue";
import McpList from "./McpList.vue";
import McpClientMark from "./McpClientMark.vue";
import { type McpCheck, mcpClients, mcpHash, mcpMd, plural } from "../lib/mcp";

const props = defineProps<{ report: McpCheck }>();
defineEmits<{ go: [anchor: string] }>();
const clients = computed(() => mcpClients(props.report));
const labels = { error: "error", warn: "warning", info: "note", ok: "no findings" };
</script>

<template>
  <div class="mc-list mc-clients">
    <p v-if="clients.affected.length" class="mc-caption">Affected tools or server</p>
    <details v-for="c in clients.affected" :key="c.id" name="client">
      <summary>
        <McpClientMark :id="c.id" :label="c.label" />{{ c.label }}
        <span class="mc-amount" :class="{ 's-error': c.status === 'error' }"
          >{{ labels[c.status] }} · {{ c.scope }}</span
        >
      </summary>
      <McpList v-slot="{ shown, extraRef }" :items="c.findings">
        <ul class="mc-breakdown">
          <li v-for="(f, i) in shown" :key="i">
            <b class="mc-tn">{{ f.tool ?? "Server" }}</b> · {{ labels[f.severity] }}
            <p v-html="mcpMd(f.message)" />
            <a :ref="extraRef(i)" :href="mcpHash(f.anchor)" @click.prevent="$emit('go', f.anchor)"
              >{{ f.severity === "info" ? "Details" : "How to fix" }} ({{ f.code }})</a
            >
          </li>
        </ul>
      </McpList>
    </details>
    <details v-if="clients.clear.length" :open="!clients.affected.length">
      <summary>{{ plural(clients.clear.length, "client") }} with no findings</summary>
      <ul class="mc-tools">
        <li v-for="c in clients.clear" :key="c.id">
          <McpClientMark :id="c.id" :label="c.label" />{{ c.label }}
        </li>
      </ul>
    </details>
  </div>
</template>
