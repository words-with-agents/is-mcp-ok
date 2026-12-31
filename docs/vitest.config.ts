import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite-plus";

// The site project of the root config's tests (see ../vite.config.ts): the page's Vue components and its browser
// and server code that runs without Nuxt.
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: { "~": fileURLToPath(new URL("./app", import.meta.url)) },
  },
  test: {
    name: "site",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    // These tests mount whole pages. On a busy computer that takes twenty times longer, with nothing wrong.
    testTimeout: 30_000,
  },
});
