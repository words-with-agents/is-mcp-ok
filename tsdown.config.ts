import { defineConfig, type UserConfig } from "tsdown";

const build = (config: UserConfig) =>
  defineConfig({
    format: ["esm"],
    fixedExtension: true,
    dts: true,
    clean: true,
    publint: true,
    ...config,
  });

// Two builds: `index.mjs` stays one self-contained module for Workers (the workerd test loads it
// alone), and the CLI, Node only, bundles its own copy of the library and ships no types.
// tsdown cleans `dist` once before both start.
export default [
  build({ entry: ["src/index.ts", "src/fixtures.ts"] }),
  build({ entry: { cli: "src/cli/main.ts" }, platform: "node", dts: false }),
];
