import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Production builds may only load files from their own origin: the JS/CSS bundle,
// bundled fonts and data/ipos.json. Dev is left alone because Vite's HMR needs inline scripts.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

const csp = (): Plugin => ({
  name: "day1-csp",
  apply: "build",
  transformIndexHtml: (html) =>
    html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`),
});

export default defineConfig({
  base: "./",
  plugins: [react(), csp()],
  build: { outDir: "dist", sourcemap: false },
});
