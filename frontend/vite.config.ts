import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // host pinned to IPv4: on machines where "localhost" resolves to ::1 only, http://127.0.0.1:5173 (README, e2e) failed
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { chunkSizeWarningLimit: 1600 },
});
