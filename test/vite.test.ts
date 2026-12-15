import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { mcpInspector, type McpInspectorContext } from "is-mcp-ok/vite";

function dock() {
  const entries = new Set<string>();
  const register = vi.fn(({ id }: { id: string }) => entries.add(id));
  const hostStatic = vi.fn<(base: string, directory: string) => void>();
  const use = vi.fn<NonNullable<McpInspectorContext["viteServer"]>["middlewares"]["use"]>();
  const context: McpInspectorContext = {
    mode: "dev",
    viteConfig: { base: "/shop/", plugins: [] },
    viteServer: { middlewares: { use } },
    views: { hostStatic },
    docks: { views: entries, register },
  };
  return { context, hostStatic, register, use };
}

test("the public Vite plugin mounts one prebuilt panel under the app base", () => {
  const { context, hostStatic, register, use } = dock();
  mcpInspector({ endpoint: "/api/rpc" }).devtools.setup(context);
  mcpInspector({ endpoint: "/other" }).devtools.setup(context);
  expect(register).toHaveBeenCalledExactlyOnceWith({
    id: "is-mcp-ok",
    title: "MCP client",
    icon: "/shop/__mcp-client/logo.svg",
    type: "iframe",
    url: "/shop/__mcp-client/",
  });
  expect(hostStatic).toHaveBeenCalledTimes(1);
  const [base, directory] = hostStatic.mock.calls[0]!;
  expect(base).toBe("/shop/__mcp-client/");
  expect(readFileSync(join(directory, "logo.svg"))).toEqual(readFileSync("docs/public/logo.svg"));
  const html = readFileSync(join(directory, "index.html"), "utf8");
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]!);
  expect(assets.length).toBeGreaterThanOrEqual(2);
  for (const asset of assets) {
    expect(asset).toMatch(/^\.\/assets\//);
    expect(readFileSync(join(directory, asset)).length).toBeGreaterThan(0);
  }
  expect(use).toHaveBeenCalledTimes(1);
  const [path, serveConfig] = use.mock.calls[0]!;
  expect(path).toBe(base + "config.json");
  const end = vi.fn();
  serveConfig({ url: "/?endpoint=//other.example" }, { setHeader: vi.fn(), end });
  expect(JSON.parse(end.mock.calls[0]![0])).toEqual({ base: "/shop/", endpoint: "/api/rpc" });
});

test("the panel is absent from builds and contexts without a Vite server", () => {
  const plugin = mcpInspector({ endpoint: "/mcp" });
  expect(plugin.apply).toBe("serve");
  const { context, hostStatic, register, use } = dock();
  plugin.devtools.setup({ ...context, mode: "build" });
  plugin.devtools.setup({ ...context, viteServer: undefined });
  expect(register).not.toHaveBeenCalled();
  expect(hostStatic).not.toHaveBeenCalled();
  expect(use).not.toHaveBeenCalled();
});

test.each([
  "mcp",
  "//other.example",
  "/\\other.example",
  "https://other.example",
  "/mcp?key=1",
  "/mcp#key",
])("the plugin rejects %s as a configured MCP path", (endpoint) =>
  expect(() => mcpInspector({ endpoint })).toThrow(/same-origin MCP path/),
);
