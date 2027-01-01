// @vitest-environment happy-dom
import { mcpReport } from "is-mcp-ok";
import {
  McpClient,
  type McpClientAdapter,
  type McpCatalogEntry,
  type McpConnection,
  type McpItem,
} from "is-mcp-ok/console";
import { createApp, h, nextTick, reactive, shallowRef, type Slots } from "vue";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

// happy-dom has no FontFaceSet. Comark listens for font loads to measure line wrapping.
Object.defineProperty(document, "fonts", { value: new EventTarget(), configurable: true });

const account: McpConnection = {
  id: "ada",
  url: "https://example.org/mcp",
  label: "Ada",
  server: { name: "Demo", capabilities: { tools: true } },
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
    onCatalog?: (entries: McpCatalogEntry[]) => void;
    report?: ReturnType<typeof mcpReport>;
    selected?: string;
    view?: string;
    "onUpdate:view"?: (view: string | undefined) => void;
    "onUpdate:selected"?: (key: string | undefined) => void;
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
  await click(".mc-entry");
  expect(root.querySelector(".mc-results")?.textContent).toContain("hello");
  expect(field.value).toBe("2");
  await click(".mc-catalog-row:last-child .mc-entry");
  expect(root.querySelector<HTMLInputElement>("input[type=number]")?.value).toBe("");
  expect(root.querySelector(".mc-results")).toBeNull();
  await click(".mc-run");
  expect(list).toHaveBeenCalledOnce();
  expect(call).toHaveBeenCalledOnce();
});

it("keeps the layout of a result while Doctor or Token cost is open", async () => {
  const call = async () => ({
    durationMs: 3,
    result: { content: [{ type: "text", text: "hello" }] },
  });
  const { root, click, view, ready } = mount({
    client: { connections: [account], list: async () => [tool], call },
  });
  await ready();
  await click(".mc-entry");
  await click(".mc-tool-tabs button:last-child");
  const field = root.querySelector<HTMLInputElement>("input[type=number]")!;
  field.value = "2";
  field.dispatchEvent(new Event("input"));
  await click(".mc-run");
  // The innermost element: a result rebuilt inside the same section would replace it.
  const answer = () =>
    [...root.querySelectorAll(".mc-results *")].findLast((el) => el.textContent.trim() === "hello");
  await vi.waitFor(() => expect(answer()).toBeTruthy());
  const shown = answer();
  const section = root.querySelector<HTMLElement>(".mc-operation")!;
  section.getBoundingClientRect = () => new DOMRect(0, 0, 848.34375, 400);
  for (const page of ["Doctor", "Token cost"]) {
    await view(page);
    // `display: none` drops the layout, and so does a width that differs by a fraction of a pixel.
    expect(section.style.display).not.toBe("none");
    expect(section.classList.contains("mc-away")).toBe(true);
    expect(section.style.getPropertyValue("--mc-width")).toBe("848.34375px");
    await click(".mc-entry");
    expect(root.querySelector(".mc-operation")).toBe(section);
    expect(answer() === shown, `the result was rebuilt after ${page}`).toBe(true);
    expect(section.classList.contains("mc-away")).toBe(false);
  }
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
  await click(".mc-tool-tabs button:last-child");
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
  await click(".mc-tool-tabs button:last-child");
  const field = root.querySelector<HTMLInputElement>("input[type=number]")!;
  field.value = "2";
  field.dispatchEvent(new Event("input"));
  await click(".mc-run");
  expect(root.querySelector(".mc-results")).toBeTruthy();
  await click('[aria-label="Refresh catalog"]');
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
  const index = root.querySelector<HTMLElement>(".mc-index")!;
  expect(index.style.display).not.toBe("none");
  expect(index.querySelector(".mc-loading")).toBeTruthy();
  await click(".mc-accounts > button");
  await click("aside button:not([aria-current])");
  await ready();
  expect(list.mock.calls[0]![1].aborted).toBe(true);
  pending.resolve([{ name: "private" }]);
  await nextTick();
  expect(root.textContent).not.toContain("private");
  expect(root.querySelector(".mc-index .mc-loading")).toBeNull();
  expect(root.querySelector(".mc-rail nav")?.textContent).not.toContain("Prompts");
  await click(".mc-entry");
  expect(root.querySelector(".mc-run")).toBeNull();
});

