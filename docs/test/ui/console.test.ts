// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import { McpConsole, McpExplorer, type McpItem } from "is-mcp-ok/console";
import { createApp, h, nextTick, shallowRef } from "vue";
import { expect, it, vi } from "vite-plus/test";

it("opens a tool and its fix without changing the host's route or making a request", async () => {
  const report = mcpReport({
    tools: [
      {
        name: "read",
        inputSchema: { type: "object", properties: { count: { type: "number", default: 1 } } },
      },
    ],
  });
  history.replaceState(null, "", "/app#host");
  const fetch = vi.spyOn(window, "fetch");
  const root = document.createElement("div");
  const app = createApp(McpConsole, { report, showTools: true });
  try {
    app.mount(root);
    const click = async (label: string) => {
      const button = [...root.querySelectorAll("button")].find((button) =>
        button.textContent.trim().startsWith(label),
      );
      expect(button, label).toBeDefined();
      button!.click();
      await nextTick();
    };
    await click("Tools");
    await click("read");
    expect(root.querySelector(".mc-detail")?.textContent).toContain("Claude tokens");
    await click("MCP0008");
    expect(root.querySelector(".mc-tabs [aria-pressed=true]")?.textContent).toMatch(
      /Clients|Fixes/,
    );
    expect(root.querySelector(".mc-prob[data-on]")).toBeTruthy();
    expect(root.querySelector("[aria-label^='Copy a link']")).toBeNull();
    expect(location.hash).toBe("#host");
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    app.unmount();
    fetch.mockRestore();
  }
});

it("filters templates and selects the URI when resource names repeat", async () => {
  const root = document.createElement("div");
  const select = vi.fn();
  const uriTemplate = "docs:{workspace}/{project}/{directory}/{subdirectory}/{path}";
  const app = createApp({
    render: () =>
      h(McpExplorer, {
        items: [{ name: "doc", uri: "docs:home" }],
        templates: [{ name: "doc", uriTemplate }],
        kind: "resources",
        "onUpdate:selected": select,
      }),
  });
  try {
    app.mount(root);
    const input = root.querySelector("input")!;
    input.value = "PATH";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    expect(root.querySelectorAll(".mc-entry")).toHaveLength(1);
    root.querySelector<HTMLButtonElement>(".mc-entry")!.click();
    expect(select).toHaveBeenCalledWith(uriTemplate);
    await nextTick();
    expect(root.querySelector(".mc-detail header code")?.textContent).toBe(uriTemplate);
  } finally {
    app.unmount();
  }
});

it("shows skill labels and selects a skill by URI", async () => {
  const root = document.createElement("div");
  document.body.append(root);
  const uri = "skill://billing/SKILL.md";
  const items = shallowRef<McpItem[]>([]);
  const app = createApp({
    render: () => h(McpExplorer, { kind: "skills", items: items.value }),
  });
  try {
    app.mount(root);
    expect(root.querySelector("input")?.getAttribute("aria-label")).toBe("Filter skills");
    expect(root.textContent).toContain("This server lists no skills.");
    items.value = [{ name: "SKILL.md", title: "Billing", uri }];
    await nextTick();
    expect(root.textContent).toContain("Choose a skill to inspect it.");
    const row = root.querySelector<HTMLButtonElement>(".mc-entry")!;
    expect(row.querySelector("strong")?.textContent).toBe("Billing");
    expect(row.querySelector("span")?.textContent).toBe(uri);
    row.click();
    await nextTick();
    expect(root.querySelector(".mc-detail header code")?.textContent).toBe(uri);
    const back = root.querySelector<HTMLButtonElement>(".mc-back")!;
    expect(back.textContent).toContain("All skills");
    back.click();
    await nextTick();
    expect(document.activeElement).toBe(row);
  } finally {
    app.unmount();
    root.remove();
  }
});

it.each([true, false])("moves focus only when the Back button is visible (%s)", async (narrow) => {
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(McpExplorer, { items: [{ name: "first" }, { name: "second" }] });
  const boxes = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (
    this: HTMLElement,
  ) {
    return (this.matches(".mc-back") && !narrow ? [] : [new DOMRect()]) as unknown as DOMRectList;
  });
  try {
    app.mount(root);
    const row = root.querySelectorAll<HTMLButtonElement>(".mc-entry")[1]!;
    row.focus();
    row.click();
    await nextTick();
    const back = root.querySelector<HTMLButtonElement>(".mc-back")!;
    expect(document.activeElement).toBe(narrow ? back : row);
    if (narrow) {
      back.click();
      await nextTick();
      expect(document.activeElement).toBe(row);
    }
  } finally {
    boxes.mockRestore();
    app.unmount();
    root.remove();
  }
});

it("reserves the detail column only when the server lists an item", async () => {
  const root = document.createElement("div");
  const items = shallowRef<McpItem[]>([]);
  const app = createApp({ render: () => h(McpExplorer, { items: items.value }) });
  try {
    app.mount(root);
    expect(root.querySelector(".mc-empty-list")).toBeTruthy();
    items.value = [{ name: "echo" }];
    await nextTick();
    expect(root.querySelector(".mc-empty-list")).toBeNull();
    expect(root.querySelector(".mc-entry")?.textContent).toContain("echo");
  } finally {
    app.unmount();
  }
});

it("paginates long explorer lists and unfolds to reach a selected item", async () => {
  const root = document.createElement("div");
  const items = Array.from({ length: 250 }, (_, i) => ({ name: `tool_${i}` }));
  const app = createApp({ render: () => h(McpExplorer, { items, selected: "tool_150" }) });
  try {
    app.mount(root);
    expect(root.querySelectorAll(".mc-entry")).toHaveLength(200);
    expect(root.querySelector(".mc-entry[aria-current]")?.textContent).toContain("tool_150");
    root.querySelector<HTMLButtonElement>(".mc-more")!.click();
    await nextTick();
    expect(root.querySelectorAll(".mc-entry")).toHaveLength(250);
  } finally {
    app.unmount();
  }
});
