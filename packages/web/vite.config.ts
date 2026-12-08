import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // relate-wasm ships a wasm-bindgen ESM module; keep it out of dep pre-bundling
  // so its `relate_bg.wasm?url` asset import resolves to the real file.
  optimizeDeps: { exclude: ["@relate/relate-wasm"] },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "three-vendor";
          return undefined;
        },
      },
    },
  },
  server: { port: 5173 },
});
