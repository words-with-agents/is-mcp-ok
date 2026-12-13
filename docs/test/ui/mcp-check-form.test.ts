// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { mcpReport } from "is-mcp-ok";
import { mode } from "../setup";
import Mcp from "../../app/components/Mcp.vue";
import type { McpCheck, McpCheckError } from "../../app/lib/mcp";

const URL = "https://mcp.example.com/some/team/long-endpoint";
const HTTP_URL = URL.replace("https:", "http:");

let unmount: (() => void) | undefined;
afterEach(() => unmount?.());

function mount() {
  const props = reactive<{
    url: string;
    error?: McpCheckError;
    pending?: boolean;
    result?: McpCheck;
  }>({ url: "" });
  const onCheck = vi.fn<(url: string) => void>((url) => {
    props.url = url;
    props.error = url === HTTP_URL ? { code: "not-https" } : undefined;
  });
  const onRestart = () => {
    props.url = "";
    props.error = undefined;
  };
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp({ render: () => h(Mcp, { ...props, onCheck, onRestart }) });
  app.mount(root);
  unmount = () => {
    app.unmount();
    root.remove();
  };
  const input = () => root.querySelector<HTMLInputElement>("#mcp-url");
  function submit(url: string) {
    const field = input()!;
    field.value = url;
    field.dispatchEvent(new Event("input"));
    field.form!.requestSubmit();
    return nextTick();
  }
  return { root, props, input, submit, onCheck };
}

describe("checking a server from the URL form", () => {
  it("ignores blank input and checks the chosen example directly", async () => {
    const { root, submit, onCheck } = mount();
    await submit("   ");
    expect(onCheck).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>(".mc-try button")!.click();
    expect(onCheck).toHaveBeenCalledExactlyOnceWith("https://mcp.deepwiki.com/mcp");
  });

  it("keeps the example heading and endpoint in place when the report arrives", async () => {
    const { root, props } = mount();
    props.pending = true;
    props.url = "https://nuxt.com/mcp";
    await nextTick();
    const heading = root.querySelector("h1");
    const endpoint = root.querySelector(".mc-endpoint");
    expect(heading?.textContent?.trim()).toBe("Nuxt");
    expect(endpoint?.textContent).toBe("nuxt.com/mcp");

    props.pending = false;
    props.result = { ...mcpReport({ tools: [] }), server: { name: "Nuxt", version: "1.0" } };
    await nextTick();
    expect(root.querySelector("h1")).toBe(heading);
    expect(root.querySelector(".mc-endpoint")).toBe(endpoint);
    expect(heading?.textContent).toContain("1.0");
    expect(root.querySelector(".mc-meta")?.textContent).toBe("0 tools");
  });

  it("saves the theme through Nuxt colour mode for subsequent navigations", () => {
    const { root } = mount();
    root.querySelector<HTMLButtonElement>('[aria-label="Use dark theme"]')!.click();
    expect(mode.preference).toBe("dark");
    mode.preference = "light";
  });

  it("keeps the failed URL editable and submits the correction", async () => {
    const { root, input, submit, onCheck } = mount();
    await submit(HTTP_URL);
    expect(root.querySelector(".mc-state h2")?.textContent).toBe("Use an https URL");
    expect(input()?.value).toBe(HTTP_URL);

    await submit(URL);
    expect(onCheck).toHaveBeenLastCalledWith(URL);
    expect(input()).toBeNull();
  });

  it("keeps the form blank when history returns to the reset state", async () => {
    const { root, props, input, submit } = mount();
    await submit(URL);
    root.querySelector<HTMLButtonElement>(".site .mc-reset")!.click();
    await nextTick();
    expect(input()?.value).toBe("");

    props.url = URL;
    await nextTick();
    expect(input()).toBeNull();
    props.url = "";
    await nextTick();
    expect(input()?.value).toBe("");
  });
});
