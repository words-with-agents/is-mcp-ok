// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from "vue";
import { describe, expect, it, vi } from "vite-plus/test";
import McpAnswers from "../../app/components/McpAnswers.vue";
import McpBudget from "../../app/components/McpBudget.vue";
import McpSamples from "../../app/components/McpSamples.vue";
import McpStep from "../../app/components/McpStep.vue";
import { MCP_SESSION_GUIDE, mcpSessionPrompt, type McpCheckBudget } from "../../app/lib/mcp";

function mount(component: unknown, props: Record<string, unknown>) {
  const root = document.createElement("div");
  document.body.append(root);
  createApp({ render: () => h(component as never, props) }).mount(root);
  return root;
}

describe("the step before the report", () => {
  it("copies a prompt short enough to paste, pointing at the hosted guide", () => {
    const prompt = mcpSessionPrompt("https://mcp.example.com/mcp");
    expect(prompt).toContain(MCP_SESSION_GUIDE);
    expect(prompt).toContain("https://mcp.example.com/mcp");
    expect(prompt.length).toBeLessThan(200);
    expect(mcpSessionPrompt()).toContain("an MCP server you're connected to");
  });

  const preview = [
    { name: "search", arguments: { query: "a" }, complete: true },
    { name: "find_sku", arguments: { sku: null }, complete: false },
  ];
  const submit = (root: HTMLElement) =>
    root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));

  it("picks every complete draft and sends the arguments as edited", async () => {
    const call = vi.fn();
    const root = mount(McpStep, { url: "https://mcp.example.com/mcp", preview, onCall: call });
    const boxes = root.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    expect([...boxes].map((box) => box.checked)).toEqual([true, false]);
    expect(root.textContent).toContain("fill in the nulls");
    const area = root.querySelector<HTMLTextAreaElement>("textarea")!;
    area.value = '{ "query": "blue mug" }';
    area.dispatchEvent(new Event("input"));
    await nextTick();
    expect(root.querySelector("form button")!.textContent).toContain("Call 1 tool");
    submit(root);
    expect(call).toHaveBeenCalledExactlyOnceWith([
      { name: "search", arguments: { query: "blue mug" } },
    ]);
  });

  it("leaves schema annotation suggestions unchecked", () => {
    const root = mount(McpStep, {
      url: "https://mcp.example.com/mcp",
      preview: [{ name: "search", arguments: { count: 0 }, complete: true, review: true }],
    });
    expect(root.querySelector<HTMLInputElement>("input[type=checkbox]")?.checked).toBe(false);
    expect(root.textContent).toContain("check the suggested arguments");
  });

  it("holds the calls while a picked draft isn't a JSON object", async () => {
    const call = vi.fn();
    const root = mount(McpStep, { url: "https://mcp.example.com/mcp", preview, onCall: call });
    const area = root.querySelector<HTMLTextAreaElement>("textarea")!;
    area.value = "[1]";
    area.dispatchEvent(new Event("input"));
    await nextTick();
    expect(root.textContent).toContain("Arguments are a JSON object");
    expect(root.querySelector<HTMLButtonElement>("form button")!.disabled).toBe(true);
    submit(root);
    expect(call).not.toHaveBeenCalled();
  });

  it("picks nothing for a signed-in visitor, whose account the calls would use", () => {
    const root = mount(McpStep, {
      url: "https://mcp.example.com/mcp",
      preview,
      signedIn: true,
      refused: [{ name: "delete", reason: "not-read-only" }],
    });
    const boxes = root.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    expect([...boxes].some((box) => box.checked)).toBe(false);
    expect(root.textContent).toContain("These calls use your sign-in");
    expect(root.textContent).toContain("1 tool not marked read-only, never called");
  });

  it("keeps both actions above the drafts when the tools arrive", async () => {
    const props = reactive({
      url: "https://mcp.example.com/mcp",
      reading: true,
      preview: [] as typeof preview,
    });
    const root = mount(McpStep, props);
    const actions = [...root.querySelectorAll("button")];
    expect(actions).toHaveLength(2);
    props.preview = preview;
    props.reading = false;
    await nextTick();
    const [skip, agent, submit] = root.querySelectorAll("button");
    expect(skip).toBe(actions[0]);
    expect(agent).toBe(actions[1]);
    expect(submit?.type).toBe("submit");
    expect(root.querySelector("form")!.previousElementSibling?.contains(agent!)).toBe(true);
  });

  it("skips to the report even while reading", () => {
    const skip = vi.fn();
    const root = mount(McpStep, {
      url: "https://mcp.example.com/mcp",
      reading: true,
      onSkip: skip,
    });
    expect(root.querySelector("form")).toBeNull();
    expect(root.textContent).toContain("leaves answer costs out of the report");
    expect(root.textContent).toContain("Copy prompt for your agent");
    [...root.querySelectorAll("button")].find((b) => b.textContent!.includes("Skip"))!.click();
    expect(skip).toHaveBeenCalledOnce();
  });
});

