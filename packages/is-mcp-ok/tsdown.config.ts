import { definePackage } from "../../tsdown.shared.ts";

// Two builds: `index.mjs` stays one self-contained module for Workers (the workerd test loads it
// alone), and the CLI, Node only, bundles its own copy of the library and ships no types.
// tsdown cleans `dist` once before both start.
export default [
  definePackage({ entry: ["src/index.ts", "src/fixtures.ts"] }),
  definePackage({ entry: { cli: "src/cli/main.ts" }, platform: "node", dts: false }),
];
