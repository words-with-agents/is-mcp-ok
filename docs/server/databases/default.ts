import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { defineDatabase } from "vite-hub/database";

/**
  How many scans `/api/mcp` ran each UTC day, by outcome: `scan-url`, `scan-json`, `auth-required` or `error:<code>`, and how sign-ins from the page went (`oauth-ready`, `oauth-blocked`, `oauth-done`, `oauth-failed`).
  A row holds the day, the event and a count, never a URL, host or tool name.
*/
const mcpCounters = sqliteTable(
  "mcp_counters",
  {
    day: text("day").notNull(),
    event: text("event").notNull(),
    n: integer("n").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.day, table.event] })],
);

// vite-hub needs the D1 id as a literal at build time.
export default defineDatabase({
  schema: { mcpCounters },
  cloudflare: { databaseName: "is-mcp-ok", databaseId: "4afb9ab2-6472-422c-af3c-8844845b7d5b" },
});
