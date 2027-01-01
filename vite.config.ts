import { builtinModules } from "node:module";
import { defineConfig } from "vite-plus";
import type { PackUserConfig } from "vite-plus/pack";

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

// The build runs publint after the Vue entry and DevTools panel are ready.
const pack: PackUserConfig = {
  format: ["esm"],
  fixedExtension: true,
  dts: true,
  clean: true,
};

// The CLI runs in Node beside dist/index.mjs, so it imports shared library modules from there
// instead of bundling a second copy of the Ajv validators and client checks.
const CLI_SHARED_INDEX = new Set([
  "../index.ts",
  "../report.ts",
  "../budget.ts",
  "../fetch.ts",
  "../oauth.ts",
  "../answer.ts",
  "../browser-check.ts",
  "../session-link.ts",
  "../input.ts",
  "../endpoint.ts",
]);

function cliSharedIndex() {
  return {
    name: "is-mcp-ok-cli-shared-index",
    resolveId(source: string, importer?: string) {
      if (importer && /[\\/]src[\\/]cli[\\/]/.test(importer) && CLI_SHARED_INDEX.has(source)) {
        return { id: "./index.mjs", external: true };
      }
    },
  };
}

export default defineConfig({
  // `index.mjs` and the granular subpaths (`budget`, `fetch`, `answer`) each stay a self-contained
  // module for Workers (the workerd test loads `index.mjs` alone, so it inlines whohosts). The CLI,
  // Node only, imports the built `index.mjs` beside it and bundles readerly, shipping no types.
  // `dist` is cleaned once before all builds start.
  pack: [
    {
      ...pack,
      entry: ["src/index.ts", "src/fixtures.ts", "src/vite.ts"],
      deps: { onlyBundle: ["whohosts"] },
      copy: [{ from: "docs/public/logo.svg", to: "dist/panel" }],
    },
    {
      ...pack,
      entry: { budget: "src/budget.ts" },
    },
    {
      ...pack,
      entry: { fetch: "src/fetch-entry.ts" },
    },
    {
      ...pack,
      entry: { answer: "src/answer.ts" },
    },
    {
      ...pack,
      entry: { cli: "src/cli/main.ts" },
      platform: "node",
      dts: false,
      plugins: [cliSharedIndex()],
      deps: { onlyBundle: ["readerly"] },
    },
  ],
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
          "typescript/no-explicit-any": "error",
          "typescript/no-unnecessary-type-assertion": "error",
          "typescript/no-unnecessary-condition": "error",
        },
      },
      {
        files: ["docs/app/**", "docs/server/**"],
        rules: { "typescript/no-unnecessary-condition": "error" },
      },
      {
        // The CLI runs in Node and may import builtins and Ajv.
        files: ["src/cli/**"],
        rules: { "no-restricted-imports": "off" },
      },
    ],
  },
});
