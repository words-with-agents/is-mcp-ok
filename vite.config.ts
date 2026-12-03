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

// Written by packages/is-mcp-ok/scripts/generate.ts.
const generated = ["packages/is-mcp-ok/src/generated/**"];

// TEMPORARY: code copied from loadsheet that is not ported yet (the CLI, the site's server and its tests, and the
// docs). Each folder leaves this list when its unit lands.
const notPorted = [
  "packages/loadsheet/**",
  "apps/site/server/**",
  "apps/site/content/**",
  "apps/site/test/mcp.test.ts",
  "apps/site/test/mcp-fixtures.test.ts",
  "docs/**",
];

// What `nuxt build` and `wrangler dev` write in apps/site.
const nuxtOutput = [
  "apps/site/.nuxt/**",
  "apps/site/.output/**",
  "apps/site/.vitehub/**",
  "apps/site/.wrangler/**",
];

export default defineConfig({
  run: {
    tasks: {
      "packages:build": {
        // The site builds after the library it imports.
        command: 'pnpm -r --filter "./packages/*" --filter @is-mcp-ok/site run build',
        cache: {
          input: [
            "packages/*/src/**",
            "apps/site/app/**",
            "apps/site/server/**",
            "apps/site/public/**",
            "apps/site/nuxt.config.ts",
            "apps/site/package.json",
            "packages/*/scripts/**",
            "packages/*/package.json",
            "packages/*/tsdown.config.ts",
            "packages/*/README.md",
            "packages/*/LICENSE",
            "tsdown.shared.ts",
            "tsconfig.json",
            "package.json",
            "pnpm-lock.yaml",
            "pnpm-workspace.yaml",
            ".node-version",
            "vite.config.ts",
          ],
          output: ["packages/*/dist/**", "apps/site/.output/**"],
          env: ["NODE_ENV"],
        },
      },
    },
  },
  test: {
    projects: [
      {
        test: {
          name: "packages",
          include: ["packages/*/test/**/*.test.ts"],
          // TEMPORARY: not ported yet.
          exclude: ["**/node_modules/**", "packages/loadsheet/**"],
        },
      },
      // The site's page, with Vue's plugin, and its code that runs without Nuxt.
      "apps/site",
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["**/dist/**", ...nuxtOutput, ...generated, ...notPorted] },
  lint: {
    ignorePatterns: ["**/dist/**", ...nuxtOutput, ...generated, ...notPorted],
    options: { typeAware: true, typeCheck: false },
    overrides: [
      {
        files: ["packages/is-mcp-ok/src/**"],
        rules: {
          "no-restricted-imports": ["error", mcpImports],
          "no-eval": "error",
          "no-new-func": "error",
        },
      },
      {
        // The CLI runs in Node and may import builtins and Ajv.
        files: ["packages/is-mcp-ok/src/cli/**"],
        rules: { "no-restricted-imports": "off" },
      },
    ],
  },
});