describe("the MCP check's sample calls and budget in the browser", () => {
  it("lists what was called and what wasn't, and offers the step again", () => {
    const reopen = vi.fn();
    const root = mount(McpSamples, {
      url: "https://mcp.example.com/mcp",
      sampled: ["search", "search"],
      refused: [{ name: "write", reason: "not-read-only" }],
      canReopen: true,
      onReopen: reopen,
    });
    expect(root.querySelector(".mc-called")!.textContent!.trim()).toBe("search");
    expect(root.querySelector(".mc-per")!.textContent).toContain("Not marked read-only");
    expect(root.textContent).not.toContain("Copy prompt");
    const button = root.querySelector<HTMLButtonElement>("button")!;
    expect(button.textContent!.trim()).toBe("Change the calls");
    button.click();
    expect(reopen).toHaveBeenCalledOnce();
  });

  it("says why when the host couldn't call at all, and hands over to the agent", () => {
    const root = mount(McpSamples, {
      url: "https://mcp.example.com/mcp",
      sampled: [],
      failed: { reason: "network" },
    });
    expect(root.textContent).toContain("This tab couldn't reach the server");
    expect(root.textContent).toContain("Copy prompt for your agent");
    expect(root.textContent).not.toContain("Pick tools to call");
  });

  it("opens a call’s breakdown and keeps it with the call when sorted", async () => {
    const answer = {
      tool: "search",
      isError: false,
      advice: [],
      clientFindings: [],
      causes: [{ cause: "indent", tokens: 10, count: 2, share: 0.1 }],
      removable: { tokens: 10, share: 0.1 },
    };
    const root = mount(McpAnswers, {
      answers: [
        { ...answer, call: 0, tokens: 100, isError: true },
        { ...answer, call: 1, tokens: 200 },
      ],
      labels: {},
    });
    const buttons = () => [...root.querySelectorAll<HTMLButtonElement>(".mc-ans button")];
    const expanded = () => buttons().map((button) => button.getAttribute("aria-expanded"));
    const badges = () => buttons().map((button) => button.querySelector(".mc-err")?.textContent);
    expect(expanded()).toEqual(["false", "false"]);
    expect(badges()).toEqual(["error", undefined]);
    buttons()[0]!.click();
    await nextTick();
    expect(expanded()).toEqual(["true", "false"]);
    root.querySelector<HTMLButtonElement>("th:last-child button")!.click();
    await nextTick();
    expect(expanded()).toEqual(["false", "true"]);
    expect(badges()).toEqual([undefined, "error"]);
    buttons()[1]!.click();
    await nextTick();
    expect(expanded()).toEqual(["false", "false"]);
  });

  it("opens the rest of the budget and keeps the button below it as Show less", async () => {
    const budget: McpCheckBudget = {
      ratio: 2.4,
      instructions: 40,
      tools: Array.from({ length: 7 }, (_, i) => ({
        tool: `tool_${i}`,
        description: 1,
        inputSchema: 1,
        outputSchema: 0,
        total: 10 + i,
      })),
      total: 91,
      outputSchemas: 0,
    };
    const root = mount(McpBudget, { budget });
    const names = () => [...root.querySelectorAll("td .mc-tn")].map((n) => n.textContent);
    expect(names()).toEqual(["tool_6", "tool_5", "tool_4", "tool_3", "tool_2"]);
    root.querySelector<HTMLButtonElement>(".more-b")!.click();
    await nextTick();
    expect(names()).toHaveLength(7);
    expect(root.querySelector(".more-b")!.textContent).toContain("Show less");
    // Sorting by Description flips nothing here but keeps every row open.
    root.querySelector<HTMLButtonElement>("th .sh")!.click();
    await nextTick();
    expect(names()).toHaveLength(7);
  });
});
