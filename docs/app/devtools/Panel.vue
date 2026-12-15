<script setup lang="ts">
import { usePreferredDark } from "@vueuse/core";
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the inspector runs in a standalone Vite iframe
import { computed, onUnmounted, ref, useTemplateRef } from "vue";
import McpClient from "../components/McpClient.vue";
import { createInspectorClient } from "../lib/inspector";

const props = defineProps<{ endpoint: string; base: string }>();
const client = createInspectorClient(props.endpoint, props.base);
const id = ref("app");
const dark = usePreferredDark();
const current = computed(() => client.connections.find((item) => item.id === id.value));
const credential = useTemplateRef<HTMLInputElement>("credential");

function retry() {
  const input = credential.value;
  const token = input?.value.trim();
  if (input) input.value = "";
  void client.retry(id.value, token || undefined);
}

onUnmounted(client.dispose);
</script>

<template>
  <McpClient v-model:connection="id" :client :data-theme="dark ? 'dark' : undefined">
    <template v-if="current?.status !== 'connected'" #server="{ connection }">
      <section class="mc-page" aria-label="Server">
        <article>
          <h3>{{ connection.label }}</h3>
          <code>{{ connection.url }}</code>
          <p role="status">
            {{ connection.status === "authorizing" ? "Connecting…" : connection.secondary }}
          </p>
          <form
            v-if="connection.status !== 'authorizing'"
            class="mc-arguments"
            @submit.prevent="retry"
          >
            <div v-if="connection.status === 'signed-out' && id === 'app'" class="mc-input">
              <label v-if="client.canAuthenticate">
                Access token
                <input ref="credential" type="password" autocomplete="off" spellcheck="false" />
                <small>Use a bearer token for this server or sign in to your app and retry.</small>
              </label>
              <p v-else>Use HTTPS or localhost to connect with an access token.</p>
            </div>
            <div class="mc-run-row"><button type="submit" class="mc-run">Retry</button></div>
          </form>
        </article>
      </section>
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
