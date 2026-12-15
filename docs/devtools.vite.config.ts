import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite-plus";

// The iframe owns its Vue runtime. Its assets must work under the host's Vite base.
export default defineConfig({
  root: "app/devtools",
  base: "./",
  publicDir: false,
  plugins: [vue()],
  build: { outDir: "../../../dist/panel", emptyOutDir: false },
});
