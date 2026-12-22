import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const server = "http://localhost:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/v1": { target: server, ws: true },
      "/health": server,
    },
  },
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: "node" },
});
