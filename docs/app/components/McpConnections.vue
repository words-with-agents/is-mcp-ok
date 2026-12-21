<script setup lang="ts">
import { useIntersectionObserver, useResizeObserver } from "@vueuse/core";
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the connection diagram mounts in plain Vue during the form tests
import { ref, shallowRef, useTemplateRef } from "vue";
import { HOME_CLIENTS } from "../lib/mcp";

defineProps<{ active: number }>();
const art = useTemplateRef("art");
const paused = ref(false);
const drawing = shallowRef<ReturnType<typeof layout>>();
const period = 12.8;
const laneFor = (index: number) => Math.round((index * 5) / (HOME_CLIENTS.length - 1));

type Point = [number, number];
type Pulse = { start: string; finish: string; delay: string; still?: string; dash: string };
type Segment = { d: string; pulses: Pulse[] };
function layout(svg: SVGSVGElement) {
  const hero = svg.parentElement!;
  const bounds = svg.getBoundingClientRect();
  const { width: w, height: h } = bounds;
  function position(el: Element) {
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 - bounds.left,
      top: rect.top - bounds.top,
      bottom: rect.bottom - bounds.top,
    };
  }
  const title = position(hero.querySelector("h1")!).top;
  const form = position(hero.querySelector("form")!).top;
  const under = position(hero.querySelector(".mc-under")!).bottom;
  const mobile = w <= 850;
  // At narrower widths the mark moves above the headline instead of beside it.
  const small = w < 1190;
  const unit = small ? Math.min((title - 34) / 24, 7) : Math.min((form - 50) / 24, 12);
  const dx = (small ? w * 0.67 : Math.min(w - 165, w / 2 + 360)) - 12 * unit;
  const dy = (small ? title : form) / 2 - 12 * unit;
  const q = (x: number, y: number) => `${(dx + x * unit).toFixed(2)} ${(dy + y * unit).toFixed(2)}`;
  const start = Math.max(-dx / unit, -225 / unit);
  // Offset each bend along its normal so the six lines stay parallel through turns.
  function bend(offset: number, a: Point, b: Point, c: Point, e: Point) {
    let path = "";
    for (let i = 1; i <= 48; i++) {
      const v = i / 48,
        u = 1 - v;
      const x = u * u * u * a[0] + 3 * u * u * v * b[0] + 3 * u * v * v * c[0] + v * v * v * e[0];
      const y = u * u * u * a[1] + 3 * u * u * v * b[1] + 3 * u * v * v * c[1] + v * v * v * e[1];
      const tx = u * u * (b[0] - a[0]) + 2 * u * v * (c[0] - b[0]) + v * v * (e[0] - c[0]);
      const ty = u * u * (b[1] - a[1]) + 2 * u * v * (c[1] - b[1]) + v * v * (e[1] - c[1]);
      const k = offset / Math.hypot(tx, ty);
      path += " L " + q(x - ty * k, y + tx * k);
    }
    return path;
  }

  const radius = 3.34 * unit;
  const bridge = `M ${q(17.18, 3.98)} A ${radius} ${radius} 0 0 1 ${q(16.21, 6.48)} L ${q(12.5, 10.19)}`;
  const lanes = Array.from({ length: 6 }, (_, i) => {
    const t = (i - 2.5) * 0.32,
      d = t / Math.SQRT2;
    const r1 = (3.34 - t) * unit,
      r2 = (3.34 + t) * unit;
    const top = `M 0 ${dy + (6.45 + t) * unit} H ${Math.max(0, dx - 225)}${bend(t, [start, 6.45], [-10, 6.45], [-5, 18.25], [2, 11.25])} L ${q(11.49 + d, 1.76 + d)} A ${r1} ${r1} 0 0 1 ${q(16.21 - d, 6.48 - d)} L ${q(9.1 - d, 13.59 - d)}`;
    const mid = `M ${q(18.58 - d, 8.86 - d)} L ${q(11.58 - d, 15.86 - d)} A ${r1} ${r1} 0 0 1 ${q(6.86 + d, 11.14 + d)} L ${q(13.86 + d, 4.14 + d)}`;
    const end = `M ${q(16.21 - d, 6.48 - d)} A ${r2} ${r2} 0 0 1 ${q(20.93 + d, 11.2 + d)} L ${q(13.25 + d, 18.88 + d)}${bend(-t, [13.25, 18.88], [11.95, 20.18], [11.95, 21.48], [13.25, 22.78])}${bend(-t, [13.25, 22.78], [17, 26.53], [24, 16], [31, 16])} H ${w + 10}`;
    return [top, mid, end].map((d): Segment => ({ d, pulses: [] }));
  });
  const feeds = Array.from(hero.querySelectorAll(".mc-under li"), (logo, i): Segment => {
    const { x, bottom } = position(logo);
    const y = bottom + 5;
    const sy = Math.max(y, under + 5);
    const end = sy + Math.min((h - sy) * 0.6, 110) + (i - 4) * Math.min(5, (h - sy) * 0.059);
    const d = mobile
      ? `M ${x} ${i < 4 ? sy : y} V ${sy} C ${x} ${sy + (end - sy) * 0.8} ${Math.max(x * 0.33, x - 62)} ${end} -5 ${end}`
      : `M ${x} ${y} C ${x} ${y + (end - y) * 0.81} ${Math.max(w * 0.52, x - 181)} ${end} ${w * 0.46} ${end} C ${w * 0.29} ${end} ${w * 0.21} ${end - 83 + i * 2} -15 ${end - 5 + i * 4}`;
    return { d, pulses: [] };
  });

  // Each pulse travels one continuous distance, including the jump at the left edge.
  const dash = Math.min(43, w * 0.047);
  const clients = mobile ? [6, 4, 8, 5] : [5, 2, 8, 4];
  const ruler = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
  let fault;
  for (const [i, client] of clients.entries()) {
    const parts = [feeds[client]!, ...lanes[laneFor(client)]!];
    const lengths = parts.map(({ d }) => {
      ruler.setAttribute("d", d);
      return ruler.getTotalLength();
    });
    const travel = lengths.reduce((sum, n) => sum + n, dash);
    let offset = dash;
    for (const [j, part] of parts.entries()) {
      part.pulses.push({
        start: offset + "px",
        finish: offset - travel + "px",
        delay: (period * i) / clients.length + "s",
        still: i === j ? -lengths[j]! * 0.54 + "px" : undefined,
        dash: dash + " " + travel,
      });
      offset += lengths[j]!;
    }
    if (i === 0) {
      const marker = Math.min(lengths[1]! * 0.39, w * 0.31);
      ruler.setAttribute("d", parts[1]!.d);
      const point = ruler.getPointAtLength(marker);
      fault = {
        position: `translate(${point.x} ${point.y})`,
        arrival: (period * (lengths[0]! + marker)) / travel + "s",
        label: -Math.ceil(unit * 1.1 + (mobile ? 14 : 8)),
      };
    }
  }
  const layers = {
    feeds: feeds.map((feed) => [feed]),
    back: lanes.map((lane) => lane.slice(1)),
    front: lanes.map((lane) => lane.slice(0, 1)),
  };
  return { layers, bridge, width: unit * 1.6 + 6, fault };
}