it("keeps templates usable and opens SKILL.md from the shared resource list", async () => {
  const resources = Promise.withResolvers<McpItem[]>();
  const list = vi.fn<McpClientAdapter["list"]>(async ({ kind }) => {
    if (kind === "resources") return resources.promise;
    if (kind === "resource-templates") return [{ name: "doc", uriTemplate: "doc://{id}" }];
    return [tool];
  });
  const read = vi.fn<NonNullable<McpClientAdapter["read"]>>(async () => ({ durationMs: 0 }));
  const { root, click, ready } = mount({
    client: {
      connections: [
        { ...account, server: { name: "Demo", capabilities: { resources: true, tools: true } } },
      ],
      list,
      read,
    },
  });
  await ready();
  expect(list.mock.calls.map(([input]) => input.kind)).toEqual(["tools", "resources"]);
  resources.resolve([
    { name: "note", uri: "skill://billing/docs/note.md" },
    { name: "billing", uri: "skill://billing/SKILL.md" },
  ]);
  await vi.waitFor(() => expect(root.querySelector('[title="billing"]')).toBeTruthy());
  await click('[title="doc://{id}"]');
  expect(root.querySelector<HTMLInputElement>(".mc-input input")?.value).toBe("doc://{id}");
  expect(read).not.toHaveBeenCalled();
  await click('[title="billing"]');
  await nextTick();
  expect(read).toHaveBeenCalledWith(
    { id: "ada", uri: "skill://billing/SKILL.md" },
    expect.any(AbortSignal),
  );
  await click('[aria-label="Files in billing"]');
  expect(root.querySelector(".mc-files")?.textContent).toContain("docs/note.md");
  expect(list.mock.calls.filter(([input]) => input.kind === "resources")).toHaveLength(1);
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

it("can retry one list without dropping another, and shows the submitted input without any session details", async () => {
  const list = vi
    .fn<McpClientAdapter["list"]>()
    .mockResolvedValueOnce([{ name: "hello", inputSchema: { type: "object", properties: {} } }])
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([{ name: "translate" }]);
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({
    durationMs: 37,
    result: { content: [{ type: "text", text: "hello" }] },
  }));
  const { root, click, ready, view } = mount({
    client: {
      connections: [
        { ...account, server: { name: "Demo", capabilities: { tools: true, prompts: true } } },
      ],
      list,
      call,
    },
  });
  await ready();
  expect(root.querySelector("[aria-label=Arguments]")).toBeNull();
  await click("[role=alert] button");
  await vi.waitFor(() => expect(root.querySelector('[title="translate"]')).toBeTruthy());
  expect(list.mock.calls.map(([input]) => input.kind)).toEqual(["tools", "prompts", "prompts"]);
  await click(".mc-run");
  await vi.waitFor(() => expect(root.querySelector(".mc-result")).toBeTruthy());
  expect(root.querySelector(".mc-result [role=status]")?.textContent).toContain("37 ms");
  // Hidden JSON and Request tabs stay unmounted until selected.
  expect(root.querySelector(".mc-result .mc-json")).toBeNull();
  const tabButtons = root.querySelectorAll<HTMLButtonElement>(".mc-result .ct-tab");
  tabButtons[1]!.click();
  await vi.waitFor(() =>
    expect(root.querySelector(".mc-result .mc-json button")?.getAttribute("aria-expanded")).toBe(
      "true",
    ),
  );
  tabButtons[2]!.click();
  const tabs = root.querySelectorAll(".mc-result [role=tabpanel]");
  await vi.waitFor(() => expect(tabs[2]!.querySelector("code")).toBeTruthy());
  expect(JSON.parse(tabs[2]!.querySelector("code")!.textContent)).toEqual({
    method: "tools/call",
    params: { name: "hello", arguments: {} },
  });
  await view("Token cost");
  expect(root.querySelector(".mc-costs")?.textContent).toContain("output tokens");
  expect(call).toHaveBeenCalledOnce();
});
it("lists the tools in the server's order until they are sorted by name or token cost", async () => {
  const items = [
    { name: "stock", description: "Long. ".repeat(40) },
    { name: "zest" },
    { name: "bake", description: "Medium. ".repeat(8) },
  ];
  const { root, ready, click } = mount({
    client: { connections: [account], list: async () => items },
  });
  await ready();
  const names = () => [...root.querySelectorAll(".mc-entry > span")].map((n) => n.textContent);
  await vi.waitFor(() => expect(root.querySelectorAll(".mc-entry small")).toHaveLength(3));
  expect(names()).toEqual(["stock", "zest", "bake"]);
  const tokens = '[aria-label="Sort tools"] button:last-child';
  await click(tokens);
  expect(names()).toEqual(["stock", "bake", "zest"]);
  await click(tokens);
  expect(names()).toEqual(["zest", "bake", "stock"]);
  expect(root.querySelector(tokens)?.getAttribute("aria-pressed")).toBe("true");
  await click('[aria-label="Sort tools"] button');
  expect(names()).toEqual(["bake", "stock", "zest"]);
});

it("opens a tool's problems in Doctor and narrows them to another tool or client", async () => {
  const items = [
    { name: "stock", inputSchema: { type: "object", properties: { "item id": {} } } },
    {
      name: "bake",
      description: "Bake a loaf.",
      annotations: { title: "Bake", readOnlyHint: true, openWorldHint: false },
      inputSchema: { type: "object" },
    },
  ];
  const { root, ready, click } = mount({
    client: { connections: [account], list: async () => items },
  });
  await ready();
  await vi.waitFor(() => expect(root.querySelector(".mc-doctor-link")).toBeTruthy());
  expect(root.querySelector(".mc-doctor-link")?.textContent).toContain("1 error");
  await click(".mc-doctor-link");
  const filter = root.querySelector<HTMLSelectElement>('[aria-label="Filter by client or tool"]')!;
  expect(filter.value).toBe("tool:stock");
  expect(root.querySelector(".mc-impact h2")?.textContent).toBe("Claude Code skips 1 tool");
  filter.value = "tool:bake";
  filter.dispatchEvent(new Event("change"));
  await nextTick();
  expect(root.querySelector(".mc-nothing")?.textContent).toContain("No matching problems");
  await click(".mc-split aside > .mc-link");
  expect(filter.value).toBe("");
  const all = root.querySelectorAll("aside div button").length;
  filter.value = "client:claude-code";
  filter.dispatchEvent(new Event("change"));
  await nextTick();
  const some = root.querySelectorAll("aside div button").length;
  expect(some).toBeGreaterThan(0);
  expect(some).toBeLessThan(all);
});

it("searches and pages through a resource that holds a JSON list", async () => {
  const phrase = 'Say "hello" in recipes\\bread';
  const list = Array.from({ length: 23 }, (_, i) => ({
    title: `Recipe ${i}`,
    description: i === 8 ? phrase : `Step ${i}`,
    notes: i === 9 ? { message: phrase } : i === 10 ? [phrase] : undefined,
    tags: i === 11 ? { [phrase]: true } : undefined,
    url: i ? `https://bakery.example/${i}` : "javascript:alert(1)",
    minutes: i,
    price: { amount: 1.25 },
  }));
  const text = vi.fn(() =>
    JSON.stringify(list).replace(
      '{"title"',
      '{"id":9007199254740993,"cost":{"total":4503599627370496.5},"title"',
    ),
  );
  const { root, click } = mount({
    client: {
      connections: [{ ...account, server: { name: "Demo", capabilities: { resources: true } } }],
      list: async ({ kind }) =>
        kind === "resources" ? [{ uri: "bakery://recipes", name: "Recipes" }] : [],
      read: async ({ uri }) => ({
        durationMs: 1,
        result: { contents: [{ uri, text: text() }] },
      }),
    },
    view: "resources",
  });
  const titles = () => [...root.querySelectorAll(".mc-entries h3")].map((n) => n.textContent);
  await vi.waitFor(() => expect(root.querySelector(".mc-entry")).toBeTruthy());
  expect(root.querySelector(".mc-entry")?.textContent).toBe("Recipes");
  await click(".mc-entry");
  if (!root.querySelector(".mc-entries") && root.querySelector(".mc-run")) await click(".mc-run");
  await vi.waitFor(() => expect(titles()).toHaveLength(10));
  expect(root.querySelector(".mc-title code")?.textContent).toBe("bakery://recipes");
  expect(root.querySelector(".mc-entries article a")?.textContent).toBe("Recipe 1");
  await click('[aria-label="Next entries"]');
  await click('[aria-label="Next entries"]');
  expect(titles()).toEqual(["Recipe 20", "Recipe 21", "Recipe 22"]);
  const search = root.querySelector<HTMLInputElement>('[aria-label="Filter entries"]')!;
  search.value = "9007199254740993";
  search.dispatchEvent(new Event("input"));
  await nextTick();
  expect(titles()).toEqual(["Recipe 0"]);
  expect(root.querySelector(".mc-entries article")?.textContent).toContain(search.value);
  expect(root.querySelector(".mc-entries article")?.textContent).toContain('{"amount":1.25}');
  search.value = "4503599627370496.5";
  search.dispatchEvent(new Event("input"));
  await nextTick();
  expect(titles()).toEqual(["Recipe 0"]);
  expect(root.querySelector(".mc-entries article")?.textContent).toContain(search.value);
  search.value = "step 7";
  search.dispatchEvent(new Event("input"));
  await nextTick();
  expect(titles()).toEqual(["Recipe 7"]);
  search.value = phrase;
  search.dispatchEvent(new Event("input"));
  await nextTick();
  expect(titles()).toEqual(["Recipe 8", "Recipe 9", "Recipe 10", "Recipe 11"]);
  search.value = "nothing";
  search.dispatchEvent(new Event("input"));
  await nextTick();
  expect(root.querySelector(".mc-entries [role=status]")?.textContent).toBe("No matching entries");
});

it("reaches a deep link past the first page of a long list without mounting every entry", async () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ name: "tool_" + i }));
  const { root, ready } = mount({
    client: { connections: [account], list: async () => items },
    selected: "tool_107",
  });
  await ready();
  expect(root.querySelector(".mc-entry[aria-current] > span")?.textContent).toBe("tool_107");
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(200);
});

