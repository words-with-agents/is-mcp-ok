import { mcpUrl, shortUrl } from "./mcp";

export const TRY = [
  ["DeepWiki", "https://mcp.deepwiki.com/mcp", "/deepwiki.png"],
  ["Nuxt", "https://nuxt.com/mcp", "/nuxt.png"],
  ["Linear", "https://mcp.linear.app/mcp", "/linear.svg"],
] as const;
export const exampleNames = Object.fromEntries(TRY.map(([name, url]) => [url, name]));

/**
  `/` is a static file, the same for every query, so a report link would show the empty form until the app loads.
  This runs while the page is parsed and fills the hidden checking state of `Mcp.vue` instead. It is serialized into
  the page, so it may use only its arguments; the server build empties the `window` and `document` globals, so it
  takes the window too. The link is anyone's text: it only ever becomes `textContent`.
*/
function showCheck(
  page: Window,
  toUrl: typeof mcpUrl,
  short: typeof shortUrl,
  names: typeof exampleNames,
) {
  const url = toUrl(new URLSearchParams(page.location.search).get("url") ?? "");
  const early = page.document.querySelector(".mc-early");
  if (!url || !early) return;
  const server = short(url);
  early.querySelector("h1")!.textContent = names[url] ?? server.split("/")[0]!;
  early.querySelector(".mc-endpoint")!.textContent = server;
  early.removeAttribute("hidden");
  page.document.title = `${server} in every MCP client · is-mcp-ok`;
}

export const earlyScript = `<script>(${String(showCheck)})(window,${String(mcpUrl)},${String(shortUrl)},${JSON.stringify(exampleNames)});</script>`;
