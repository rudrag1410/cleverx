import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The API runs on :4000 (`npm run dev` in the repo root).
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: { "/api": "http://localhost:4000" }
    }
});