it("waits for the host to select the requested skill before reading it", async () => {
  const uri = "skill://billing/SKILL.md";
  const call = vi.fn(async () => ({ durationMs: 1 }));
  const read = vi.fn(async () => ({ durationMs: 1 }));
  const client: McpClientAdapter = {
    connections: [
      { ...account, server: { name: "Demo", capabilities: { tools: true, resources: true } } },
    ],
    list: async ({ kind }) =>
      kind === "tools"
        ? [{ name: "post" }]
        : kind === "resources"
          ? [{ uri, name: "billing" }]
          : [],
    call,
    read,
  };
  const props = reactive({
    client,
    view: "tools",
    selected: "post",
    "onUpdate:view": vi.fn(),
    "onUpdate:selected": vi.fn(),
  });
  const { root, click } = mount(props);
  await vi.waitFor(() => expect(root.querySelector('[title="billing"]')).toBeTruthy());
  await click('[title="billing"]');
  await nextTick();
  expect(call).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  props.view = "skills";
  await nextTick();
  expect(read).not.toHaveBeenCalled();
  props.selected = uri;
  await nextTick();
  expect(read).toHaveBeenCalledExactlyOnceWith({ id: account.id, uri }, expect.any(AbortSignal));
  expect(call).not.toHaveBeenCalled();
});

it("drops arguments when Server unmounts the tool form", async () => {
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const list = async () => [
    { name: "echo", inputSchema: { properties: { note: { type: "string" } } } },
  ];
  const { root, view, ready, click } = mount({ client: { connections: [account], list, call } });
  await ready();
  const field = root.querySelector<HTMLInputElement>("input[type=text]")!;
  field.value = "private";
  field.dispatchEvent(new Event("input"));
  await view("Server");
  await click(".mc-entry");
  await click(".mc-tool-tabs button:last-child");
  expect(root.querySelector<HTMLInputElement>("input[type=text]")!.value).toBe("");
  await click(".mc-run");
  expect(call.mock.calls[0]![0].arguments).toStrictEqual({});
});

it("clears host search when the last account disconnects", async () => {
  const client = reactive({ connections: [account], list: async () => [tool] });
  const onCatalog = vi.fn();
  const { ready } = mount({ client, onCatalog });
  await ready();
  expect(onCatalog).toHaveBeenLastCalledWith([expect.objectContaining({ key: tool.name })]);
  client.connections.pop();
  await nextTick();
  expect(onCatalog).toHaveBeenLastCalledWith([]);
});

it("keeps active inputs when a renewed server version has its own draft", async () => {
  const connection = reactive({ ...account, server: { ...account.server!, version: "a" } });
  const drafts = window.localStorage;
  drafts.clear();
  onTestFinished(() => drafts.clear());
  const client = {
    connections: [connection],
    drafts,
    list: async () => [tool],
    call: vi.fn(async () => ({ durationMs: 1 })),
  };
  const { root, click, ready } = mount({ client });
  await ready();
  await click(".mc-tool-tabs button:last-child");
  const field = root.querySelector<HTMLInputElement>("input[type=number]")!;
  field.value = "42";
  field.dispatchEvent(new Event("input"));
  await nextTick();
  const key = drafts.key(0)!.replace('"a"', '"b"');
  drafts.setItem(key, JSON.stringify({ count: 99 }));
  connection.server.version = "b";
  await nextTick();
  expect(field.value).toBe("42");
});

