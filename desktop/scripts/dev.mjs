// 개발 실행: Vite 로 화면을 띄우고, 그 주소를 Electron 에 넘겨 창을 연다
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "vite";

const require = createRequire(import.meta.url);
const server = await createServer({ configFile: "vite.config.ts" });
await server.listen();
const url = server.resolvedUrls.local[0];

const electron = require("electron"); // 설치된 electron 실행 파일 경로
const child = spawn(electron, ["."], { stdio: "inherit", env: { ...process.env, DASI_DEV_URL: url } });
child.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
