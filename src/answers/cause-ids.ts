/** The causes `answerCauses` names, in the order `removable` applies them; `indent` comes last because it needs the text. */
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

export type McpAnswerCauseId = (typeof ANSWER_CAUSE_IDS)[number];
