/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the browser talks only to the Vite server, which forwards /api to the backend.
// That avoids CORS entirely and mirrors how a reverse proxy would work in production.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:4000" } },
  test: { environment: "jsdom", globals: true, setupFiles: "./src/test/setup.ts" },
});
