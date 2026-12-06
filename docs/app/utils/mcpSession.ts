import { checkMcpSession, mcpReport, readMcpSessionLink, type McpSessionCheck } from "is-mcp-ok";
import type { McpCheck } from "../lib/mcp";

/**
  The session page's work, all in the visitor's tab: a session from a link's fragment or a dropped file, checked as
  `is-mcp-ok <file>` and `POST /api/mcp/session` check it, then reported. Nothing here makes a request. The page loads
  this module only when it has a session to read, so the checker stays out of the main bundle.
*/

export type McpSessionOutcome =
  | { state: "done"; report: McpCheck; name?: string }
  | { state: "invalid"; errors: string[] };

/** The most a dropped file may hold: a session the CLI checks fine but a tab shouldn't parse past. */
const MAX_FILE_BYTES = 16 * 1024 * 1024;

function outcome(checked: McpSessionCheck): McpSessionOutcome {
  if (!checked.ok) return { state: "invalid", errors: checked.errors };
  const name = checked.session.initialize?.serverInfo?.name;
  return { state: "done", report: mcpReport(checked.session), ...(name ? { name } : {}) };
}

/** The session in a link's fragment, `#s=<code>`. */
export async function openSessionLink(hash: string): Promise<McpSessionOutcome> {
  return outcome(await readMcpSessionLink(hash));
}

/** A dropped or picked `mcp-session.json`. */
export async function openSessionFile(file: Blob): Promise<McpSessionOutcome> {
  if (file.size > MAX_FILE_BYTES)
    return { state: "invalid", errors: [`The file is over ${MAX_FILE_BYTES / 1024 / 1024} MB.`] };
  let value: unknown;
  try {
    value = JSON.parse(await file.text());
  } catch {
    // JSON.parse's message quotes the text around the error, which can be an answer.
    return { state: "invalid", errors: ["The file isn't JSON."] };
  }
  return outcome(checkMcpSession(value));
}
