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
  const q = (x: number, y: number): Point => [dx + x * unit, dy + y * unit];
  const line = (points: Point[]) =>
    "M" + points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L");
  const start = Math.max(-dx / unit, -225 / unit);
  // Offset each bend along its normal so the six lines stay parallel through turns.
  function bend(offset: number, a: Point, b: Point, c: Point, e: Point) {
    return Array.from({ length: 48 }, (_, i): Point => {
      const v = (i + 1) / 48,
        u = 1 - v;
      const x = u * u * u * a[0] + 3 * u * u * v * b[0] + 3 * u * v * v * c[0] + v * v * v * e[0];
      const y = u * u * u * a[1] + 3 * u * u * v * b[1] + 3 * u * v * v * c[1] + v * v * v * e[1];
      const tx = u * u * (b[0] - a[0]) + 2 * u * v * (c[0] - b[0]) + v * v * (e[0] - c[0]);
      const ty = u * u * (b[1] - a[1]) + 2 * u * v * (c[1] - b[1]) + v * v * (e[1] - c[1]);
      const k = offset / Math.hypot(tx, ty);
      return [x - ty * k, y + tx * k];
    });
  }
  // The shorter way round, clockwise.
  function arc(r: number, a: Point, b: Point) {
    const half = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    const k = Math.sqrt(r * r - half * half) / (2 * half);
    const x = (a[0] + b[0]) / 2 - (b[1] - a[1]) * k,
      y = (a[1] + b[1]) / 2 + (b[0] - a[0]) * k;
    return Array.from({ length: 25 }, (_, i): Point => {
      const turn = (Math.asin(half / r) * i) / 12;
      const cos = Math.cos(turn),
        sin = Math.sin(turn);
      return [x + (a[0] - x) * cos - (a[1] - y) * sin, y + (a[0] - x) * sin + (a[1] - y) * cos];
    });
  }

  const radius = 3.34 * unit;
  const bridge = `M ${q(17.18, 3.98)} A ${radius} ${radius} 0 0 1 ${q(16.21, 6.48)} L ${q(12.5, 10.19)}`;
  const lanes = Array.from({ length: 6 }, (_, i) => {
    const t = (i - 2.5) * 0.32,
      d = t / Math.SQRT2;
    const r1 = (3.34 - t) * unit,
      r2 = (3.34 + t) * unit;
    const top: Point[] = [
      [0, dy + (6.45 + t) * unit],
      [Math.max(0, dx - 225), dy + (6.45 + t) * unit],
      ...bend(t * unit, q(start, 6.45), q(-10, 6.45), q(-5, 18.25), q(2, 11.25)),
      ...arc(r1, q(11.49 + d, 1.76 + d), q(16.21 - d, 6.48 - d)),
      q(9.1 - d, 13.59 - d),
    ];
    const mid: Point[] = [
      q(18.58 - d, 8.86 - d),
      ...arc(r1, q(11.58 - d, 15.86 - d), q(6.86 + d, 11.14 + d)),
      q(13.86 + d, 4.14 + d),
    ];
    const end: Point[] = [
      ...arc(r2, q(16.21 - d, 6.48 - d), q(20.93 + d, 11.2 + d)),
      q(13.25 + d, 18.88 + d),
      ...bend(-t * unit, q(13.25, 18.88), q(11.95, 20.18), q(11.95, 21.48), q(13.25, 22.78)),
      ...bend(-t * unit, q(13.25, 22.78), q(17, 26.53), q(24, 16), q(31, 16)),
      [w + 10, dy + (16 - t) * unit],
    ];
    return [top, mid, end];
  });
  const feeds = Array.from(hero.querySelectorAll(".mc-under li"), (logo, i): Point[] => {
    const { x, bottom } = position(logo);
    const y = bottom + 5;
    const sy = Math.max(y, under + 5);
    const end = sy + Math.min((h - sy) * 0.6, 110) + (i - 4) * Math.min(5, (h - sy) * 0.059);
    if (mobile)
      return [
        [x, i < 4 ? sy : y],
        [x, sy],
        ...bend(
          0,
          [x, sy],
          [x, sy + (end - sy) * 0.8],
          [Math.max(x * 0.33, x - 62), end],
          [-5, end],
        ),
      ];
    const middle: Point = [w * 0.46, end];
    return [
      [x, y],
      ...bend(0, [x, y], [x, y + (end - y) * 0.81], [Math.max(w * 0.52, x - 181), end], middle),
      ...bend(0, middle, [w * 0.29, end], [w * 0.21, end - 83 + i * 2], [-15, end - 5 + i * 4]),
    ];
  });

  // Each pulse travels one continuous distance, including the jump at the left edge.
  // Browsers repaint the whole drawing for a moving dash but not for a transform, so a pulse is a
  // row of bars short enough to follow the bends.
  const dash = Math.min(43, w * 0.047);
  const bar = dash / 6;
  const width = unit * 1.6 + 6;
  const clients = mobile ? [6, 4, 8, 5] : [5, 2, 8, 4];
  const [bendX, bendY] = q(13.85, 4.12);
  let fault;
  const pulses = [];
  for (const [i, client] of clients.entries()) {
    const lane = laneFor(client);
    const parts = [feeds[client]!, ...lanes[lane]!];
    const lengths = parts.map((points) => {
      let length = 0;
      return points.map(([x, y], n) => {
        const [px, py] = points[n - 1] ?? [x, y];
        return (length += Math.hypot(x - px, y - py));
      });
    });
    const travel = lengths.reduce((sum, at) => sum + at.at(-1)!, dash);
    const seconds = (distance: number) => (period * distance) / travel;
    let frames = "";
    let offset = 0;
    let still = 0;
    for (const [j, points] of parts.entries()) {
      const length = lengths[j]!.at(-1)!;
      for (const [n, [x, y]] of points.entries()) {
        // Two keyframes at one offset merge, so a part ends just before the next one starts.
        const last = n === points.length - 1 ? 0.001 : 0;
        const at = (((offset + lengths[j]![n]!) / travel) * 100 - last).toFixed(3);
        // The last part starts under the bridge, whose bend is centred here. Bars wait off-screen.
        if (j === 3 && Math.hypot(x - bendX, y - bendY) < radius + (width + bar) / 2) {
          frames += `${at}%{transform:translate(${-bar}px);animation-timing-function:step-end}`;
          continue;
        }
        const from = points[n - 1] ?? [x, y];
        const to = points[n + 1] ?? [x, y];
        const size = Math.hypot(to[0] - from[0], to[1] - from[1]);
        // A feed on a phone can start with a point twice, which has no direction.
        if (!size) continue;
        const cos = ((to[0] - from[0]) / size).toFixed(4);
        const sin = ((to[1] - from[1]) / size).toFixed(4);
        frames += `${at}%{transform:matrix(${cos},${sin},${-sin},${cos},${x.toFixed(2)},${y.toFixed(2)})}`;
      }
      if (i === j) still = seconds(offset + length * 0.54 + dash);
      offset += length;
    }
    // Past the right edge until the next round.
    frames += `100%{transform:translate(${w + bar}px)}`;
    if (i === 0) {
      const marker = Math.min(lengths[1]!.at(-1)! * 0.39, w * 0.31);
      const ruler = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
      ruler.setAttribute("d", line(parts[1]!));
      const point = ruler.getPointAtLength(marker);
      fault = {
        position: `translate(${point.x} ${point.y})`,
        arrival: seconds(lengths[0]!.at(-1)! + marker) + "s",
        label: -Math.ceil(unit * 1.1 + (mobile ? 14 : 8)),
      };
    }
    const bars = Array.from({ length: 6 }, (_, k) => {
      const lag = seconds((k + 0.5) * bar);
      return { delay: (period * i) / clients.length + lag + "s", still: lag - still + "s" };
    });
    pulses.push({ lane, bars, frames });
  }
  const layers = {
    feeds: feeds.map((feed) => [line(feed)]),
    back: lanes.map((lane) => lane.slice(1).map(line)),
    front: lanes.map((lane) => lane.slice(0, 1).map(line)),
  };
  const keyframes = pulses.map(({ frames }, i) => `@keyframes hm-travel-${i}{${frames}}`).join("");
  return { layers, bridge, width, fault, pulses, bar: `M${-bar / 2} 0h${bar}`, keyframes };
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
          <path v-for="(d, i) in parts" :key="i" :d="d" />
        </g>
      </template>
      <component :is="'style'">{{ drawing.keyframes }}</component>
      <g
        v-for="(pulse, i) in drawing.pulses"
        :key="i"
        class="pulse"
        :class="{ lit: active >= 0 && laneFor(active) === pulse.lane }"
        :style="{ '--travel': 'hm-travel-' + i }"
      >
        <path
          v-for="(bar, k) in pulse.bars"
          :key="k"
          :d="drawing.bar"
          :style="{ '--delay': bar.delay, '--still': bar.still }"
        />
      </g>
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