useResizeObserver(art, () => {
  if (art.value) drawing.value = layout(art.value);
});
useIntersectionObserver(art, ([entry]) => {
  paused.value = !entry?.isIntersecting;
});
</script>

<template>
  <svg
    ref="art"
    class="hm-connections"
    :class="{ paused }"
    aria-hidden="true"
    fill="none"
    stroke-linecap="round"
    :style="{ '--period': period + 's' }"
  >
    <template v-if="drawing">
      <template v-for="(threads, layer) in drawing.layers" :key="layer">
        <path
          v-if="layer === 'front'"
          class="bridge"
          :stroke-width="drawing.width"
          :d="drawing.bridge"
        />
        <g
          v-for="(parts, index) in threads"
          :key="index"
          class="thread"
          :class="{
            lit: layer === 'feeds' ? active === index : active >= 0 && laneFor(active) === index,
          }"
        >
          <template v-for="(part, indexInLayer) in parts" :key="indexInLayer">
            <path :d="part.d" />
            <path
              v-for="(pulse, i) in part.pulses"
              :key="i"
              :d="part.d"
              class="pulse"
              :stroke-dasharray="pulse.dash"
              :style="{
                '--start': pulse.start,
                '--finish': pulse.finish,
                '--delay': pulse.delay,
                '--still': pulse.still,
              }"
            />
          </template>
        </g>
      </template>
      <g
        v-if="drawing.fault"
        :transform="drawing.fault.position"
        :style="{ '--arrival': drawing.fault.arrival }"
      >
        <g class="fault">
          <circle class="echo" r="6.5" />
          <circle class="ring" r="5.6" />
          <path class="cross" d="M-1.8 -1.8L1.8 1.8M-1.8 1.8L1.8 -1.8" />
          <text text-anchor="middle" :y="drawing.fault.label">MCP0005</text>
        </g>
      </g>
    </template>
  </svg>
</template>
