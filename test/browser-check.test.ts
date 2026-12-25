import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test } from "vite-plus/test";
import { checkMcpBrowser } from "../src/index.ts";

const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});

async function serve(answer: (response: ServerResponse, accept: string | undefined) => void) {
  const server = createServer((request, response) => answer(response, request.headers.accept));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

test.each([
  ["a redirect", 302, { location: "https://example.com/docs" }],
  ["an HTML page", 200, { "content-type": "text/html; charset=utf-8" }],
])("passes when the browser gets %s", async (_name, status, headers) => {
  const url = await serve((response) => {
    response.writeHead(status, headers);
    response.end("<h1>docs</h1>");
  });
  expect(await checkMcpBrowser(url)).toEqual([]);
});

test.each([
  ["a 405 JSON error", 405, { "content-type": "application/json" }],
  ["a 401 JSON error", 401, { "content-type": "application/json" }],
  ["a 404 HTML error page", 404, { "content-type": "text/html" }],
  ["a redirect with no Location", 302, {}],
  ["a 200 JSON body", 200, { "content-type": "application/json" }],
])("warns when the browser gets %s", async (_name, status, headers) => {
  const url = await serve((response) => {
    response.writeHead(status, headers);
    response.end('{"error":"secret-body"}');
  });
  const advice = await checkMcpBrowser(url);
  expect(advice).toHaveLength(1);
  expect(advice[0]).toMatchObject({ rule: "browser/no-page", severity: "info", status });
  expect(JSON.stringify(advice)).not.toContain("secret-body");
});

test("asks for HTML only, without credentials, and never follows a redirect", async () => {
  let accept: string | undefined;
  let hits = 0;
  const url = await serve((response, header) => {
    hits++;
    accept = header;
    response.writeHead(307, { location: "http://127.0.0.1:1/elsewhere" });
    response.end();
  });
  expect(await checkMcpBrowser(url)).toEqual([]);
  expect(accept).toBe("text/html");
  expect(hits).toBe(1);
});

test("gives no advice when the request fails or the URL is not an endpoint", async () => {
  const url = await serve((response) => response.destroy());
  expect(await checkMcpBrowser(url)).toEqual([]);
  expect(await checkMcpBrowser("not a url")).toEqual([]);
});

test("gives no advice for a page that stalls, without holding the report back", async () => {
  const url = await serve(() => {});
  expect(await checkMcpBrowser(url)).toEqual([]);
}, 5_000);
