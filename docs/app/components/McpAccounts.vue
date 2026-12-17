<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the connection switcher runs in the standalone Vue client
import { computed } from "vue";
import { Avatar, AvatarImage, AvatarFallback } from "@ui-sdk/vue/avatar";
import {
  accountName,
  statuses,
  type McpClientAdapter,
  type McpConnection,
  type McpConnect,
} from "../lib/client";
import { shortUrl } from "../lib/mcp";
import McpPicker from "./McpPicker.vue";
import McpViewIcon from "./McpViewIcon.vue";

const props = defineProps<{ client: McpClientAdapter; current: McpConnection }>();
const emit = defineEmits<{ select: [id: string]; connect: [request?: McpConnect] }>();
const groups = computed(() => {
  const { servers = [], connections } = props.client;
  const urls = new Set([...servers, ...connections].map(({ url }) => url));
  return [...urls].map((url) => {
    const server = servers.find((item) => item.url === url);
    const accounts = connections.filter((item) => item.url === url);
    const info = accounts[0]?.server;
    return {
      url,
      server,
      accounts,
      title: server?.label ?? info?.title ?? info?.name ?? shortUrl(url),
    };
  });
});
const title = computed(() => groups.value.find((group) => group.url === props.current.url)?.title);
function initials(connection: McpConnection) {
  return accountName(connection)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}
</script>

<template>
  <McpPicker
    class="mc-accounts"
    :label="`Switch connection, ${title}, ${accountName(current)}, ${statuses[current.status]}`"
  >
    <template #trigger>
      <Avatar class="mc-avatar" :title="statuses[current.status]">
        <AvatarImage
          v-if="current.identity?.picture"
          :src="current.identity.picture"
          referrerpolicy="no-referrer"
          alt=""
        />
        <AvatarFallback>{{ initials(current) }}</AvatarFallback>
        <i :data-state="current.status" />
      </Avatar>
      <span class="mc-account-text"
        ><small
          >{{ current.status === "connected" ? "Connected as" : statuses[current.status] }}
          <strong>{{ accountName(current) }}</strong></small
        ></span
      >
      <McpViewIcon name="switch" />
    </template>
    <template #default="{ close }">
      <aside aria-label="MCP connections">
        <template v-for="group in groups" :key="group.url">
          <p :title="group.url">
            {{ group.title }} <small v-if="group.server">Your app</small
            ><span v-if="group.title !== shortUrl(group.url)">{{ shortUrl(group.url) }}</span>
          </p>
          <button
            v-for="account in group.accounts"
            :key="account.id"
            type="button"
            class="mc-rail-button"
            :aria-current="current.id === account.id || undefined"
            @click="
              close();
              emit('select', account.id);
            "
          >
            <span class="mc-avatar" aria-hidden="true">{{ initials(account) }}</span>
            <span class="mc-account-text"
              ><strong>{{ accountName(account) }}</strong
              ><small>{{
                account.secondary ?? (account.identity?.name ? account.identity.email : undefined)
              }}</small></span
            >
            <i :data-state="account.status" /><span class="sr">{{ statuses[account.status] }}</span>
          </button>
          <button
            v-if="client.servers && !(group.server?.auth === 'console' && group.accounts.length)"
            type="button"
            class="mc-rail-button"
            @click="
              close();
              emit('connect', { server: group.url, another: group.accounts.length > 0 });
            "
          >
            <span aria-hidden="true">+</span>
            {{ group.accounts.length ? "Add an account" : "Connect" }}
          </button>
        </template>
        <button
          v-if="client.servers"
          type="button"
          class="mc-rail-button"
          @click="
            close();
            emit('connect');
          "
        >
          <span aria-hidden="true">+</span> Connect to a server
        </button>
      </aside>
    </template>
  </McpPicker>
</template>
