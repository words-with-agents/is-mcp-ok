// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import {
  McpClient,
  type McpClientAdapter,
  type McpConnection,
  type McpItem,
} from "is-mcp-ok/console";
import { createApp, h, nextTick, reactive, type Slots } from "vue";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

const account: McpConnection = {
  id: "ada",
  url: "https://example.org/mcp",
  label: "Ada",
  status: "connected",
};
const tool = {
  name: "echo",
  inputSchema: {
    type: "object",
    properties: { count: { type: "number", default: 1 }, extra: { type: "object" } },
    required: ["count"],
  },
};

function mount(
  props: {
    client?: McpClientAdapter;
    report?: ReturnType<typeof mcpReport>;
    selected?: string;
  },
  slots?: Slots,
) {
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(() => h(McpClient, props, slots));
  app.mount(root);
  onTestFinished(() => {
    app.unmount();
    root.remove();
  });
  async function click(selector: string) {
    const button = root.querySelector<HTMLButtonElement>(selector);
    expect(button, selector).toBeTruthy();
    button!.click();
    await nextTick();
  }
  async function view(name: string) {
    const button = [...root.querySelectorAll<HTMLButtonElement>(".mc-rail nav button")].find((b) =>
      b.textContent.trim().startsWith(name),
    );
    expect(button, name).toBeTruthy();
    button!.click();
    await nextTick();
  }
  async function ready() {
    await vi.waitFor(() => expect(root.querySelector(".mc-entry")).toBeTruthy());
  }
  return { root, click, view, ready };
}

it("opens saved reports in Doctor and follows a tool finding without a transport", async () => {
  const { root, click, view } = mount({ report: mcpReport({ tools: [tool] }) });
  expect(root.querySelector("nav [aria-current]")?.textContent).toContain("Doctor");
  expect(root.querySelector("[role=status]")?.textContent).toContain("1 tool");
  await view("Tools");
  await click(".mc-entry");
  expect(root.querySelector(".mc-run")).toBeNull();
  await click(".mc-detail .mc-more");
  await nextTick();
  expect(root.querySelector("nav [aria-current]")?.textContent).toContain("Doctor");
  expect(root.querySelector(".mc-prob[data-on]")).toBeTruthy();
});

it("keeps the call and its input across Doctor without listing or calling again", async () => {
  const list = vi.fn(async () => [tool, { ...tool, name: "second" }]);
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({
    durationMs: 3,
    result: { content: [{ type: "text", text: "hello" }] },
  }));
  const { root, click, view, ready } = mount({ client: { connections: [account], list, call } });
  await ready();
  await click(".mc-entry");
  await click(".mc-run");
  expect(call).not.toHaveBeenCalled();
  const field = root.querySelector<HTMLInputElement>("input[type=number]")!;
  field.value = "2";
  field.dispatchEvent(new Event("input"));
  const extra = root.querySelector("textarea")!;
  extra.value = "{";
  extra.dispatchEvent(new Event("input"));
  extra.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
  expect(call).not.toHaveBeenCalled();
  extra.value = "";
  extra.dispatchEvent(new Event("input"));
  await click(".mc-run");
  expect(call).toHaveBeenCalledWith(
    { id: "ada", tool: "echo", arguments: { count: 2 } },
    expect.any(AbortSignal),
  );
  expect(call.mock.calls[0]![0].arguments).toStrictEqual({ count: 2 });
  await view("Doctor");
  expect(root.querySelector("[aria-label='Result compatibility']")).toBeTruthy();
  await view("Tools");
  expect(root.querySelector(".mc-results")?.textContent).toContain("hello");
  expect(field.value).toBe("2");
  await click(".mc-entry:last-child");
  expect(root.querySelector<HTMLInputElement>("input[type=number]")?.value).toBe("");
  expect(root.querySelector(".mc-results")).toBeNull();
  await click(".mc-run");
  expect(list).toHaveBeenCalledOnce();
  expect(call).toHaveBeenCalledOnce();
});

it("lets the host edit arguments defined through allOf", async () => {
  const inputSchema = { type: "object", allOf: [tool.inputSchema] };
  const list = async () => [{ name: tool.name, inputSchema }];
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const { click, ready } = mount(
    { client: { connections: [account], list, call } },
    {
      arguments: ({ update }) => [
        h("button", { class: "edit-count", onClick: () => update({ count: 3 }) }),
      ],
    },
  );
  await ready();
  await click(".mc-entry");
  await click(".edit-count");
  await click(".mc-run");
  expect(call.mock.calls[0]![0].arguments).toStrictEqual({ count: 3 });
});

