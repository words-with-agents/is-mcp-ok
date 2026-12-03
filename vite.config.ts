import { builtinModules } from "node:module";
import { defineConfig } from "vite-plus";

// The library runs in a Cloudflare Worker and the browser, where code can't be compiled at runtime: no Node
// builtins, no Ajv, and no eval. Its Ajv validators are compiled ahead of time.
const mcpMessage =
  "The is-mcp-ok library runs in Workers and the browser: no Node builtins, Ajv or other packages (the CLI in src/cli is exempt).";
const mcpImports = {
  paths: [...builtinModules, "loadsheet", "ajv", "is-mcp-ok"].map((name) => ({
    name,
    message: mcpMessage,
  })),
  patterns: [{ group: ["node:*", "@loadsheet/*", "loadsheet/*", "ajv/*"], message: mcpMessage }],
};

// Written by test/generated.test.ts.
const generated = ["src/generated/**"];

// What `nuxt build` and `wrangler dev` write in docs.
const nuxtOutput = ["docs/.nuxt/**", "docs/.output/**", "docs/.vitehub/**", "docs/.wrangler/**"];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "is-mcp-ok",
          include: ["test/**/*.test.ts"],
          exclude: ["**/node_modules/**"],
        },
      },
      // The site's page, with Vue's plugin, and its code that runs without Nuxt.
      "docs",
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["**/dist/**", ...nuxtOutput, ...generated] },
  lint: {
    ignorePatterns: ["**/dist/**", ...nuxtOutput, ...generated],
    options: { typeAware: true, typeCheck: false },
    overrides: [
      {
        files: ["src/**"],
        rules: {
          "no-restricted-imports": ["error", mcpImports],
          "no-eval": "error",
          "no-new-func": "error",
        },
      },
      {
        // The CLI runs in Node and may import builtins and Ajv.
        files: ["src/cli/**"],
        rules: { "no-restricted-imports": "off" },
      },
    ],
  },
});
