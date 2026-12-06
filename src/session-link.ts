import { checkMcpSession, type McpSessionCheck } from "./input.ts";
import type { McpSession } from "./types.ts";

/**
 * A recorded session rides to ismcpok.dev in a link's fragment, `/session#s=<code>`, where `code`
 * is the session's JSON, deflate-raw compressed and base64url encoded. A browser never sends the
 * fragment with a request, so loading the link shows the report without the session reaching the
 * site's server.
 */

/** The page that reads a session link, and takes a dropped `mcp-session.json`. */
export const MCP_SESSION_PAGE = "https://ismcpok.dev/session";

/**
 * The longest link `mcpSessionLink` makes, in characters. Browsers take longer URLs, but past this
 * a link is hard to paste from a terminal or a chat, so a larger session goes onto the page as a file.
 */
export const MCP_SESSION_LINK_MAX = 32 * 1024;

/** The most bytes a link may inflate to: a few kilobytes of fragment can't fill the tab or a Worker. */
const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

const PARAM = "s";

/** A link that opens `session` on `page`, or the size that prevents the session from fitting. */
export async function mcpSessionLink(
  session: McpSession,
  { page = MCP_SESSION_PAGE, max = MCP_SESSION_LINK_MAX } = {},
): Promise<{ link: string } | { tooLong: number } | { tooLargeBytes: number }> {
  const json = new TextEncoder().encode(JSON.stringify(session));
  if (json.byteLength > MAX_INFLATED_BYTES) return { tooLargeBytes: json.byteLength };
  const bytes = await pipe(json, new CompressionStream("deflate-raw"));
  const link = `${page}#${PARAM}=${base64url(bytes)}`;
  return link.length > max ? { tooLong: link.length } : { link };
}

/**
 * The session a link carries, checked as `checkMcpSession` checks a file. Takes the whole link,
 * its fragment (`#s=…`) or the code alone. A link that doesn't decode is one more error, which,
 * like every other, quotes nothing from the link.
 */
export async function readMcpSessionLink(link: string): Promise<McpSessionCheck> {
  const code = codeOf(link);
  if (!code) return invalid(`The link carries no session: expected #${PARAM}=<code>.`);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64url(code);
  } catch {
    // atob's message can quote the input.
    return invalid("The session code isn't base64url.");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await pipe(bytes, new DecompressionStream("deflate-raw"), MAX_INFLATED_BYTES),
    );
  } catch (error) {
    return invalid(
      error instanceof TooLarge
        ? `The session inflates past ${MAX_INFLATED_BYTES / 1024 / 1024} MiB.`
        : "The session code isn't deflate-raw compressed UTF-8; the link may be cut short.",
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // JSON.parse's message quotes the text around the error, which can be an answer.
    return invalid("The session isn't JSON.");
  }
  return checkMcpSession(value);
}

const invalid = (error: string): McpSessionCheck => ({ ok: false, errors: [error] });

function codeOf(link: string): string | undefined {
  const hash = link.indexOf("#");
  if (hash === -1) return /^[\w-]+$/u.test(link.trim()) ? link.trim() : undefined;
  return new URLSearchParams(link.slice(hash + 1)).get(PARAM)?.trim() || undefined;
}

class TooLarge extends Error {}

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
  max = Infinity,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      // The inflated bytes are dropped either way; a failed cancel changes nothing.
      await reader.cancel().catch(() => {});
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function fromBase64url(code: string): Uint8Array<ArrayBuffer> {
  if (!/^[\w-]+$/u.test(code)) throw new TypeError("not base64url");
  const binary = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
