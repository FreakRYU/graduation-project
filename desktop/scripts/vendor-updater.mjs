// electron-updater 를 한 파일(electron/vendor/electron-updater.cjs)로 묶는다.
// 설치본은 node_modules 를 싣지 않으므로(package.json build.files) 메인 프로세스가 쓰는 이 라이브러리만 따로 묶어 넣는다.
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

await build({
  root: desktop,
  configFile: false,
  logLevel: "warn",
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: path.join(desktop, "node_modules/electron-updater/out/main.js"),
    outDir: path.join(desktop, "electron/vendor"),
    emptyOutDir: true,
    minify: false,
    target: "node22",
    rollupOptions: {
      external: (id) => id === "electron" || builtins.has(id),
      output: { format: "cjs", entryFileNames: "electron-updater.cjs", codeSplitting: false },
    },
  },
});
console.log("electron/vendor/electron-updater.cjs");
