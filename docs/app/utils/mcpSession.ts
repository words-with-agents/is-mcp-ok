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
    return {
      state: "invalid",
      errors: [
        `This file is too large. Choose a file up to ${MAX_FILE_BYTES / 1024 / 1024} MiB or run npx is-mcp-ok mcp-session.json locally.`,
      ],
    };
  let text: string;
  try {
    text = await file.text();
  } catch {
    // A selected file can move or become unreadable before the browser opens it.
    return {
      state: "invalid",
      errors: [
        "The browser couldn't read the file. Check that it's available on this device and try again.",
      ],
    };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // JSON.parse's message quotes the text around the error, which can be an answer.
    return { state: "invalid", errors: ["Fix the invalid JSON and choose the file again."] };
  }
  const checked = checkMcpSession(value);
  if (!checked.ok) {
    const [first, ...rest] = checked.errors;
    return {
      state: "invalid",
      errors: [`${first} Correct the file and choose it again.`, ...rest],
    };
  }
  return outcome(checked);
}