it("restores inputs only for the selected tool and lets the visitor clear them", async () => {
  const drafts = window.localStorage;
  drafts.clear();
  const client = {
    connections: [account],
    drafts,
    list: async () => [tool, { ...tool, name: "other" }],
    call: vi.fn(async () => ({ durationMs: 1 })),
  };
  const { root, click, ready } = mount({ client });
  await ready();
  const inputs = ".mc-tool-tabs button:last-child";
  const count = () => root.querySelector<HTMLInputElement>("input[type=number]")!;
  await click(inputs);
  count().value = "42";
  count().dispatchEvent(new Event("input"));
  await click('[title="other"]');
  await click(inputs);
  expect(count().value).toBe("");
  await click('[title="echo"]');
  await click(inputs);
  expect(count().value).toBe("42");
  await click(".mc-draft button");
  expect(count().value).toBe("");
  expect(drafts.length).toBe(0);
  expect(client.call).not.toHaveBeenCalled();
});

it("shows prompt arguments before the action and returns from empty skills to resources", async () => {
  const prompt = vi.fn(async () => ({
    durationMs: 1,
    result: { messages: [{ content: { type: "text", text: "Guide" } }] },
  }));
  const { root, ready, view, click } = mount({
    client: {
      connections: [
        { ...account, server: { name: "Demo", capabilities: { prompts: true, resources: true } } },
      ],
      list: async ({ kind }) =>
        kind === "prompts"
          ? [{ name: "guide", arguments: [{ name: "topic", required: true }] }]
          : kind === "resources"
            ? [{ name: "manual", uri: "docs://manual" }]
            : [],
      prompt,
    },
  });
  await ready();
  const input = root.querySelector<HTMLInputElement>(".mc-input input")!;
  expect(
    input.compareDocumentPosition(root.querySelector(".mc-run")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  input.value = "Deploy";
  input.dispatchEvent(new Event("input"));
  await click(".mc-run");
  expect(prompt).toHaveBeenCalledWith(
    { id: "ada", name: "guide", arguments: { topic: "Deploy" } },
    expect.any(AbortSignal),
  );
  await view("Skills");
  expect(root.querySelector(".mc-empty-skills")?.textContent).toContain("No skills found");
  await click(".mc-empty-skills button");
  expect(root.querySelector(".mc-title")?.textContent).toContain("manual");
});

it("serialises a result once, not on every keystroke in the arguments", async () => {
  const { root, ready, click } = mount({
    client: {
      connections: [account],
      list: async () => [
        {
          name: "find",
          inputSchema: { type: "object", properties: { query: { type: "string" } } },
        },
      ],
      call: async () => ({
        result: { content: [], structuredContent: { answer: "the-answer" } },
        durationMs: 1,
      }),
    },
  });
  await ready();
  const stringify = vi.spyOn(JSON, "stringify");
  onTestFinished(() => stringify.mockRestore());
  const serialised = () =>
    stringify.mock.results.filter((r) => /the-answer|tools\/call/.test(String(r.value))).length;
  await click(".mc-tool-tabs button:last-child");
  await click(".mc-run");
  await vi.waitFor(() => expect(root.querySelector(".mc-result")).toBeTruthy());
  const once = serialised();
  expect(once).toBeGreaterThan(0);
  const input = root.querySelector<HTMLInputElement>(".mc-arguments input[type=text]")!;
  for (const value of ["a", "ab", "abc"]) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
  }
  expect(serialised()).toBe(once);
});

/** Three accounts on one URL that share one server object. Each list call waits for its answer. */
function accounts(client: Partial<McpClientAdapter> = {}, capabilities: object = { tools: true }) {
  const server = { name: "Demo", capabilities };
  const connections = reactive<McpConnection[]>([
    { ...account, server },
    { ...account, id: "bob", label: "Bob", server },
    { ...account, id: "liz", label: "Liz", server },
  ]);
  const waiting: ReturnType<typeof Promise.withResolvers<McpItem[]>>[] = [];
  const list = vi.fn<McpClientAdapter["list"]>(() => {
    const answer = Promise.withResolvers<McpItem[]>();
    waiting.push(answer);
    return answer.promise;
  });
  const view = mount({ client: { connections, list, ...client } });
  const { root, click } = view;
  async function settle(finish: (answer: (typeof waiting)[number]) => void) {
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    finish(waiting.shift()!);
    await new Promise((resolve) => setTimeout(resolve));
  }
  return {
    ...view,
    connections,
    list,
    names: () =>
      [...root.querySelectorAll(".mc-entry > span")].map((entry) => entry.textContent.trim()),
    answer: (...items: McpItem[]) => settle(({ resolve }) => resolve(structuredClone(items))),
    fail: () => settle(({ reject }) => reject(new Error("offline"))),
    swap: async (index: number) => {
      waiting.length = 0;
      await click(".mc-accounts > button");
      await click(`aside button:nth-of-type(${index})`);
    },
  };
}

it("shows an account's last lists but runs nothing until they refresh, and resets on a manual refresh", async () => {
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({
    durationMs: 1,
    result: { content: [{ type: "text", text: "hello" }] },
  }));
  const { root, click, names, answer, fail, swap, list } = accounts({ call });
  await answer(tool, { name: "old" });
  await swap(2);
  expect(names()).toEqual([]);
  await answer({ name: "bobs" });
  await swap(1);
  expect(names()).toEqual(["echo", "old"]);
  // This host sets no callRestriction. A failed refresh confirms nothing either.
  const blocked = () => {
    expect(root.querySelector(".mc-execute")?.textContent).toContain("once its list has refreshed");
    expect(root.querySelector(".mc-run")).toBeNull();
    root
      .querySelector(".mc-operation")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
    expect(call).not.toHaveBeenCalled();
  };
  const status = () => root.querySelector(".mc-index > [role=status]")?.textContent;
  const operation = root.querySelector(".mc-operation");
  blocked();
  expect(status()).toBe("Refreshing…");
  await fail();
  expect(names()).toEqual(["echo", "old"]);
  expect(status()).toBeUndefined();
  blocked();
  await click("[role=alert] button");
  expect(status()).toBe("Refreshing…");
  blocked();
  await answer({ name: "first" }, tool, { name: "old" });
  expect(status()).toBeUndefined();
  expect(root.querySelector(".mc-title")?.textContent).toContain("echo");
  expect(root.querySelector(".mc-operation")).toBe(operation);
  await click('[title="echo"]');
  await click(".mc-tool-tabs button:last-child");
  const field = () => root.querySelector<HTMLInputElement>("input[type=number]")!;
  field().value = "2";
  field().dispatchEvent(new Event("input"));
  await click(".mc-run");
  await vi.waitFor(() => expect(root.querySelector(".mc-result")).toBeTruthy());
  await click('[aria-label="Refresh catalog"]');
  await answer({ name: "new" }, tool);
  expect(list).toHaveBeenCalledTimes(5);
  expect(names()).toEqual(["new", "echo"]);
  expect(root.querySelector(".mc-title")?.textContent).toContain("echo");
  expect(root.querySelector(".mc-result")).toBeNull();
  await click(".mc-tool-tabs button:last-child");
  expect(field().value).toBe("");
  await swap(2);
  expect(names()).toEqual(["bobs"]);
});

