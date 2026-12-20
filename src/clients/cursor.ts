import type { McpClientRule } from "../types.ts";
import { cursorResultRules } from "./result-rules.ts";
import { assumedNote, forum, serverName } from "./shared.ts";

const NAME_LIMIT = 60;

const nameLength: McpClientRule = {
  client: "cursor",
  rule: "cursor/name-length",
  scope: "tool",
  effect: "rewritten",
  severity: "info",
  confidence: "medium",
  source: forum(
    "https://forum.cursor.com/t/posthog-mcp-tool-names-too-long/155408/6",
    "The combined server + tool name is exactly 60 characters, and our check fires at “exceeds 60”",
  ),
  check(tool, context) {
    const server = serverName(context);
    const length = server.name.length + tool.name.length;
    if (length <= NAME_LIMIT) return;
    return {
      message: `Cursor warns about \`${tool.name}\` and cuts its name, adding a hash suffix: server name plus tool name is ${length} characters${assumedNote(server)}, over 60.`,
      fix: "Shorten the tool name so server name plus tool name stays within 60 characters.",
      pointer: "/name",
      measured: { value: length, limit: NAME_LIMIT, unit: "characters" },
    };
  },
};

export const cursorRules: McpClientRule[] = [nameLength, ...cursorResultRules];
