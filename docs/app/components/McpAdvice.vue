<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- standalone report library without Nuxt
import { computed } from "vue";
import McpList from "./McpList.vue";
import { type McpCheckAdvice, adviceGroups, adviceTitle, adviceWhere, mcpMd } from "../lib/mcp";

/**
  The checker's advice on the tools list, one entry per rule, styled like the problems above it: a title and the rule id,
  the message and the fix once when every tool shares them, then the tools. When no tool has more to say, the tools sit
  on one wrapped line; otherwise each gets a row with its own message, its key names or how many places, and its own fix
  when they differ.
*/
const props = defineProps<{ advice: McpCheckAdvice[] }>();
const groups = computed(() => adviceGroups(props.advice));
</script>

<template>
  <ol class="mc-probs mc-adv">
    <li v-for="g in groups" :key="g.rule" class="mc-prob s-info">
      <div class="mc-pt">
        <i class="mc-dot s-info" />
        <b>{{ adviceTitle(g.rule) }}</b>
        <span class="mc-rule mono">{{ g.rule }}</span>
      </div>
      <p v-if="g.message" class="mc-who" v-html="mcpMd(g.message)" />
      <p v-if="g.fix" class="mc-fix" v-html="mcpMd(g.fix)" />
      <template v-if="g.plain">
        <!-- Advice on the server alone has no tools to list. -->
        <McpList
          v-if="g.items.some((a) => a.tool !== undefined)"
          v-slot="{ shown, extraRef }"
          :items="g.items"
          :limit="30"
        >
          <ul class="mc-tools">
            <li v-for="(a, i) in shown" :key="i" :ref="extraRef(i)" tabindex="-1">
              <span class="mc-tn">{{ a.tool ?? "server" }}</span>
            </li>
          </ul>
        </McpList>
      </template>
      <McpList v-else v-slot="{ shown, extraRef }" :items="g.items" :limit="30">
        <ul class="mc-per">
          <li v-for="(a, i) in shown" :key="i" :ref="extraRef(i)" tabindex="-1">
            <span class="mc-tn">{{ a.tool ?? "server" }}</span>
            <span>
              <span v-if="!g.message" v-html="mcpMd(a.message)" />
              <template v-if="a.keys?.length">
                <code v-for="k in a.keys" :key="k" class="mc-key">{{ k }}</code>
              </template>
              <span v-if="adviceWhere(a)" class="mc-where">{{ adviceWhere(a) }}</span>
              <span v-if="!g.fix" class="mc-own" v-html="mcpMd(a.fix)" />
            </span>
          </li>
        </ul>
      </McpList>
    </li>
  </ol>
</template>
