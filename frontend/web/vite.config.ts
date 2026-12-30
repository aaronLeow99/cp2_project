import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const proxy = {
  "/health": "http://127.0.0.1:8000",
  "/api/v1": "http://127.0.0.1:8000",
  "/media/": "http://127.0.0.1:8000",
  "/share/": process.env.GATHERX_E2E_SHARE_ORIGIN ?? "http://127.0.0.1:8000",
  "/ws/": { target: "ws://127.0.0.1:8000", ws: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { manifest: true },
  server: {
    proxy,
    host: "localhost",
    port: 5173,
    strictPort: true,
    // Browser tests need a stable page even when a local development file changes.
    ...(process.env.GATHERX_E2E === "1" ? { watch: null, hmr: false } : {}),
  },
  preview: { proxy },
});
