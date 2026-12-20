import type { McpClientRule } from "../types.ts";
import { claudeResultRules } from "./result-rules.ts";

export const claudeRules: McpClientRule[] = [...claudeResultRules];
