import { expect, test } from "vite-plus/test";

import handler from "../server/home.ts";

const page =
  '<head><title>MCP inspector and doctor · is-mcp-ok</title><meta property="og:title" content="MCP inspector and doctor · is-mcp-ok"><meta property="og:description" content="Paste a URL."></head>';

/** Runs the handler for one request, with the asset binding recording what it was asked for. */
async function visit(address: string, method = "GET") {
  const asked: [string, RequestInit | undefined][] = [];
  const asset = new Response(page, { headers: { etag: '"a"', "referrer-policy": "no-referrer" } });
  const req = new Request(`https://ismcpok.dev${address}`, {
    method,
    headers: { "if-none-match": '"a"' },
  });
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push([input instanceof Request ? input.url : String(input), init]);
    return asset;
  };
  Object.assign(req, { runtime: { cloudflare: { env: { ASSETS: { fetch } } } } });
  const response = (await handler({ req } as never)) as Response | undefined;
  return { asked, asset, response };
}

test.each([
  ["/", "GET"],
  ["/?url=", "GET"],
  ["/?code=secret&state=pending", "GET"],
  ["/?url=mcp.example.com", "POST"],
])("%s with %s gets the static page's own answer", async (address, method) => {
  const { asked, asset, response } = await visit(address, method);
  expect(response).toBe(asset);
  expect(asked).toEqual([[`https://ismcpok.dev${address}`, expect.objectContaining({ method })]]);
  expect(new Headers(asked[0]![1]!.headers).get("if-none-match")).toBe('"a"');
});

test("a report link's preview names the server", async () => {
  const { asked, response } = await visit("/?url=https%3A%2F%2Fmcp.example.com%2Fmcp%2F");
  const html = await response!.text();
  expect(html).toContain("<title>mcp.example.com/mcp in every MCP client · is-mcp-ok</title>");
  expect(html).toContain('content="Does mcp.example.com/mcp work in every MCP client?"');
  expect(html).toContain('content="Paste a URL."');
  // Neither the link nor the visitor's validators reach the asset, and the file's ETag doesn't name this answer.
  expect(asked).toEqual([["https://ismcpok.dev/", undefined]]);
  expect(response!.headers.get("etag")).toBeNull();
  expect(response!.headers.get("referrer-policy")).toBe("no-referrer");
});

test("text from the link stays text", async () => {
  const link = `"><script>alert(1)</script>$&`;
  const { response } = await visit(`/?url=${encodeURIComponent(link)}`);
  const html = await response!.text();
  expect(html).not.toContain("<script>");
  expect(html).toContain(
    'content="Does &quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;$&amp; work in every MCP client?"',
  );
});

test("a HEAD of a report link sends no body", async () => {
  const { response } = await visit("/?url=mcp.example.com", "HEAD");
  expect(response!.body).toBeNull();
});

test("without the asset binding, or off `/`, Nuxt answers", async () => {
  const req = new Request("https://ismcpok.dev/?url=mcp.example.com");
  expect(await handler({ req } as never)).toBeUndefined();
  expect((await visit("/docs")).response).toBeUndefined();
});
