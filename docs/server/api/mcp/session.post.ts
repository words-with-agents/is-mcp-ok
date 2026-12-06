import { checkMcpSession, readMcpSessionLink } from "is-mcp-ok";
import { defineHandler } from "nitro/h3";
import { requireRateLimit } from "vite-hub/rate-limit";
import { McpScanError, clientKey, countMcpEvent, readJson } from "../../utils/mcp";

/**
  `POST /api/mcp/session` with a recorded session, or `{ link }` with a session link: answers `{ ok: true, tools, calls }`,
  or 422 with `{ ok: false, errors }`, each error a JSON path and what is wrong there, quoting no value. It is the check
  `is-mcp-ok <file>` and the session page run themselves, for an agent that has neither. Parse and discard: the session
  lives in this request's memory only, nothing about it is stored or logged, and the counter gets the outcome alone.
*/
export default defineHandler(async (event) => {
  event.res.headers.set("cache-control", "no-store");
  await requireRateLimit({ headers: event.req.headers }, "mcp-session", {
    key: clientKey(event),
    limit: 30,
    window: "1m",
  });
  let body: unknown;
  try {
    body = await readJson(event);
  } catch (error) {
    if (!(error instanceof McpScanError)) throw error;
    event.res.status = error.status;
    return { ok: false, errors: [error.message] };
  }
  const link = linkOf(body);
  const checked = link === undefined ? checkMcpSession(body) : await readMcpSessionLink(link);
  countMcpEvent(event, checked.ok ? "session-ok" : "session-invalid");
  if (!checked.ok) {
    event.res.status = 422;
    return { ok: false, errors: checked.errors };
  }
  return {
    ok: true,
    tools: checked.session.tools.length,
    calls: checked.session.calls?.length ?? 0,
  };
});

/** `{ link }` and nothing else is a link; any other body is the session itself. */
function linkOf(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body) || !("link" in body))
    return undefined;
  return Object.keys(body).length === 1 && typeof body.link === "string" ? body.link : undefined;
}