it("drops previous results and removed arguments when a tool changes on reload", async () => {
  const list = vi
    .fn<McpClientAdapter["list"]>()
    .mockResolvedValueOnce([tool])
    .mockResolvedValue([{ name: tool.name, inputSchema: { type: "object" } }]);
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const { root, click, ready } = mount({ client: { connections: [account], list, call } });
  await ready();
  await click(".mc-entry");
  const field = root.querySelector<HTMLInputElement>("input[type=number]")!;
  field.value = "2";
  field.dispatchEvent(new Event("input"));
  await click(".mc-run");
  expect(root.querySelector(".mc-results")).toBeTruthy();
  await click(".mc-reload");
  await vi.waitFor(() => expect(root.querySelector("input[type=number]")).toBeNull());
  expect(root.querySelector(".mc-results")).toBeNull();
  await click(".mc-run");
  expect(call.mock.calls[1]![0].arguments).toStrictEqual({});
});

it("drops a stale list when the account changes and respects missing capabilities", async () => {
  const pending = Promise.withResolvers<McpItem[]>();
  const list = vi.fn<McpClientAdapter["list"]>(async ({ id }) =>
    id === account.id ? pending.promise : [tool],
  );
  const peer = {
    ...account,
    id: "max",
    label: "Max",
    server: { name: "Demo", capabilities: { tools: true } },
  };
  const { root, click, ready } = mount({ client: { connections: [account, peer], list } });
  await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
  await click(".mc-accounts > button");
  await click("aside button:not([aria-current])");
  await ready();
  expect(list.mock.calls[0]![1].aborted).toBe(true);
  pending.resolve([{ name: "private" }]);
  await nextTick();
  expect(root.textContent).not.toContain("private");
  expect(root.querySelector(".mc-rail nav")?.textContent).not.toContain("Prompts");
  await click(".mc-entry");
  expect(root.querySelector(".mc-run")).toBeNull();
});

it("lists resource templates after resources and limits Skills to skill files", async () => {
  const resources = Promise.withResolvers<McpItem[]>();
  const list = vi.fn<McpClientAdapter["list"]>(async ({ kind }) => {
    if (kind === "resources") return resources.promise;
    if (kind === "resource-templates") return [{ name: "doc", uriTemplate: "doc://{id}" }];
    return [tool];
  });
  const { root, click, view, ready } = mount({
    client: { connections: [account], list, read: async () => ({ durationMs: 0 }) },
  });
  await ready();
  await view("Resources");
  expect(list.mock.calls.map(([request]) => request.kind)).toEqual(["tools", "resources"]);
  resources.resolve([
    { name: "readme", uri: "docs:readme" },
    { name: "billing", uri: "skill://billing/SKILL.md" },
  ]);
  await ready();
  await click(".mc-entry:last-child");
  expect(root.querySelector<HTMLInputElement>(".mc-input input")?.value).toBe("doc://{id}");
  await view("Skills");
  await ready();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(1);
  expect(root.querySelector(".mc-entry")?.textContent).toContain("skill://billing/SKILL.md");
  expect(list.mock.calls.map(([request]) => request.kind)).toEqual([
    "tools",
    "resources",
    "resource-templates",
    "resources",
  ]);
});

it("offers an explicit choice when the only selected account loses access", async () => {
  const connections = reactive<McpConnection[]>([
    account,
    { ...account, id: "bob", label: "Bob" },
    {
      ...account,
      id: "liz",
      label: "Liz",
      server: { name: "Other", capabilities: { tools: false } },
    },
  ]);
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const { root, click, ready } = mount({
    client: { connections, list: async () => [{ name: "echo" }], call },
  });
  await ready();
  await click(".mc-entry");
  const group = '[aria-label="Run as"]';
  expect(root.querySelector(group)?.textContent).not.toContain("Liz");
  await click(group + " button[aria-pressed=false]");
  await click(group + " button[aria-pressed=true]");
  connections[1]!.status = "signed-out";
  await nextTick();
  expect(root.querySelector<HTMLButtonElement>(".mc-run")?.disabled).toBe(true);
  expect(root.querySelector(group)?.textContent).not.toContain("Bob");
  expect(call).not.toHaveBeenCalled();
  await click(group + " button[aria-pressed=false]");
  await click(".mc-run");
  expect(call.mock.calls[0]![0].id).toBe("ada");
});
