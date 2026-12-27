import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // Notices for the libraries inside the HTML; the server package ships them.
  build: { outDir: "dist/app", license: { fileName: "licenses.md" } },
  // One React for the studio and ui-core.
  resolve: { dedupe: ["react", "react-dom"] },
});
