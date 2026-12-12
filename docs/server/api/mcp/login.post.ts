import {
  discoverMcpAuthorization,
  finishMcpAuthorization,
  McpAuthError,
  mcpReport,
  type McpPendingAuthorization,
} from "is-mcp-ok";
import { defineHandler } from "nitro/h3";
import { requireRateLimit } from "vite-hub/rate-limit";
import { SITE_ORIGIN, WEB_CLIENT_URL, type LoginResponse } from "../../../shared/mcpLogin";
import { checkMcpUrl, clientKey, isRecord, readJson, readServer } from "../../utils/mcp";

/** Only the first-party web client can complete a hosted sign-in. Never take a fetch destination from the callback. */
function matches(
  pending: unknown,
  resource: string,
  issuer: string,
  tokenEndpoint: string,
): pending is McpPendingAuthorization {
  return (
    isRecord(pending) &&
    pending.clientId === WEB_CLIENT_URL &&
    pending.redirectUri === `${SITE_ORIGIN}/` &&
    pending.resource === resource &&
    pending.issuer === issuer &&
    pending.tokenEndpoint === tokenEndpoint &&
    typeof pending.state === "string" &&
    !!pending.state &&
    typeof pending.verifier === "string" &&
    !!pending.verifier &&
    typeof pending.createdAt === "number" &&
    pending.createdAt <= Date.now()
  );
}

/** The server handles only same-origin OAuth with client metadata. Registration and third-party issuers stay local. */
export default defineHandler(async (event): Promise<LoginResponse> => {
  event.res.headers.set("cache-control", "no-store");
  await requireRateLimit({ headers: event.req.headers }, "mcp-login", {
    key: clientKey(event),
    limit: 10,
    window: "1m",
  });
  const refuse = (status: number): LoginResponse => {
    event.res.status = status;
    return { error: "failed" };
  };
  if (
    event.req.headers.get("origin") !== SITE_ORIGIN ||
    event.req.headers.get("content-type") !== "application/json"
  )
    return refuse(403);
  try {
    const body = await readJson(event);
    if (!isRecord(body) || typeof body.url !== "string") return refuse(400);
    const fields = Object.keys(body).length;
    if (
      fields !== 1 &&
      (fields !== 3 || typeof body.callback !== "string" || !isRecord(body.pending))
    )
      return refuse(400);
    const url = checkMcpUrl(body.url);
    const sameOrigin = (value: string) => {
      if (checkMcpUrl(value).origin !== url.origin)
        throw new McpAuthError("Unexpected origin.", "invalid-metadata");
    };
    const options = {
      signal: AbortSignal.any([event.req.signal, AbortSignal.timeout(15_000)]),
      fetch: ((input, init) => {
        sameOrigin(input instanceof Request ? input.url : String(input));
        return globalThis.fetch(input, { ...init, redirect: "manual" });
      }) satisfies typeof globalThis.fetch,
    };
    // Rediscover on return so a caller cannot choose where the Worker sends the code or verifier.
    const challenge = await options.fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      signal: options.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "ismcpok.dev", version: "1" },
        },
      }),
    });
    const wwwAuthenticate =
      challenge.status === 401 || challenge.status === 403
        ? challenge.headers.get("www-authenticate")
        : null;
    void challenge.body?.cancel().catch(() => {});
    const { resource, authorizationServer, scopes } = await discoverMcpAuthorization(url, {
      ...options,
      ...(wwwAuthenticate ? { wwwAuthenticate } : {}),
    });
    const {
      issuer,
      authorization_endpoint,
      token_endpoint,
      client_id_metadata_document_supported,
    } = authorizationServer;
    if (client_id_metadata_document_supported !== true) return refuse(422);
    for (const endpoint of [resource, issuer, authorization_endpoint, token_endpoint])
      sameOrigin(endpoint);
    if (typeof body.callback !== "string")
      return {
        discovery: {
          hosted: true,
          resource,
          resourceMetadata: { resource, authorization_servers: [issuer] },
          authorizationServer: {
            issuer,
            authorization_endpoint,
            token_endpoint,
            client_id_metadata_document_supported,
          },
          scopes,
        },
      };
    if (!matches(body.pending, resource, issuer, token_endpoint)) return refuse(400);
    const token = await finishMcpAuthorization(
      body.pending,
      new URLSearchParams(body.callback),
      options,
    );
    const list = await readServer(url, body.url, options, token.accessToken);
    return { report: mcpReport(list, { url: url.href }) };
  } catch (error) {
    // OAuth errors can quote upstream input. Only the local code may leave this request.
    if (error instanceof McpAuthError) return { error: error.code };
    return refuse(400);
  }
});