it("blocks a remembered tool with an extra template field until its tools list refreshes", async () => {
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>();
  const { root, answer, swap } = accounts({ call });
  const item = { name: "echo", inputSchema: { type: "object" }, uriTemplate: "file:///{name}" };
  await answer(item);
  await swap(2);
  await answer();
  await swap(1);
  root
    .querySelector(".mc-operation")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
  expect(call).not.toHaveBeenCalled();
  expect(root.querySelector(".mc-run")).toBeNull();
  await answer(item);
  expect(root.querySelector(".mc-run")).toBeTruthy();
});

it("forgets an account's lists when its connection changes, even back to the same fields", async () => {
  const { names, answer, swap, connections } = accounts();
  await answer(tool);
  await swap(2);
  await answer({ name: "bobs" });
  connections[0]!.status = "signed-out";
  connections[0]!.status = "connected";
  await swap(1);
  expect(names()).toEqual([]);
  await answer(tool);
  // The account on screen changes too, without a render in between.
  connections[0]!.status = "signed-out";
  connections[0]!.status = "connected";
  await swap(2);
  await answer({ name: "bobs" });
  await swap(1);
  expect(names()).toEqual([]);
});

it("forgets an account that an identical connection replaces as another is selected", async () => {
  const { click, names, answer, swap, connections } = accounts();
  await answer(tool);
  await click(".mc-accounts > button");
  connections[0] = JSON.parse(JSON.stringify(connections[0])) as McpConnection;
  await click("aside button:nth-of-type(2)");
  await answer({ name: "bobs" });
  await swap(1);
  expect(names()).toEqual([]);
});

it("still remembers the account on screen when another connection changes", async () => {
  const { names, answer, swap, connections } = accounts();
  await answer(tool);
  connections[2]!.status = "signed-out";
  await nextTick();
  await swap(2);
  await answer({ name: "bobs" });
  await swap(1);
  expect(names()).toEqual(["echo"]);
});

it("uses remembered prompts, resources and skills only once their own list has refreshed", async () => {
  const outcome = async () => ({ durationMs: 1 });
  const prompt = vi.fn<NonNullable<McpClientAdapter["prompt"]>>(outcome);
  const read = vi.fn<NonNullable<McpClientAdapter["read"]>>(outcome);
  const { root, click, view, answer, swap } = accounts(
    { prompt, read },
    { prompts: true, resources: true },
  );
  const prompts = [{ name: "ask" }];
  const resources = [
    { name: "note", uri: "docs://note" },
    { name: "billing", uri: "skill://billing/SKILL.md" },
  ];
  const templates = [{ name: "doc", uriTemplate: "doc://{id}" }];
  const run = () => root.querySelector(".mc-run");
  for (const items of [prompts, resources, templates]) await answer(...items);
  await swap(2);
  await swap(1);
  await view("Prompts");
  expect(root.querySelector(".mc-title")?.textContent).toContain("ask");
  expect(run()).toBeNull();
  await answer(...prompts);
  expect(run()).toBeTruthy();
  await view("Resources");
  expect(run()).toBeNull();
  await click('[title="billing"]');
  await nextTick();
  expect(read).not.toHaveBeenCalled();
  await answer(...resources);
  expect(read).toHaveBeenCalledExactlyOnceWith(
    { id: "ada", uri: "skill://billing/SKILL.md" },
    expect.any(AbortSignal),
  );
  await view("Resources");
  expect(run()).toBeTruthy();
  await click('[title="doc://{id}"]');
  expect(run()).toBeNull();
  await answer(...templates);
  expect(run()).toBeTruthy();
});

it("remembers neither unfinished nor failed lists, and still reports a failed refresh", async () => {
  const { root, names, answer, fail, swap } = accounts({}, { tools: true, prompts: true });
  await answer(tool);
  expect(names()).toEqual(["echo"]);
  await swap(2);
  await answer({ name: "bobs" });
  await answer({ name: "ask" });
  await swap(1);
  expect(names()).toEqual([]);
  await answer(tool);
  await answer({ name: "ask" });
  await swap(2);
  await swap(1);
  expect(names()).toContain("echo");
  await fail();
  expect(root.querySelector("[role=alert]")?.textContent).toContain("Couldn’t load the tools");
  await answer({ name: "ask" });
  await swap(2);
  await swap(1);
  expect(names()).toEqual([]);
});

it("never shows one account's lists under another that shares its URL and server", async () => {
  const { names, answer, swap } = accounts();
  await answer({ name: "adas" });
  await swap(2);
  expect(names()).toEqual([]);
  await answer({ name: "bobs" });
  await swap(3);
  expect(names()).toEqual([]);
  await answer({ name: "lizs" });
  for (const [index, name] of [
    [1, "adas"],
    [3, "lizs"],
    [2, "bobs"],
  ] as const) {
    await swap(index);
    expect(names()).toEqual([name]);
  }
});

