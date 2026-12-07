import { resolve } from "node:path";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => ({
  root: resolve(__dirname, mode === "test" ? "." : "src/ui"),
  plugins: [viteSingleFile()],
  build: {
    outDir: resolve(__dirname, "dist/ui"),
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      input: resolve(__dirname, "src/ui/index.html"),
    },
  },
}));
