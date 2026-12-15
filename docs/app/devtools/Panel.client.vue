<script setup lang="ts">
import { usePreferredDark } from "@vueuse/core";
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the inspector runs in a standalone Vite iframe
import { onUnmounted, ref, useTemplateRef } from "vue";
import McpClient from "../components/McpClient.vue";
import { createInspectorClient } from "../lib/inspector";

const props = defineProps<{ endpoint: string; base: string }>();
const client = createInspectorClient(props.endpoint, props.base);
const dark = usePreferredDark();
const editing = ref(false);
const credential = useTemplateRef<HTMLInputElement>("credential");

function retry(id: string) {
  const input = credential.value;
  const token = input?.value.trim();
  if (input) input.value = "";
  editing.value = false;
  void client.retry(id, token);
}

onUnmounted(client.dispose);
</script>

<template>
  <McpClient :client :data-theme="dark ? 'dark' : undefined" @update:connection="editing = false">
    <template #serverActions="{ connection }">
      <p v-if="connection.status !== 'connected'" role="status">
        {{ connection.status === "authorizing" ? "Connecting…" : connection.secondary }}
      </p>
      <div v-if="connection.status === 'connected' && !editing" class="mc-run-row">
        <button v-if="client.canAuthenticate" type="button" class="mc-run" @click="editing = true">
          Reconnect with a token
        </button>
      </div>
      <form
        v-else-if="connection.status !== 'authorizing'"
        class="mc-arguments"
        @submit.prevent="retry(connection.id)"
      >
        <div v-if="connection.status !== 'failed'" class="mc-input">
          <label v-if="client.canAuthenticate">
            Access token
            <input ref="credential" type="password" autocomplete="off" spellcheck="false" />
            <small>Only for {{ connection.url }}. Leave blank to reconnect without a token.</small>
          </label>
          <p v-else>Use HTTPS or localhost to connect with an access token.</p>
        </div>
        <div class="mc-run-row">
          <button type="submit" class="mc-run">{{ editing ? "Reconnect" : "Retry" }}</button>
          <button v-if="editing" type="button" class="mc-retry" @click="editing = false">
            Cancel
          </button>
        </div>
      </form>
    </template>
  </McpClient>
</template>

<style>
body {
  margin: 0;
}
#app {
  display: flex;
  height: 100dvh;
}
#app input[type="password"] {
  font-size: 16px;
  max-width: 24rem;
}
</style>