it("restores a draft once the refreshed list allows calls again", async () => {
  const drafts = window.localStorage;
  drafts.clear();
  const allowed = reactive({ call: true });
  const { root, click, answer, swap } = accounts({
    drafts,
    call: async () => ({ durationMs: 1 }),
    callRestriction: () => (allowed.call ? undefined : "Inspection only."),
  });
  const inputs = ".mc-tool-tabs button:last-child";
  await answer(tool);
  await click(inputs);
  const field = () => root.querySelector<HTMLInputElement>("input[type=number]")!;
  field().value = "42";
  field().dispatchEvent(new Event("input"));
  await swap(2);
  await answer(tool);
  allowed.call = false;
  await swap(1);
  expect(root.querySelector(".mc-title")?.textContent).toContain("echo");
  expect(root.querySelector(".mc-run")).toBeNull();
  allowed.call = true;
  await answer(tool);
  await click(inputs);
  expect(field().value).toBe("42");
});

it("keeps a remembered list whole while its refresh arrives in pages, and never remembers a page", async () => {
  const { names, answer, swap, list } = accounts();
  const page = (...items: McpItem[]) => list.mock.lastCall![2]!(items);
  await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
  page({ name: "part" });
  await nextTick();
  expect(names()).toEqual(["part"]);
  await swap(2);
  await answer({ name: "bobs" });
  await swap(1);
  expect(names()).toEqual([]);
  await answer(tool, { name: "old" });
  await swap(2);
  await swap(1);
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(5));
  page({ name: "part" });
  await nextTick();
  expect(names()).toEqual(["echo", "old"]);
  await answer(tool);
  expect(names()).toEqual(["echo"]);
});

/** A host whose tool list is delivered by the test, one page or outcome at a time. */
function pagedHost() {
  const reads: {
    signal: AbortSignal;
    page: (items: McpItem[]) => void;
    resolve: (items: McpItem[]) => void;
    reject: (error: Error) => void;
  }[] = [];
  const list = vi.fn<McpClientAdapter["list"]>((_, signal, page) => {
    const { promise, resolve, reject } = Promise.withResolvers<McpItem[]>();
    reads.push({ signal, page: page!, resolve, reject });
    return promise;
  });
  const call = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  return { reads, list, call, connections: [account] };
}

/** Counts how often a tool's output schema is read, which only the report does. */
function countedTool(name: string) {
  const reads = vi.fn();
  return {
    reads,
    tool: Object.defineProperty({ ...tool, name } as McpItem, "outputSchema", {
      enumerable: true,
      get: reads,
    }),
  };
}

it("builds the report once while the other lists land", async () => {
  const gates = {
    prompts: Promise.withResolvers<McpItem[]>(),
    resources: Promise.withResolvers<McpItem[]>(),
    "resource-templates": Promise.withResolvers<McpItem[]>(),
  };
  const counted = countedTool("counted");
  const list = vi.fn<McpClientAdapter["list"]>(async ({ kind }) =>
    kind === "tools" ? [tool, counted.tool] : gates[kind].promise,
  );
  const capabilities = { tools: true, prompts: true, resources: true };
  const { root, ready } = mount({
    client: { connections: [{ ...account, server: { name: "Demo", capabilities } }], list },
  });
  await ready();
  const once = counted.reads.mock.calls.length;
  expect(once).toBeGreaterThan(0);
  gates.prompts.resolve([{ name: "guide" }]);
  gates.resources.resolve([{ name: "manual", uri: "docs://manual" }]);
  gates["resource-templates"].resolve([{ name: "doc", uriTemplate: "doc://{id}" }]);
  await vi.waitFor(() => expect(root.querySelector('[title="doc://{id}"]')).toBeTruthy());
  expect(counted.reads).toHaveBeenCalledTimes(once);
});

/** A host that builds its adapter in the template and shows how many entries `catalog` sent. */
function inlineHost(client: Partial<McpClientAdapter> = {}) {
  const counted = countedTool("counted");
  const state = reactive({
    tick: 0,
    connection: { ...account, server: { ...account.server!, version: "1" } } as McpConnection,
    client: { list: async () => [tool, counted.tool], ...client } as Partial<McpClientAdapter>,
  });
  const entries = shallowRef<McpCatalogEntry[]>([]);
  const onCatalog = vi.fn((sent: McpCatalogEntry[]) => {
    // Ends the endless render of a client that sends an unchanged catalog again.
    if (onCatalog.mock.calls.length < 50) entries.value = sent;
  });
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(() => [
    h("output", `${state.tick} ${entries.value.length}`),
    h(McpClient, {
      client: {
        list: state.client.list!,
        call: state.client.call,
        callRestriction: state.client.callRestriction,
        connections: [JSON.parse(JSON.stringify(state.connection))],
      },
      onCatalog,
    }),
  ]);
  app.mount(root);
  onTestFinished(() => {
    app.unmount();
    root.remove();
  });
  async function ready() {
    await vi.waitFor(() => expect(root.querySelectorAll(".mc-entry")).toHaveLength(2));
    await nextTick();
  }
  async function change(update: () => void) {
    onCatalog.mockClear();
    counted.reads.mockClear();
    update();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve));
    return { emits: onCatalog.mock.calls.length, rebuilt: counted.reads.mock.calls.length > 0 };
  }
  return { root, state, onCatalog, entries, ready, change };
}

it("sends no catalog and builds no report when a host renders an equal connection again", async () => {
  const { state, onCatalog, ready, change } = inlineHost();
  await ready();
  // One before the list and one with it.
  expect(onCatalog).toHaveBeenCalledTimes(2);
  for (let render = 0; render < 3; render++)
    expect(await change(() => state.tick++)).toEqual({ emits: 0, rebuilt: false });
});

