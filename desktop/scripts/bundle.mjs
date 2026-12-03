// 설치본에 함께 넣을 실행 환경을 desktop/bundle/ 에 만든다 (Windows x64).
//   node scripts/bundle.mjs            전부
//   node scripts/bundle.mjs worker     일부만 (python, worker, server, node, freellmapi, pack)
// python 은 오래 걸려서 requirements-desktop.txt 가 그대로면 다시 만들지 않는다.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(desktop, "..");
const backend = path.join(repo, "lecture-note-backend");
const out = path.join(desktop, "bundle");
const cache = path.join(desktop, "bundle-cache");

const PYTHON = {
  url: "https://github.com/astral-sh/python-build-standalone/releases/download/20261201/cpython-3.11.18%2B20261201-x86_64-pc-windows-msvc-install_only_stripped.tar.gz",
  sha256: "2d16757ea05436136798e235dd87ba3f92fc8691d77c9898e6746f26379430c3",
};

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });
const clean = (d) => {
  fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  fs.mkdirSync(d, { recursive: true });
};
const copy = (src, dst, skip = /^$/) =>
  fs.cpSync(src, dst, { recursive: true, dereference: true, filter: (s) => !skip.test(path.basename(s)) });

const javaHome = () => {
  if (!process.env.JAVA_HOME) throw new Error("JAVA_HOME 에 JDK 25 경로가 필요해요.");
  return process.env.JAVA_HOME;
};

/** 깨끗한 PC 에는 Visual C++ 런타임이 없을 수 있다. JDK 에 든 재배포용 DLL 을 실행 파일 옆에 둔다 */
function vcRuntime(dir) {
  const bin = path.join(javaHome(), "bin");
  for (const f of fs.readdirSync(bin))
    if (/^(msvcp140|vcruntime140).*\.dll$/i.test(f) && !fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(bin, f), path.join(dir, f));
}

