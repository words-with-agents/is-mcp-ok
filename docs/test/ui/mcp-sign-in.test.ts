// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from "vue";
import { describe, expect, it, vi } from "vite-plus/test";
import Mcp from "../../app/components/Mcp.vue";
import type { McpCheckError, McpSignIn } from "../../app/lib/mcp";

const URL = "https://mcp.example.com/mcp";
const COMMAND = `npx is-mcp-ok@latest ${URL}`;

async function mount(signIn?: McpSignIn) {
  const props = reactive({
    url: URL,
    error: { code: "auth-required", command: COMMAND, status: 401, oauth: true } as McpCheckError,
    signIn,
  });
  const clicks: number[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  createApp({ render: () => h(Mcp, { ...props, onSignIn: () => clicks.push(1) }) }).mount(root);
  await nextTick();
  const button = () =>
    [...root.querySelectorAll<HTMLButtonElement>(".mc-state button")].find((b) =>
      /Sign/.test(b.textContent!),
    );
  return { root, props, clicks, button };
}

describe("signing in to an MCP server from the page", () => {
  it("offers a sign-in to the host, emits signIn on click, and folds the command", async () => {
    const { root, clicks, button } = await mount("ready");
    expect(root.querySelector(".mc-id h1")?.textContent?.trim()).toBe("mcp.example.com");
    expect(root.querySelector(".mc-endpoint")?.textContent).toBe("mcp.example.com/mcp");
    expect(root.querySelector(".mc-state h2")!.textContent).toBe("Sign in to check this server");
    expect(root.querySelector(".mc-state .mc-priv")!.textContent).toContain(
      "ismcpok.dev never sees the token",
    );
    expect(button()!.textContent!.trim()).toBe("Sign in to mcp.example.com");
    expect(button()!.dataset.variant).toBe("solid");
    button()!.click();
    expect(clicks).toHaveLength(1);
    const fold = root.querySelector<HTMLDetailsElement>(".mc-state details")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")!.textContent).toBe("Or run it on your machine");
    expect(fold.querySelector(".cmd code")!.textContent).toContain(COMMAND);
  });

  it("folds the command under the spinner, and keeps an opened fold when the button arrives", async () => {
    const { root, props, button } = await mount("checking");
    expect(root.querySelector(".mc-status")!.textContent).toContain("Checking sign-in options…");
    expect(button()!.disabled).toBe(true);
    const fold = root.querySelector<HTMLDetailsElement>(".mc-state details")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")!.textContent).toBe("Or run it on your machine");
    expect(fold.querySelector(".cmd code")!.textContent).toContain(COMMAND);
    fold.open = true;
    const copyCommand = fold.querySelector<HTMLButtonElement>(".cmd button")!;
    copyCommand.focus();
    props.signIn = "ready";
    await nextTick();
    expect(root.querySelector(".mc-status")).toBeNull();
    expect(button()!.disabled).toBe(false);
    expect(root.querySelector(".mc-state details")).toBe(fold);
    expect(fold.open).toBe(true);
    expect(document.activeElement).toBe(copyCommand);
  });

  it("replaces the command with the token one, and keeps focus on it, when there is no OAuth", async () => {
    const { root, props } = await mount("checking");
    root.querySelector<HTMLElement>(".mc-state summary")!.focus();
    const command = `${COMMAND} --header "Authorization: Bearer $TOKEN"`;
    props.error = { code: "auth-required", command, status: 401 };
    props.signIn = undefined;
    await nextTick();
    await nextTick();
    expect(root.querySelector(".mc-state details")).toBeNull();
    const commands = [...root.querySelectorAll(".mc-state .cmd code")].map((c) => c.textContent);
    expect(commands).toEqual([`$${command}`]);
    expect(document.activeElement).toBe(root.querySelector(".mc-state .cmd button"));
  });

  it("moves focus from the fold to the command when browser sign-in is blocked", async () => {
    const { root, props } = await mount("checking");
    root.querySelector<HTMLElement>(".mc-state summary")!.focus();
    props.signIn = "blocked";
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(root.querySelector(".mc-state .cmd button"));
  });

  it("explains the one-time hosted read before the visitor chooses sign-in", async () => {
    const { root, props, clicks, button } = await mount("ready");
    props.error.hosted = true;
    await nextTick();
    const text = root.querySelector(".mc-state")!.textContent;
    expect(text).toContain("ismcpok.dev will use your token");
    expect(text).toContain("No tools will run");
    expect(text).toContain("Keep the token on your machine");
    expect(root.querySelector("#mcp-url")).toBeNull();
    expect(text).not.toContain("never sees the token");
    expect(clicks).toEqual([]);
    button()!.click();
    expect(clicks).toHaveLength(1);
  });

  it("disables the button with a busy label while signing in", async () => {
    const { props, button } = await mount("ready");
    props.signIn = "signing-in";
    await nextTick();
    expect(button()!.disabled).toBe(true);
    expect(button()!.getAttribute("aria-busy")).toBe("true");
    expect(button()!.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      "Sign in to mcp.example.com",
    );
    expect(button()!.lastElementChild?.textContent).toBe("Signing in…");
  });

  it("offers both CLI sign-in and a manual token when browser sign-in is blocked", async () => {
    const { root, props } = await mount("blocked");
    const tokenCommand = `${COMMAND} --header "Authorization: Bearer $TOKEN"`;
    props.error = { ...props.error, command: `${COMMAND} --login`, tokenCommand };
    await nextTick();
    const token = root.querySelector<HTMLDetailsElement>(".mc-state details")!;
    expect(token.open).toBe(false);
    expect(token.querySelector("summary")!.textContent).toBe("Use an existing token");
    const commands = [...root.querySelectorAll(".mc-state .cmd code")].map((code) =>
      code.textContent?.replace(/^\$/u, ""),
    );
    expect(commands).toEqual([`${COMMAND} --login`, tokenCommand]);
  });

  it("preserves the issuer refusal and copies a prompt for the manual token command", async () => {
    const { root, props } = await mount();
    const command = `${COMMAND} --header "Authorization: Bearer $TOKEN"`;
    const message = "The callback didn't identify the expected issuer.";
    props.error = { code: "auth-required", command, message };
    await nextTick();
    expect(root.querySelector(".mc-state")!.textContent).toContain(message);
    expect(root.querySelector(".mc-state .cmd code")!.textContent).toContain(command);
    const clipboard = vi.spyOn(navigator.clipboard, "write").mockResolvedValue(undefined);
    try {
      const copyPrompt = [...root.querySelectorAll<HTMLButtonElement>(".mc-state button")].find(
        (button) => button.textContent!.includes("Copy prompt for your agent"),
      );
      copyPrompt!.click();
      const [item] = clipboard.mock.calls[0]![0];
      const copied = await (await item!.getType("text/plain")).text();
      expect(copied).toContain(`Run \`${command}\` with my token`);
    } finally {
      clipboard.mockRestore();
    }
  });

  it("says why the last sign-in didn't finish, under the explanation", async () => {
    const { root, props } = await mount("ready");
    props.error = { ...props.error, message: "The sign-in was declined." };
    await nextTick();
    const lines = [...root.querySelectorAll(".mc-state p")].map((p) => p.textContent!.trim());
    expect(lines[0]).toBe("This tab will read the tools list using your account.");
    expect(lines[1]).toBe("The sign-in was declined.");
  });
});