it("rebuilds the report for each server field it reads, also when changed in place", async () => {
  const { state, ready, change } = inlineHost();
  await ready();
  for (const field of ["name", "version", "instructions", "protocolVersion"] as const)
    expect(await change(() => (state.connection.server![field] = "2025-06-18")), field).toEqual({
      emits: 0,
      rebuilt: true,
    });
  expect(await change(() => delete state.connection.server)).toMatchObject({ rebuilt: true });

  const counted = countedTool("counted");
  const connection = reactive({ ...account, server: { ...account.server! } });
  const inPlace = mount({
    client: { connections: [connection], list: async () => [counted.tool] },
  });
  await inPlace.ready();
  counted.reads.mockClear();
  connection.server.name = "Renamed";
  await nextTick();
  expect(counted.reads).toHaveBeenCalled();
});

it("sends the catalog again when the capabilities, the status or the tools change", async () => {
  const list = vi.fn<McpClientAdapter["list"]>(async ({ kind }) =>
    kind === "tools" ? [tool, { ...tool, name: "second" }] : [{ name: "guide" }],
  );
  const { root, state, entries, ready, change } = inlineHost({ list });
  await ready();
  const keys = () => entries.value.map(({ kind, key }) => `${kind} ${key}`);
  const tools = ["tools echo", "tools second"];
  expect(keys()).toEqual(tools);
  await change(() => (state.connection.server!.capabilities = { tools: true, prompts: true }));
  expect(keys()).toEqual(["prompts guide", ...tools]);
  await change(() => (state.connection.server!.capabilities = { prompts: true }));
  expect(keys()).toEqual(["prompts guide"]);
  await change(() => (state.connection.server!.capabilities = { tools: true }));
  expect(keys()).toEqual(tools);
  await change(() => (state.connection.status = "failed"));
  expect(keys()).toEqual([]);
  await change(() => (state.connection.status = "connected"));
  expect(keys()).toEqual(tools);
  // The refresh also shows that a list function the host swapped is the one in use.
  await change(() => (state.client.list = async () => [{ ...tool, name: "third" }]));
  expect(keys()).toEqual(tools);
  await change(() => root.querySelector<HTMLElement>('[aria-label="Refresh catalog"]')!.click());
  expect(keys()).toEqual(["tools third"]);
});

it("follows a new label, restriction and call function without sending the catalog", async () => {
  const before = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const after = vi.fn<NonNullable<McpClientAdapter["call"]>>(async () => ({ durationMs: 1 }));
  const plain = { name: "plain", inputSchema: { type: "object" } };
  const { root, state, ready, change } = inlineHost({
    list: async () => [plain, tool],
    call: before,
    callRestriction: () => "Ask an admin first.",
  });
  await ready();
  expect(root.textContent).toContain("Ask an admin first.");
  const same = { emits: 0 };
  expect(await change(() => (state.connection.label = "Grace"))).toMatchObject(same);
  expect(root.querySelector(".mc-account-row")?.textContent).toContain("Grace");
  expect(await change(() => (state.client.callRestriction = undefined))).toMatchObject(same);
  expect(root.textContent).not.toContain("Ask an admin first.");
  expect(await change(() => (state.client.call = after))).toMatchObject(same);
  root.querySelector<HTMLElement>(".mc-run")!.click();
  await vi.waitFor(() => expect(after).toHaveBeenCalledOnce());
  expect(before).not.toHaveBeenCalled();
});

it("shows tools page by page but runs none and builds no report until the list is complete", async () => {
  const client = pagedHost();
  const drafts = window.localStorage;
  drafts.clear();
  const draft = mount({ client: { ...client, drafts, list: async () => [tool] } });
  await draft.ready();
  await draft.click(".mc-tool-tabs button:last-child");
  const saved = draft.root.querySelector<HTMLInputElement>("input[type=number]")!;
  saved.value = "42";
  saved.dispatchEvent(new Event("input"));

  const { root, click, view } = mount({ client: { ...client, drafts } });
  await vi.waitFor(() => expect(client.reads).toHaveLength(1));
  const [read] = client.reads;
  const counted = countedTool("counted");
  read!.page([tool, counted.tool]);
  await nextTick();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(2);
  expect(root.querySelector(".mc-index [role=status]")?.textContent).toBe("Loading more tools…");
  expect(root.querySelector(".mc-execute")?.textContent).toContain("until the whole list");
  expect(root.textContent).not.toMatch(/inspection/i);
  expect(root.querySelector(".mc-page")?.getAttribute("aria-busy")).toBe("true");
  expect(root.querySelector(".mc-run")).toBeNull();
  const operation = root.querySelector<HTMLElement>(".mc-operation")!;
  operation.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
  const entry = root.querySelector<HTMLElement>('[title="echo"]')!;
  entry.focus();

  read!.page([tool, counted.tool, { ...tool, name: "third" }]);
  await nextTick();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(3);
  await view("Doctor");
  expect(root.querySelector("[aria-label=Doctor]")?.textContent).toBe("Doctor");
  await view("Tools");
  entry.focus();
  expect(counted.reads).not.toHaveBeenCalled();

  read!.resolve([tool, counted.tool, { ...tool, name: "third" }, { ...tool, name: "last" }]);
  await vi.waitFor(() => expect(root.querySelectorAll(".mc-entry")).toHaveLength(4));
  expect(root.querySelector(".mc-index [role=status]")).toBeNull();
  expect(counted.reads).toHaveBeenCalled();
  expect(root.querySelector(".mc-operation")).toBe(operation);
  expect(document.activeElement).toBe(entry);
  expect(client.call).not.toHaveBeenCalled();
  await click(".mc-tool-tabs button:last-child");
  expect(root.querySelector<HTMLInputElement>("input[type=number]")?.value).toBe("42");
  await click(".mc-run");
  expect(client.call).toHaveBeenCalledOnce();
});

