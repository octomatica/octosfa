import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Port of ADMIN_ORIGIN in .env.example: the API allows CORS only from this origin.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
