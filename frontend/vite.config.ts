import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  // nginx on the VM serves .mjs as application/octet-stream, which browsers refuse to run: emit the pdf.js worker as .js
  build: {
    rollupOptions: {
      output: {
        assetFileNames: (a) =>
          a.names?.some((n) => n.endsWith(".mjs"))
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  server: { port: 5174 },
});
