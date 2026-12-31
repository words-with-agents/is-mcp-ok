import type { McpClientRule, McpClientVariants, McpObservation } from "./types.ts";

/** The variants each client has. A client missing here runs MCP tools one way. */
export const MCP_CLIENT_VARIANTS: {
  readonly [Client in keyof McpClientVariants]: readonly McpClientVariants[Client][];
} = {
  codex: ["direct-calls", "code-mode"],
  "copilot-studio": ["standard-harness", "copilot-harness"],
  cursor: ["cli", "ide"],
};

/**
 * What real clients did with each rule's fixture from `/api/fixtures/mcp/<client>/<rule>`. A rule
 * without a row hasn't been tested in a client yet.
 */
export const mcpObservations: readonly McpObservation[] = [
  {
    rule: "claude-code/tool-name-length",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The probe whose full name `mcp__fx__<name>` is 130 characters was missing from the tools Claude Code loaded and sent to the API, while `probe_control` loaded.",
    evidence: 'init tools: ["mcp__fx__probe_control"]; server status "connected"',
  },
  {
    rule: "claude-code/property-name",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: 'The probe with the top-level property "page size" was left out of the tools Claude Code loaded and sent to the API, while `probe_control` loaded.',
    evidence: 'init tools: ["mcp__fx__probe_control"]',
  },
  {
    rule: "claude-code/schema-draft-2020-12",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The probe whose schema uses array-form `items`, invalid in draft 2020-12, was left out of the tools Claude Code loaded and sent to the API, while `probe_control` loaded.",
    evidence: 'init tools: ["mcp__fx__probe_control"]',
  },
  {
    rule: "claude-code/invalid-tool",
    version: "2.1.358",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "The probe whose schema has a root `oneOf` and no `type` was missing from the tools Claude Code sent to the API, while `probe_control` was there.",
    evidence: "API tools: mcp__fx__probe_control, no mcp__fx__probe_invalid_tool",
  },
  {
    rule: "claude-code/root-combinator",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "Claude Code removed the root `anyOf`, merged its branches into one object schema with `additionalProperties: true`, and put an Input constraint sentence before the description.",
    evidence:
      'description: "Input constraint: Provide parameters for at least one of: (x) or (y).\\n\\nCall me with x=1."; schema: {"type":"object","properties":{"x":…,"y":…},"required":["x"],"additionalProperties":true}',
  },
  {
    rule: "claude-code/description-length",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "With tool search off, the 4,097-character description reached the API cut at 4,096 characters plus a truncation marker; with tool search on, the deferred tool kept all 4,097 characters.",
    evidence:
      'upfront: length 4109, ends "... LOADSHEET_SENTINEL_EN… [truncated]"; deferred: length 4097, ends "LOADSHEET_SENTINEL_END"',
  },
  {
    rule: "claude-code/instructions-length",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The 4,097-character server instructions reached the prompt cut at 4,096 characters plus a truncation marker, so the sentinel at the end was lost.",
    evidence: '## fx section length 4109, ends "... LOADSHEET_SENTINEL_EN… [truncated]"',
  },
  {
    rule: "claude-code/missing-instructions",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "With tool search on, a server without instructions showed up only as two tool names in the deferred tools list, with no instructions section for it.",
    evidence:
      'deferred list: "mcp__fx__probe_control\\nmcp__fx__probe_missing_instructions"; no "## fx" instructions section',
  },
  {
    rule: "claude-code/normalized-text",
    version: "2.1.358",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Claude Code sent the enum of `probe_normalized_text` in its NFKC form, so Claude saw values the server never declared; a stand-in model endpoint was used, since the text changes before the request reaches the model.",
    evidence: 'served: "enum":["①","ﬁ"]; sent to the model: "enum":["1","fi"]',
  },
  {
    rule: "claude-code/name-characters",
    version: "2.1.358",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Claude Code sent `probe.name_characters` to the API as `mcp__s__probe_name_characters`.",
    evidence: 'tools sent: ["mcp__s__probe_control","mcp__s__probe_name_characters"]',
  },
  {
    rule: "claude-code/duplicate-name",
    version: "2.1.358",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Of the two tools named `probe_duplicate_name`, Claude Code sent only the first to the API.",
    evidence:
      'tools sent: ["mcp__s__probe_control","mcp__s__probe_duplicate_name"]; description sent: "Call me with x=1."',
  },
  {
    rule: "claude-code/result-saved-to-file",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "A 30,000-character result from a tool that declares `anthropic/maxResultSizeChars` of 20,000 was saved to a file, and the model got only the path and a 2 KB preview.",
    evidence:
      "<persisted-output> Output too large (29.3KB). Full output saved to: <project>/tool-results/<id>.json  Preview (first 2KB): …",
  },
  {
    rule: "claude-code/error-result-truncated",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The 20,000-character error reached the model as its first and last 5,000 characters with a marker between them, so the middle sentinel was dropped and the end one kept.",
    evidence:
      'tool_result length 10040, contains "... [10000 characters truncated] ...", ends "LOADSHEET_SENTINEL_END", no LOADSHEET_SENTINEL_MIDDLE',
  },
  {
    rule: "claude-code/result-token-warning",
    version: "2.1.332",
    date: "2026-11-30",
    outcome: "not-reproduced",
    note: "No warning appeared in the `claude -p` output for a result of about 11,250 estimated tokens; the warning belongs to the interactive transcript, which wasn't tested.",
    evidence:
      "tool_result length 45000 with both sentinels; stream-json events: init, thinking_tokens, assistant, user, result only",
  },
  {
    rule: "codex/schema-size",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The probe's 7,386-byte input schema reached the model with every description stripped, leaving 1,512 bytes, while `probe_control` kept its description.",
    evidence:
      'probe_schema_size parameters: {"type":"object","properties":{"field_0":{"type":"string"},…}} (0 descriptions); probe_control: {"x":{"type":"integer","description":"Pass 1."}}',
  },
  {
    rule: "codex/dropped-constraints",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "Codex sent the model `x` as a plain integer with its description, without its `maximum: 100`.",
    evidence:
      'served: {"x":{"type":"integer","description":"Pass 1.","maximum":100}}; model saw: {"x":{"type":"integer","description":"Pass 1."}}',
  },
  {
    rule: "codex/untyped-schema",
    version: "0.180.0",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Codex sent the untyped property as an empty schema without its description; a stand-in model endpoint was used, since the schema is rewritten before the request reaches the model.",
    evidence:
      'served: {"value":{"description":"Any JSON value. Leave out."}}; model saw: {"value":{},"x":{"type":"integer","description":"Pass 1."}}',
  },
  {
    rule: "codex/assumed-string",
    version: "0.180.0",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Codex added string `items` to the array that declares none; a stand-in model endpoint was used, since the schema is rewritten before the request reaches the model.",
    evidence:
      'served: {"rows":{"type":"array","description":"Leave out."}}; model saw: {"rows":{"type":"array","description":"Leave out.","items":{"type":"string"}}}',
  },
  {
    rule: "codex/name-characters",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "The model saw and called the tool as `probe_name_characters`, and Codex routed the call to the server's `probe.name_characters`.",
    evidence:
      'function_call name probe_name_characters; server echo {"tool":"probe.name_characters","arguments":{"x":1}}',
  },
  {
    rule: "codex/name-length",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "With `mcp__fx__` the 121-character name came to 130 characters, so Codex cut it to 119 characters ending in a 12-character hash, and calls still reached the original tool.",
    evidence:
      'model saw probe_name_length_xxxx…xxxx_fcfbdcc85173 (119 chars); server echo {"tool":"probe_name_length_xxxx…xxxx_end","arguments":{"x":1}}',
  },
  {
    rule: "codex/duplicate-name",
    version: "0.180.0",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Of the two tools named `probe_duplicate_name`, Codex sent only the first; a stand-in model endpoint was used, since the tools are chosen before the request reaches the model.",
    evidence:
      'tools sent: ["probe_control","probe_duplicate_name"]; description sent: "Call me with x=1."',
  },
  {
    rule: "codex/invalid-tool",
    version: "0.180.0",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "With a number as an icon's `mimeType` in the probe, Codex sent the model no tool from the server, not even the clean `probe_control`.",
    evidence: "model tools: none from fx",
  },
  {
    rule: "codex/unsupported-schema",
    version: "0.180.0",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "The probe with a number as a property's `description` was missing from the tools Codex sent to the model, while `probe_control` was there.",
    evidence: "model tools: probe_control, no probe_unsupported_schema",
  },
  {
    rule: "codex/structured-content-replaces-text",
    variant: "direct-calls",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "Calling the tool directly (gpt-5.5), the model got only the `structuredContent` JSON and never the text content.",
    evidence:
      'function_call_output "Output:\\n{\\"from\\":\\"structuredContent\\",\\"sentinel\\":\\"LOADSHEET_SENTINEL_STRUCTURED\\"}"',
  },
  {
    rule: "codex/structured-content-replaces-text",
    variant: "code-mode",
    version: "0.172.0",
    date: "2026-11-30",
    outcome: "not-reproduced",
    note: "In code mode (gpt-5.6-luna), the script got both the text content and `structuredContent`.",
    evidence:
      '{"content":[{"type":"text","text":"Text content that structuredContent replaces. LOADSHEET_SENTINEL_END"}],"structuredContent":{…}}',
  },
  {
    rule: "gemini-cli/name-characters",
    version: "0.71.1",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "Gemini CLI declared `probe/name_characters` to the model as `mcp_loadsheet_probe_name_characters`, and the call still reached the original name; a stand-in model endpoint was used, since the renaming happens before the request reaches the model.",
    evidence:
      'functionDeclarations: mcp_loadsheet_probe_control, mcp_loadsheet_probe_name_characters; server echo {"tool":"probe/name_characters","arguments":{"x":1}}',
  },
  {
    rule: "gemini-cli/name-length",
    version: "0.71.1",
    date: "2026-11-30",
    outcome: "confirmed",
    note: "Gemini CLI cut the 72-character qualified name to 63 characters with `...` in the middle and the call still worked, but its warning didn't show in `-p --debug` output; a stand-in model endpoint was used, since the cut happens before the request reaches the model.",
    evidence:
      'functionDeclarations: mcp_loadsheet_probe_name_lengt...xxxxxxxxxxxxxxxxxxxxxxxxxx_end (63 chars); server echo {"tool":"probe_name_length_xxx…_end","arguments":{"x":1}}',
  },
  {
    rule: "gemini-cli/duplicate-name",
    version: "0.74.1",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "Of the two tools named `probe_duplicate_name`, Gemini CLI sent only the last; a stand-in model endpoint was used, since the tools are chosen before the request reaches the model.",
    evidence:
      'tools sent: ["mcp_s_probe_control","mcp_s_probe_duplicate_name"]; description sent: "Call me with x=1. The second tool of this name."',
  },
  {
    rule: "gemini-cli/invalid-tool",
    version: "0.74.1",
    date: "2026-12-31",
    outcome: "confirmed",
    note: "With `title: null` in the probe, Gemini CLI sent the model no tool from the server, not even the clean `probe_control`.",
    evidence: "functionDeclarations: none from fx",
  },
  {
    rule: "copilot-studio/numeric-exclusive-minimum",
    variant: "copilot-harness",
    version: "2026-11",
    date: "2026-11-30",
    outcome: "not-reproduced",
    note: "On the Microsoft Copilot harness, a replayed 70-tool list with integer `exclusiveMinimum` values listed every tool, and two calls succeeded, one to a tool with an integer `exclusiveMinimum`.",
    evidence:
      'tools/list: 70 tools listed; tools/call whoami: ok; tools/call prepare_file_upload ({"size":{"type":"integer","exclusiveMinimum":0}}): ok',
  },
];

/** Whether an observation is about this rule as it is scoped: same variant, or the rule has none. */
function observationCounts(rule: McpClientRule, observation: McpObservation): boolean {
  return (
    observation.rule === rule.rule &&
    (rule.variant === undefined || observation.variant === rule.variant)
  );
}

/** The latest confirmed observation that counts for the rule. */
export function observedBy(rule: McpClientRule): McpObservation | undefined {
  let latest: McpObservation | undefined;
  for (const observation of mcpObservations)
    if (
      observation.outcome === "confirmed" &&
      observationCounts(rule, observation) &&
      (!latest || observation.date > latest.date)
    )
      latest = observation;
  return latest;
}
