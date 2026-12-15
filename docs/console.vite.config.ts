import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite-plus";

export default defineConfig({
  publicDir: false,
  plugins: [vue()],
  build: {
    outDir: "../dist",
    emptyOutDir: false,
    lib: {
      entry: "console.entry.ts",
      formats: ["es"],
      cssFileName: "console",
      fileName: () => "console.mjs",
    },
    rolldownOptions: { external: ["vue", "is-mcp-ok"] },
  },
});
