// @vitest-environment happy-dom
import { runInThisContext } from "node:vm";
import { createSSRApp, h, nextTick, reactive } from "vue";
import { renderToString } from "vue/server-renderer";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import Mcp from "../../app/components/Mcp.vue";

let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

/** The static page of `/`: the server render without a query, then its script at the address the visitor opened. */
async function staticPage(search: string) {
  window.history.replaceState(null, "", `/${search}`);
  document.title = "MCP inspector and doctor · is-mcp-ok";
  const root = document.createElement("div");
  document.body.append(root);
  root.innerHTML = await renderToString(createSSRApp({ render: () => h(Mcp, { url: "" }) }));
  // happy-dom runs no script of its own.
  for (const script of root.querySelectorAll("script")) runInThisContext(script.textContent);
  cleanup = () => root.remove();
  return root;
}

const shown = (root: HTMLElement) => root.querySelector(".mc-early:not([hidden])");

describe("the static page of a report link", () => {
  it("holds the server's checking state before the app runs, and hydrates into the app's", async () => {
    const root = await staticPage("?url=https%3A%2F%2Fmcp.example.com%2Fteam%2Fmcp");
    expect(shown(root)?.querySelector("h1")?.textContent).toBe("mcp.example.com");
    expect(shown(root)?.querySelector(".mc-endpoint")?.textContent).toBe(
      "mcp.example.com/team/mcp",
    );
    expect(shown(root)?.textContent).toContain("Reading the tools list…");
    expect(document.title).toBe("mcp.example.com/team/mcp in every MCP client · is-mcp-ok");

    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    const props = reactive<{ url: string; pending?: boolean }>({ url: "" });
    const app = createSSRApp({ render: () => h(Mcp, props) });
    app.mount(root);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(shown(root)?.querySelector("h1")?.textContent).toBe("mcp.example.com");

    Object.assign(props, { url: "https://mcp.example.com/team/mcp", pending: true });
    await nextTick();
    expect(root.querySelector(".mc-early")).toBeNull();
    expect(root.querySelector("main h1")?.textContent?.trim()).toBe("mcp.example.com");
    app.unmount();
  });

  it("writes the link as text, never as markup", async () => {
    const root = await staticPage(`?url=${encodeURIComponent('<img src=x onerror="alert(1)">')}`);
    expect(shown(root)?.querySelector("img")).toBeNull();
    expect(shown(root)?.querySelector("h1")?.textContent).toBe('<img src=x onerror="alert(1)">');
  });

  it.each(["", "?url=", "?url=%20", "?code=secret&state=pending"])(
    "leaves the form for %j",
    async (search) => {
      const root = await staticPage(search);
      expect(shown(root)).toBeNull();
      expect(document.title).toBe("MCP inspector and doctor · is-mcp-ok");
    },
  );
});
