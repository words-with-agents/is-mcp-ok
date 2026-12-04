import type { McpCall, McpSession, McpTool } from "../../../src/types.ts";

/** The causes `answerCauses` names, in the order it applies them. */
export const ANSWER_CAUSE_IDS = [
  "constant-column",
  "null",
  "uuid",
  "color",
  "dotted-prefix",
  "decimals",
  "midnight",
  "indent",
] as const;
type McpAnswerCauseId = (typeof ANSWER_CAUSE_IDS)[number];

/** A call whose answer has the cause (`fail`) and a near miss that doesn't (`pass`). */
export interface AnswerCauseFixture {
  pass: McpCall;
  fail: McpCall;
}

const UUIDS = [
  "3f2b9c1e-7a4d-4e8b-9c0f-1a2b3c4d5e6f",
  "8d7c6b5a-4e3f-4a1b-8c9d-0e1f2a3b4c5d",
] as const;

/** Tools whose inputs take no id, so a UUID in an answer can't be sent back. */
export const answerCauseTools: McpTool[] = [
  {
    name: "lookup",
    description: "Use this to look up demo records by name.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
];

const jsonText = (value: unknown, indent?: number): McpCall["result"] => ({
  content: [{ type: "text", text: JSON.stringify(value, null, indent) }],
});

/**
 * One pass and one fail call per cause. Each fail answer has only its own cause; each pass answer
 * comes close to it without having it. `sentinel` sits in every value that could be private.
 */
export function answerCauseFixtures(
  sentinel: string,
): Record<McpAnswerCauseId, AnswerCauseFixture> {
  const S = sentinel;
  const causeCall = (name: string, result: McpCall["result"]): McpCall => ({
    name,
    arguments: { query: S },
    result,
  });
  return {
    "dotted-prefix": {
      // One dotted key, used once, is not a repeated prefix.
      pass: causeCall("dotted_prefix_pass", jsonText({ "customer.name": S, note: `${S} note` })),
      fail: causeCall(
        "dotted_prefix_fail",
        jsonText({
          "customer.name": S,
          "customer.city": `${S} city`,
          "customer.code": `${S} code`,
        }),
      ),
    },
    uuid: {
      // Ids that aren't UUIDs.
      pass: causeCall("uuid_pass", jsonText({ name: S, ref: `${S}-ord-1` })),
      fail: causeCall("uuid_fail", jsonText({ name: S, ref: UUIDS[0], related: [...UUIDS] })),
    },
    "constant-column": {
      // Every column varies across three rows; two rows sharing a value is too few.
      pass: causeCall(
        "constant_column_pass",
        jsonText({
          rows: [1, 2, 3].map((n) => ({
            name: `${S}-${n}`,
            status: ["open", "held", "done"][n - 1],
          })),
          pair: [1, 2].map((n) => ({ name: `${S}-${n}`, status: "open" })),
        }),
      ),
      fail: causeCall(
        "constant_column_fail",
        jsonText({ rows: [1, 2, 3].map((n) => ({ name: `${S}-${n}`, status: "open" })) }),
      ),
    },
    null: {
      // A null inside an array is an item, not a field.
      pass: causeCall("null_pass", jsonText({ name: S, scores: [1, null, 2] })),
      fail: causeCall(
        "null_fail",
        jsonText({ name: S, note: null, alias: "", tags: [], extra: {} }),
      ),
    },
    decimals: {
      // Four decimals are kept.
      pass: causeCall("decimals_pass", jsonText({ name: S, score: 0.1234, total: 1250.5 })),
      fail: causeCall(
        "decimals_fail",
        jsonText({ name: S, score: 0.123456789, total: 1250.123456 }),
      ),
    },
    midnight: {
      // A key with one timestamp past midnight holds times, not dates.
      pass: causeCall(
        "midnight_pass",
        jsonText({ name: S, due: ["2026-10-01T00:00:00Z", "2026-10-02T13:30:00Z"] }),
      ),
      fail: causeCall(
        "midnight_fail",
        jsonText({ name: S, due: ["2026-10-01T00:00:00Z", "2026-10-08T00:00:00.000Z"] }),
      ),
    },
    color: {
      // A hash that isn't hex, and a color named in prose.
      pass: causeCall("color_pass", jsonText({ name: S, tag: "#bug", label: `${S} in red` })),
      fail: causeCall(
        "color_fail",
        jsonText({ name: S, color: "#ff8800", fill: "rgba(0, 0, 0, 0.4)" }),
      ),
    },
    indent: {
      pass: {
        name: "indent_pass",
        arguments: { query: S },
        result: {
          content: [{ type: "text", text: JSON.stringify({ name: S, city: `${S} city` }) }],
          structuredContent: { name: S, city: `${S} city` },
        },
      },
      fail: causeCall("indent_fail", jsonText({ name: S, city: `${S} city` }, 2)),
    },
  };
}

/** Every cause fixture in one recorded session, with an error answer, as the privacy test wants. */
export function answerCauseSession(sentinel: string): McpSession {
  const fixtures = answerCauseFixtures(sentinel);
  return {
    initialize: {
      protocolVersion: "2025-06-18",
      serverInfo: { name: "answer-causes-fixture", version: "1" },
      instructions: "Look up demo records with lookup.",
    },
    tools: answerCauseTools,
    calls: [
      ...Object.values(fixtures).flatMap(({ pass, fail }) => [pass, fail]),
      {
        name: "lookup",
        arguments: { query: sentinel },
        result: {
          isError: true,
          content: [
            { type: "text", text: `No demo record named ${sentinel}. Try a shorter name.` },
          ],
        },
      },
    ],
  };
}
