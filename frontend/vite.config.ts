/// <reference types="vitest" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  // Fail the Vercel build loudly instead of shipping a site that calls /api on its own domain (404).
  if (command === "build" && env.VERCEL && !env.VITE_API_BASE_URL) {
    const hint = env.VITE_API_BASE ? " You set VITE_API_BASE; rename it to VITE_API_BASE_URL." : "";
    throw new Error("VITE_API_BASE_URL is not set for this Vercel environment. Set it to your Render backend URL (e.g. https://metricheck-ai-y4c6.onrender.com) for Production AND Preview, then redeploy." + hint);
  }
  const proxy = { "/api": "http://localhost:8000" };
  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
    test: { environment: "jsdom", globals: true },
  };
});
