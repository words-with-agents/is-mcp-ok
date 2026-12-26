import { defineHandler } from "nitro/h3";
import { homeTitles, mcpUrl } from "../app/lib/mcp";
import { esc } from "../app/lib/reportUi";

/*
  The Worker runs first on `/` for what the static page cannot answer: Markdown, which nuxt-agent-discovery negotiates
  before this runs, and a report link's preview, whose reader runs no script. Anything else gets the file as it is.
*/
export default defineHandler(async (event) => {
  // SAFETY: Nitro types the Worker's env as unknown. ASSETS is the binding wrangler.json declares, checked below.
  const env = event.req.runtime?.cloudflare?.env as
    | { ASSETS?: { fetch: typeof fetch } }
    | undefined;
  const address = new URL(event.req.url);
  // Without the binding this is the prerender or the dev server, where Nuxt renders the page.
  if (!env?.ASSETS || address.pathname !== "/") return;
  const { method, headers: sent } = event.req;
  const url = mcpUrl(address.searchParams.get("url") ?? "");
  // By its address: the binding reads Nitro's request object as a URL when it has a body.
  if (!url || (method !== "GET" && method !== "HEAD"))
    return env.ASSETS.fetch(event.req.url, { method, headers: sent });

  // The page is fetched without the link's query or validators: its ETag names the file, not what is sent here.
  const page = await env.ASSETS.fetch(new URL("/", address));
  const { title, ogTitle } = homeTitles(url);
  const html = (await page.text())
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(
      /(<meta property="og:title" content=")[^"]*/,
      (_, start: string) => start + esc(ogTitle),
    );
  const headers = new Headers(page.headers);
  headers.delete("etag");
  headers.delete("content-length");
  return new Response(method === "HEAD" ? null : html, { status: page.status, headers });
});
