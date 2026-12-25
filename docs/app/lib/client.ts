import type { Component } from "vue";
import type { McpItem } from "./items";

export type McpListKind = "tools" | "prompts" | "resources" | "resource-templates";

export interface McpConnection {
  id: string;
  label: string;
  secondary?: string;
  url: string;
  status: "connected" | "signed-out" | "failed" | "authorizing";
  identity?: { name?: string; email?: string; picture?: string };
  server?: {
    name: string;
    title?: string;
    version?: string;
    description?: string;
    instructions?: string;
    protocolVersion?: string;
    capabilities?: { tools?: boolean; prompts?: boolean; resources?: boolean };
  };
}

export interface McpOutcome {
  durationMs: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

/** A host authorizes each operation and returns only data safe for display. */
export interface McpClientAdapter {
  connections: readonly McpConnection[];
  /** Hosts choose whether and where to keep tool inputs. */
  drafts?: Storage;
  /** Supply a list (even an empty one) to offer connection setup through the connect event. */
  servers?: readonly { label: string; url: string; auth?: "console" }[];
  /**
   * A host that reads `tools` in pages may call `onPage` with every tool read so far, until the
   * last page. The returned list must start with those same objects, or the open tool resets.
   */
  list(
    input: { id: string; kind: McpListKind },
    signal: AbortSignal,
    onPage?: (items: McpItem[]) => void,
  ): Promise<McpItem[]>;
  callRestriction?(id: string, tool: string): string | undefined;
  call?(
    input: { id: string; tool: string; arguments: Record<string, unknown> },
    signal: AbortSignal,
  ): Promise<McpOutcome>;
  prompt?(
    input: { id: string; name: string; arguments: Record<string, string> },
    signal: AbortSignal,
  ): Promise<McpOutcome>;
  read?(input: { id: string; uri: string }, signal: AbortSignal): Promise<McpOutcome>;
}

export function accountName(connection: McpConnection) {
  return connection.identity?.name ?? connection.identity?.email ?? connection.label;
}

export const statuses = {
  connected: "Connected",
  "signed-out": "Signed out",
  authorizing: "Signing in",
  failed: "Failed",
};

export type McpConnect = { server: string; another?: boolean };
export type McpView =
  | Exclude<McpListKind, "resource-templates">
  | "skills"
  | "server"
  | "doctor"
  | "costs";

export function itemKind(view: McpView) {
  return view === "doctor" || view === "costs" ? "tools" : view;
}

export interface McpLiveSlots {
  arguments?(scope: {
    schema: McpItem;
    values: McpItem;
    update: (values: McpItem) => void;
    submit: () => void;
  }): unknown;
  result?(scope: { outcome: McpOutcome; code: Component; text: string; request: McpItem }): unknown;
  error?(scope: { title: string; error: unknown; retry?: () => void }): unknown;
}

export function supports(connection: McpConnection, kind: "tools" | "prompts" | "resources") {
  const capabilities = connection.server?.capabilities;
  return connection.status === "connected" && (!capabilities || capabilities[kind] === true);
}
