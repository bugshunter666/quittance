import { defineConfig } from "vite";

// The built site is served from /docs by GitHub Pages, so it is written there.
export default defineConfig({
  base: "./",
  build: {
    outDir: "../docs",
    emptyOutDir: true,
    target: "es2022",
  },
});