async function download({ url, sha256 }) {
  fs.mkdirSync(cache, { recursive: true });
  const file = path.join(cache, decodeURIComponent(url.split("/").pop()));
  if (!fs.existsSync(file)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} → ${r.status}`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  const got = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (got !== sha256) {
    fs.rmSync(file);
    throw new Error(`해시가 달라요: ${path.basename(file)}`);
  }
  return file;
}

const esbuild = async () => {
  const req = createRequire(path.join(repo, "tools", "freellmapi", "package.json"));
  return (await import(pathToFileURL(req.resolve("esbuild")).href)).build;
};
const requireBanner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };

/** 패키지와 그 의존성을 통째로 복사한다 */
function copyPackages(nm, dst, names, skip, extra = {}) {
  const seen = new Set();
  const add = (name) => {
    const from = path.join(nm, name);
    if (seen.has(name) || !fs.existsSync(from)) return;
    seen.add(name);
    copy(from, path.join(dst, name), skip);
    Object.keys(JSON.parse(fs.readFileSync(path.join(from, "package.json"), "utf8")).dependencies ?? {}).forEach(add);
    (extra[name] ?? []).forEach(add);
  };
  names.forEach(add);
}

/** 그림 렌더러를 한 파일씩으로 묶는다(jsdom 은 실행 중에 자기 파일을 읽어서 따로). 글꼴은 쓰는 것만 넣는다 */
async function renderers(src, dir) {
  const build = await esbuild();
  const common = { bundle: true, platform: "node", format: "esm", target: "node22", banner: requireBanner, logLevel: "error" };
  await build({ ...common, entryPoints: [path.join(src, "infographic.mjs")], outfile: path.join(dir, "infographic.mjs") });
  const mathjax = JSON.parse(fs.readFileSync(path.join(src, "node_modules", "mathjax-full", "package.json"), "utf8")).version;
  // Penrose 는 window 를 만든 뒤에 불러와야 해서(동적 import) 본체를 따로 묶는다. 함께 묶으면 최상위 await 가 서로 기다린다
  await build({ ...common, stdin: { contents: 'export * from "@penrose/core";', resolveDir: src }, external: ["jsdom"], define: { PACKAGE_VERSION: JSON.stringify(mathjax) }, outfile: path.join(dir, "penrose-core.mjs") });
  const code = fs.readFileSync(path.join(src, "penrose.mjs"), "utf8");
  if (!code.includes("import('@penrose/core')")) throw new Error("penrose.mjs 의 import 가 바뀌었어요.");
  fs.writeFileSync(path.join(dir, "penrose.mjs"), code.replace("import('@penrose/core')", "import('./penrose-core.mjs')"));
  fs.copyFileSync(path.join(src, "package.json"), path.join(dir, "package.json"));
  const from = path.join(src, "node_modules");
  const to = path.join(dir, "node_modules");
  copyPackages(from, to, ["jsdom"], /\.(map|d\.ts|md)$/);
  for (const [rel, keep] of [
    ["pretendard", /^LICENSE/i],
    ["pretendard/dist/public/static", /\.otf$/],
    ["@fontsource/jetbrains-mono", /^LICENSE/i],
    ["@fontsource/jetbrains-mono/files", /^jetbrains-mono-latin-\d+-normal\.woff2$/],
  ]) {
    fs.mkdirSync(path.join(to, rel), { recursive: true });
    for (const f of fs.readdirSync(path.join(from, rel))) if (keep.test(f)) fs.copyFileSync(path.join(from, rel, f), path.join(to, rel, f));
  }
}

const steps = {
  async python() {
    const dir = path.join(out, "worker", "python");
    const req = path.join(backend, "worker", "requirements-desktop.txt");
    const stamp = crypto.createHash("sha256").update(PYTHON.sha256).update(fs.readFileSync(req)).digest("hex");
    const mark = path.join(dir, ".stamp");
    if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === stamp) return console.log("  그대로 씀");
    const tgz = await download(PYTHON);
    clean(dir);
    run("C:\\Windows\\System32\\tar.exe", ["-xzf", tgz, "-C", path.dirname(dir)]);
    const py = path.join(dir, "python.exe");
    run(py, ["-m", "pip", "install", "--no-deps", "--prefer-binary", "--no-warn-script-location", "--disable-pip-version-check", "-q", "-r", req]);
    run(py, ["-m", "pip", "check"]);
    vcRuntime(dir);
    const sp = path.join(dir, "Lib", "site-packages");
    vcRuntime(path.join(sp, "pgserver", "pginstall", "bin"));
    // 실행에 필요 없는 것: 헤더·링크용 라이브러리, 스크립트, 테스트
    for (const p of ["torch/include", "torch/share", "torch/test"]) fs.rmSync(path.join(sp, p), { recursive: true, force: true });
    for (const f of fs.readdirSync(path.join(sp, "torch", "lib"))) if (f.endsWith(".lib")) fs.rmSync(path.join(sp, "torch", "lib", f));
    for (const p of ["Scripts", "include", "libs", "tcl"]) fs.rmSync(path.join(dir, p), { recursive: true, force: true });
    fs.writeFileSync(mark, stamp);
  },

  async worker() {
    const src = path.join(backend, "worker");
    const dir = path.join(out, "worker");
    for (const d of ["app", "render", "scripts"]) clean(path.join(dir, d));
    copy(path.join(src, "app"), path.join(dir, "app"), /^__pycache__$/);
    fs.copyFileSync(path.join(src, "scripts", "desktop_postgres.py"), path.join(dir, "scripts", "desktop_postgres.py"));
    fs.copyFileSync(path.join(src, "llm.yaml"), path.join(dir, "llm.yaml")); // .env 는 넣지 않는다
    await renderers(path.join(src, "render"), path.join(dir, "render"));
  },

  server() {
    run("cmd.exe", ["/c", path.join(backend, "server", "gradlew.bat"), "bootJar", "-q", "--no-daemon"], { cwd: path.join(backend, "server") });
    const libs = path.join(backend, "server", "build", "libs");
    const jar = fs.readdirSync(libs).find((f) => f.endsWith(".jar") && !f.endsWith("-plain.jar"));
    clean(path.join(out, "server"));
    fs.copyFileSync(path.join(libs, jar), path.join(out, "server", "server.jar"));
    fs.rmSync(path.join(out, "jre"), { recursive: true, force: true });
    const mods =
      "java.base,java.compiler,java.desktop,java.instrument,java.management,java.naming,java.net.http,java.prefs,java.rmi,java.scripting," +
      "java.security.jgss,java.security.sasl,java.sql,java.sql.rowset,java.transaction.xa,java.xml,java.xml.crypto," +
      "jdk.unsupported,jdk.management,jdk.crypto.cryptoki,jdk.crypto.mscapi,jdk.zipfs,jdk.charsets,jdk.net,jdk.naming.dns";
    run(path.join(javaHome(), "bin", "jlink.exe"), ["--add-modules", mods, "--strip-debug", "--no-header-files", "--no-man-pages", "--compress", "zip-6", "--output", path.join(out, "jre")]);
  },

  node() {
    clean(path.join(out, "node"));
    fs.copyFileSync(process.execPath, path.join(out, "node", "node.exe"));
    const lic = path.join(path.dirname(process.execPath), "LICENSE");
    if (fs.existsSync(lic)) fs.copyFileSync(lic, path.join(out, "node", "LICENSE"));
  },

  // freellmapi 서버를 한 파일로 묶는다. 네이티브 모듈 둘만 따로 (위 node.exe 와 같은 ABI)
  async freellmapi() {
    const src = path.join(repo, "tools", "freellmapi");
    const dir = path.join(out, "freellmapi");
    clean(path.join(dir, "server", "dist"));
    const build = await esbuild();
    await build({
      entryPoints: [path.join(src, "server", "src", "index.ts")],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      outfile: path.join(dir, "server", "dist", "index.js"),
      external: ["better-sqlite3", "sharp"],
      banner: requireBanner,
      logLevel: "warning",
    });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "freellmapi", private: true, type: "module" }));
    fs.copyFileSync(path.join(src, "LICENSE"), path.join(dir, "LICENSE"));
    copyPackages(path.join(src, "node_modules"), path.join(dir, "node_modules"), ["better-sqlite3", "sharp"], /^(deps|src|obj|\.deps|test|docs|prebuild)$|\.(pdb|map|iobj|ipdb|lib|exp)$/, {
      sharp: ["@img/sharp-win32-x64"],
    });
  },
};

/**
 * 파이썬 쪽(파일 수만 개)은 압축 하나로 넣고, 설치할 때 설치 폴더에 바로 푼다(installer/installer.nsh).
 * electron-builder 는 임시 폴더에 푼 뒤 한 번 더 복사해서, 그대로 맡기면 설치가 10분을 넘는다.
 */
steps.pack = async () => {
  const { getPath7za } = createRequire(import.meta.url)("app-builder-lib/out/toolsets/7zip");
  const file = path.join(cache, "worker.7z");
  fs.rmSync(file, { force: true });
  const sp = path.join("worker", "python", "Lib", "site-packages");
  // .pyc 는 실행할 때 다시 생긴다. AWS 서비스 목록(botocore)과 pip 는 쓰지 않는다
  const skip = ["-xr!__pycache__", "-xr!tests", "-x!" + path.join(sp, "pip"), "-x!" + path.join(sp, "botocore", "data")];
  run(await getPath7za(), ["a", "-bd", "-bso0", "-mx=7", "-ms=on", file, "worker", ...skip], { cwd: out });
  console.log("  " + Math.round(fs.statSync(file).size / 1e6) + "MB");
};

const want = process.argv.slice(2);
for (const [name, fn] of Object.entries(steps)) {
  if (want.length && !want.includes(name)) continue;
  console.log(`== ${name}`);
  await fn();
}
console.log("끝:", out);
