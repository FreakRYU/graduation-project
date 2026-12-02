import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// 화면(renderer)만 Vite 로 만든다. electron/ 의 main·preload 는 빌드 없이 그대로 쓴다
// 개발 서버에서는 React 새로고침용 인라인 스크립트가 돌아야 해서 CSP 를 그때만 풀어 준다
const devCsp: Plugin = {
  name: "dev-csp",
  apply: "serve",
  transformIndexHtml: (html) => html.replace("default-src 'self';", "default-src 'self'; script-src 'self' 'unsafe-inline';"),
};

export default defineConfig({
  plugins: [react(), devCsp],
  base: "./",
  server: { port: 5233, strictPort: true, host: "127.0.0.1" },
  build: { outDir: "dist", emptyOutDir: true },
});
