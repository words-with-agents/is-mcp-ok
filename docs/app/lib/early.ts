import { mcpUrl, shortUrl } from "./mcp";

/**
  `/` is a static file, the same for every query, so a report link would show the empty form until the app loads.
  This runs while the page is parsed and fills the hidden checking state of `Mcp.vue` instead. It is serialized into
  the page, so it may use only its arguments; the server build empties the `window` and `document` globals, so it
  takes the window too. The link is anyone's text: it only ever becomes `textContent`.
*/
function showCheck(page: Window, toUrl: typeof mcpUrl, short: typeof shortUrl) {
  const url = toUrl(new URLSearchParams(page.location.search).get("url") ?? "");
  const early = page.document.querySelector(".mc-early");
  if (!url || !early) return;
  const server = short(url);
  early.querySelector("h1")!.textContent = server.split("/")[0]!;
  early.querySelector(".mc-endpoint")!.textContent = server;
  early.removeAttribute("hidden");
  page.document.title = `${server} in every MCP client · is-mcp-ok`;
}

export const earlyScript = `<script>(${String(showCheck)})(window,${String(mcpUrl)},${String(shortUrl)});</script>`;
