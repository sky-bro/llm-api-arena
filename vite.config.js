import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/llm-api-arena/",
  plugins: [react()],
});
