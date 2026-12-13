import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const proxy = {
  "/health": "http://127.0.0.1:8000",
  "/api/v1": "http://127.0.0.1:8000",
  "/ws/activities": { target: "ws://127.0.0.1:8000", ws: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy, host: "localhost", port: 5173, strictPort: true },
  preview: { proxy },
});
