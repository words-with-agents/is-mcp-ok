import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite-plus";

// The site project of the root config's tests (see ../../vite.config.ts): the page's Vue components and its browser
// and server code that runs without Nuxt.
export default defineConfig({
  plugins: [vue()],
  test: {
    name: "site",
    include: ["test/**/*.test.ts"],
    // TEMPORARY: the server's tests move with the server code (unit 5).
    exclude: ["**/node_modules/**", "test/mcp.test.ts", "test/mcp-fixtures.test.ts"],
  },
});
