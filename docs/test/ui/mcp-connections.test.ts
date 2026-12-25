// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { afterEach, expect, it, vi } from "vite-plus/test";
import McpConnections from "../../app/components/McpConnections.vue";
import { HOME_CLIENTS } from "../../app/lib/mcp";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("moves pulses by transform alone, so an idle home page repaints nothing", async () => {
  let resize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: () => void) {
        resize = run;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [x, y, width, height] = this.matches("svg")
      ? [0, 0, 1280, 660]
      : this.matches("li")
        ? [768 + 30 * Array.from(this.parentElement!.children).indexOf(this), 444, 26, 26]
        : this.matches("h1")
          ? [128, 218, 600, 56]
          : [128, 366, 1024, 54];
    return new DOMRect(x, y, width, height);
  });
  // happy-dom draws no paths.
  Object.assign(SVGElement.prototype, {
    getTotalLength: () => 1000,
    getPointAtLength: (x: number) => ({ x, y: 0 }),
  });

  const root = document.createElement("div");
  const app = createApp({
    render: () => [
      h("h1"),
      h("form"),
      h(
        "ul",
        { class: "mc-under" },
        HOME_CLIENTS.map(() => h("li")),
      ),
      h(McpConnections, { active: -1 }),
    ],
  });
  app.mount(root);
  resize();
  await nextTick();

  expect(root.querySelectorAll(".pulse")).toHaveLength(4);
  expect(root.querySelectorAll("[stroke-dasharray]")).toHaveLength(0);
  const travels = root.querySelector("style")!.textContent.split("@keyframes ").slice(1);
  expect(travels).toHaveLength(4);
  for (const travel of travels) {
    const frames = Array.from(travel.matchAll(/([\d.]+)%\{([^}]*)\}/g), ([, at, css]) => ({
      at: Number(at),
      css: css!,
    }));
    expect(frames.at(-1)!.at).toBe(100);
    for (const [i, { at, css }] of frames.entries()) {
      expect(css).toMatch(/^transform:(matrix|translate)\([-\d.,px]+\)/);
      // Browsers disagree on two keyframes at one offset.
      if (i) expect(at).toBeGreaterThan(frames[i - 1]!.at);
    }
  }
  app.unmount();
});
