import "../scripts/stage-model.mjs";
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 1430,
    strictPort: false,
    hmr: false,
    forwardConsole: false,
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**",
        "**/evals/{datasets,annotations,private,reports}/**", "**/*.{mp4,webm,avi,mov,mkv}"],
    },
  },
  optimizeDeps: { entries: ["evals/index.html"], include: ["@mediapipe/tasks-vision", "react", "react-dom/client"] },
});
