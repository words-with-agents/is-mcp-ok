import { builtinModules } from "node:module";
import { defineConfig } from "vite-plus";

// The library runs in a Cloudflare Worker and the browser, where code can't be compiled at runtime: no Node
// builtins, no Ajv, and no eval. Its Ajv validators are compiled ahead of time.
const mcpMessage =
  "@loadsheet/mcp runs in Workers and the browser: no Node builtins, Ajv or other loadsheet packages.";
const mcpImports = {
  paths: [...builtinModules, "loadsheet", "ajv"].map((name) => ({ name, message: mcpMessage })),
  patterns: [{ group: ["node:*", "@loadsheet/*", "loadsheet/*", "ajv/*"], message: mcpMessage }],
};

// Written by packages/mcp/scripts/generate.ts.
const generated = ["packages/mcp/src/generated/**"];

// TEMPORARY: code copied from loadsheet that is not ported yet (units 3 and 4). Each folder leaves this
// list when its unit lands.
const notPorted = ["packages/ui/**", "packages/loadsheet/**", "apps/**", "docs/**"];

export default defineConfig({
  run: {
    tasks: {
      "packages:build": {
        command: 'pnpm -r --filter "./packages/*" run build',
        cache: {
          input: [
            "packages/*/src/**",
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
          output: ["packages/*/dist/**"],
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
          exclude: ["**/node_modules/**", "packages/ui/**", "packages/loadsheet/**"],
        },
      },
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["**/dist/**", ...generated, ...notPorted] },
  lint: {
    ignorePatterns: ["**/dist/**", ...generated, ...notPorted],
    options: { typeAware: true, typeCheck: false },
    overrides: [
      {
        files: ["packages/mcp/src/**"],
        rules: {
          "no-restricted-imports": ["error", mcpImports],
          "no-eval": "error",
          "no-new-func": "error",
        },
      },
    ],
  },
});
