import { HTTPError, defineHandler } from "nitro/h3";
import { requireRateLimit } from "vite-hub/rate-limit";
import {
  McpScanError,
  clientKey,
  countMcpEvent,
  parseMcpScanInput,
  readJson,
  scanEvent,
  scanMcp,
  type McpScanInput,
} from "../utils/mcp";

/**
  `POST /api/mcp` with `{ url }` or `{ toolList }`, and optional `clients`: an MCP server's tools/list checked against
  what each client does with it. A URL is read once over https, never stored or logged, and a server that wants a
  token gets back the is-mcp-ok command that reads it locally, its HTTP status, and `oauth` when it offers a sign-in the
  visitor's browser can try. Only a daily count per outcome is kept.
*/
export default defineHandler(async (event) => {
  event.res.headers.set("cache-control", "no-store");
  // A URL scan sends up to 43 requests to someone else's server, so an address gets 10 scans a minute.
  await requireRateLimit({ headers: event.req.headers }, "mcp", {
    key: clientKey(event),
    limit: 10,
    window: "1m",
  });
  let input: McpScanInput | undefined;
  try {
    input = parseMcpScanInput(await readJson(event));
    const result = await scanMcp(input, {
      signal: event.req.signal,
      waitUntil: (closing) => event.waitUntil(closing),
    });
    countMcpEvent(event, scanEvent(input));
    return result;
  } catch (error) {
    countMcpEvent(event, scanEvent(input, error));
    if (!(error instanceof McpScanError)) throw error;
    const extra = error.auth ?? {};
    throw new HTTPError({
      status: error.status,
      message: error.message,
      data: { code: error.code, ...extra },
      body: { error: error.code, ...extra },
    });
  }
});
