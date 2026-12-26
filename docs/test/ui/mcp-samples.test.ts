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

describe("the optional sample picker", () => {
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

  it("clears every selection without discarding edited arguments", async () => {
    const call = vi.fn();
    const root = mount(McpStep, { url: "https://mcp.example.com/mcp", preview, onCall: call });
    const area = root.querySelector("textarea")!;
    area.value = '{"query":"edited"}';
    area.dispatchEvent(new Event("input"));
    root.querySelector<HTMLButtonElement>('.mc-step-go [type="button"]')!.click();
    await nextTick();
    expect(root.querySelector("input:checked")).toBeNull();
    expect(root.querySelector<HTMLButtonElement>("[type=submit]")!.disabled).toBe(true);
    submit(root);
    expect(call).not.toHaveBeenCalled();
    root.querySelector("input")!.click();
    submit(root);
    expect(call).toHaveBeenCalledExactlyOnceWith([
      { name: "search", arguments: { query: "edited" } },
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
    expect(root.textContent).toContain("The answers stay in this tab");
    expect(root.textContent).toContain("Copy prompt for your agent");
    [...root.querySelectorAll("button")]
      .find((b) => b.textContent!.includes("Back to report"))!
      .click();
    expect(skip).toHaveBeenCalledOnce();
  });

  it("paginates large lists and parses only the edited draft on input", async () => {
    const large = Array.from({ length: 500 }, (_, i) => ({
      name: `tool_${i}`,
      arguments: { query: `q_${i}` },
      complete: true,
    }));
    const refused = Array.from({ length: 100 }, (_, i) => ({
      name: `write_${i}`,
      reason: "not-read-only" as const,
    }));
    const root = mount(McpStep, { url: "https://mcp.example.com/mcp", preview: large, refused });
    expect(root.querySelectorAll(".mc-calls li")).toHaveLength(20);
    expect(root.querySelector(".mc-fold .mc-tools")).toBeNull();
    expect(root.querySelector("[type=submit]")?.textContent).toContain("Call 500 tools");

    const parseSpy = vi.spyOn(JSON, "parse");
    try {
      const area = root.querySelector<HTMLTextAreaElement>("textarea")!;
      area.value = '{"query":"updated"}';
      area.dispatchEvent(new Event("input"));
      await nextTick();
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }

    root.querySelector<HTMLButtonElement>(".mc-more")!.click();
    await nextTick();
    expect(root.querySelectorAll(".mc-calls li")).toHaveLength(120);
  });
});

describe("the MCP check's sample calls and budget in the browser", () => {
  it("lists what was called and what wasn't", () => {
    const root = mount(McpSamples, {
      url: "https://mcp.example.com/mcp",
      sampled: ["search", "search"],
      refused: [{ name: "write", reason: "not-read-only" }],
    });
    expect(root.querySelector(".mc-called")!.textContent!.trim()).toBe("search");
    expect(root.querySelector(".mc-per")!.textContent).toContain("Not marked read-only");
    expect(root.textContent).not.toContain("Copy prompt");
  });

  it("says why when the host couldn't call at all, and hands over to the agent", () => {
    const root = mount(McpSamples, {
      url: "https://mcp.example.com/mcp",
      sampled: [],
      failed: { reason: "network" },
    });
    expect(root.textContent).toContain("This tab couldn't reach the server");
    expect(root.textContent).toContain("Copy prompt for your agent");
  });

  it("keeps separate breakdowns for repeated calls to the same tool", async () => {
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
    const rows = root.querySelectorAll("tbody");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector("button .s-error")?.textContent).toBe("error");
    expect(rows[1]!.querySelector(".s-error")).toBeNull();
    expect(rows[0]!.textContent).toContain("Call 1");
    expect(rows[1]!.textContent).toContain("Call 2");
    const buttons = root.querySelectorAll("th button");
    for (const [index, row] of rows.entries()) {
      expect(row.querySelector("td:nth-child(3)")?.textContent).toBe(String((index + 1) * 100));
      row.querySelector("button")!.click();
      await nextTick();
      expect(buttons[index]!.getAttribute("aria-expanded")).toBe("true");
      expect(buttons[1 - index]!.getAttribute("aria-expanded")).toBe("false");
    }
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
    const names = () => [...root.querySelectorAll("tbody th")].map((n) => n.textContent);
    expect(names()).toEqual(["tool_6", "tool_5", "tool_4", "tool_3", "tool_2"]);
    root.querySelector<HTMLButtonElement>(".mc-more")!.click();
    await nextTick();
    expect(names()).toHaveLength(7);
    expect(root.querySelector(".mc-more")!.textContent).toContain("Show less");
    expect(root.querySelectorAll("thead th")).toHaveLength(4);
    expect(root.querySelector("tbody td")?.textContent).toBe("16");
    root.querySelector<HTMLButtonElement>(".mc-more")!.click();
    await nextTick();
    expect(names()).toHaveLength(5);
  });
});