it("waits for the page that holds the selected tool instead of opening another", async () => {
  const client = pagedHost();
  const select = vi.fn();
  const { root } = mount({ client, selected: "second", "onUpdate:selected": select });
  await vi.waitFor(() => expect(client.reads).toHaveLength(1));
  const [read] = client.reads;
  read!.page([tool]);
  await nextTick();
  expect(root.querySelector(".mc-entry")).toBeTruthy();
  expect(root.querySelector(".mc-operation")).toBeNull();
  expect(root.querySelector(".mc-page")?.textContent).toContain("Loading…");
  const items = [tool, { ...tool, name: "second" }];
  read!.page(items);
  await nextTick();
  const operation = root.querySelector(".mc-operation");
  expect(operation?.querySelector("h2")?.textContent).toBe("second");
  read!.resolve([...items, { ...tool, name: "third" }]);
  await vi.waitFor(() => expect(root.querySelector(".mc-tool-tabs")).toBeTruthy());
  expect(root.querySelector(".mc-operation")).toBe(operation);
  expect(select).not.toHaveBeenCalled();
});

it("drops a partial list when a later page fails, and keeps a complete one while it refreshes", async () => {
  const client = pagedHost();
  const { root, click } = mount({ client });
  await vi.waitFor(() => expect(client.reads).toHaveLength(1));
  client.reads[0]!.page([tool]);
  await nextTick();
  expect(root.querySelector(".mc-entry")).toBeTruthy();
  client.reads[0]!.reject(new Error("dropped"));
  await vi.waitFor(() => expect(root.querySelector("[role=alert]")).toBeTruthy());
  expect(root.querySelector(".mc-entry")).toBeNull();
  expect(root.querySelector(".mc-operation")).toBeNull();
  client.reads[0]!.page([tool]);
  await nextTick();
  expect(root.querySelector(".mc-entry")).toBeNull();

  await click("[role=alert] button");
  await vi.waitFor(() => expect(client.reads).toHaveLength(2));
  const complete = [tool, { ...tool, name: "second" }];
  client.reads[1]!.page([tool]);
  await nextTick();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(1);
  client.reads[0]!.page([tool, { ...tool, name: "stale" }]);
  await nextTick();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(1);
  client.reads[1]!.resolve(complete);
  await vi.waitFor(() => expect(root.querySelectorAll(".mc-entry")).toHaveLength(2));

  await click('[aria-label="Refresh catalog"]');
  await vi.waitFor(() => expect(client.reads).toHaveLength(3));
  client.reads[2]!.page([{ ...tool }]);
  await nextTick();
  expect(root.querySelectorAll(".mc-entry")).toHaveLength(2);
  expect(root.querySelector(".mc-index [role=status]")).toBeNull();
});

it("drops a partial list with its account", async () => {
  const client = pagedHost();
  const connections = reactive<McpConnection[]>([{ ...account }]);
  const { root } = mount({ client: { ...client, connections } });
  await vi.waitFor(() => expect(client.reads).toHaveLength(1));
  client.reads[0]!.page([{ name: "private" }]);
  await nextTick();
  expect(root.textContent).toContain("private");
  connections[0]!.server = { name: "Demo", capabilities: {} };
  await nextTick();
  expect(client.reads[0]!.signal.aborted).toBe(true);
  client.reads[0]!.page([{ name: "private" }]);
  await nextTick();
  expect(root.textContent).not.toContain("private");
});

it("defers JSON tab serialization and paginates large JSON trees", async () => {
  const rows = Array.from({ length: 250 }, (_, i) => ({ id: i }));
  const outcome = {
    durationMs: 12,
    result: { content: [{ type: "text", text: "summary" }], structuredContent: { rows } },
  };
  const call = vi.fn(async () => outcome);
  const { root, ready, click } = mount({
    client: {
      connections: [account],
      list: async () => [{ name: "list_rows", annotations: { readOnlyHint: true } }],
      call,
    },
  });
  await ready();
  const stringify = vi.spyOn(JSON, "stringify");
  try {
    await click(".mc-run");
    await vi.waitFor(() => expect(root.querySelector(".mc-result")).toBeTruthy());
    // Formatted tab renders `text` without serializing the hidden JSON tab or mounting McpJson.
    expect(root.querySelector(".mc-result .mc-json")).toBeNull();
    expect(stringify.mock.calls.some(([value]) => value === outcome.result)).toBe(false);
    // Simulate comark-tabs updating aria-selected on a real pointer click or ArrowRight press.
    const tabButtons = root.querySelectorAll<HTMLButtonElement>(".mc-result .ct-tab");
    tabButtons[0]!.setAttribute("aria-selected", "false");
    tabButtons[1]!.setAttribute("aria-selected", "true");
    await vi.waitFor(() => expect(root.querySelector(".mc-result .mc-json")).toBeTruthy());
    expect(stringify.mock.calls.some(([value]) => value === outcome.result)).toBe(true);
    tabButtons[1]!.setAttribute("aria-selected", "false");
    tabButtons[2]!.setAttribute("aria-selected", "true");
    const panels = root.querySelectorAll(".mc-result [role=tabpanel]");
    await vi.waitFor(() => expect(panels[2]!.querySelector("code")).toBeTruthy());
  } finally {
    stringify.mockRestore();
  }
  const rowsBtn = [...root.querySelectorAll<HTMLButtonElement>(".mc-result .mc-json button")].find(
    (b) => b.textContent?.includes("rows"),
  )!;
  expect(rowsBtn.getAttribute("aria-expanded")).toBe("false");
  rowsBtn.click();
  await nextTick();
  // Expanding a 250-item array mounts the first 100 items and a button for the rest.
  const nested = rowsBtn.nextElementSibling!;
  expect(nested.querySelectorAll(":scope > .mc-json")).toHaveLength(100);
  expect(nested.querySelector(".mc-more")?.textContent).toContain("Show 100 of 150 more");
  nested.querySelector<HTMLButtonElement>(".mc-more")!.click();
  await nextTick();
  expect(nested.querySelectorAll(":scope > .mc-json")).toHaveLength(200);
});
