import { defineConfig } from "vite";
import solidPlugin from "@solidjs/vite-plugin";

export default defineConfig({
  base: "./",
  plugins: [solidPlugin()],
  server: {
    port: 3000,
  },
  build: {
    target: "es2022",
  },
});
