import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Only these public sample covers may stand in for a poster. Personal ticket photos stay private.
const sampleCovers = Array.from({ length: 6 }, (_, index) => {
  const bytes = readFileSync(new URL(`./public/guide/${index + 1}.png`, import.meta.url));
  return createHash("sha256").update(bytes).digest("hex");
});

export default defineConfig({
  define: { __KEEPSITE_SAMPLE_COVERS__: JSON.stringify(sampleCovers) },
  build: {
    outDir: "dist/client",
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", ws: true },
    },
  },
  plugins: [react()],
});
