// 설치본에 들어가는 오픈소스의 이름·버전·라이선스를 모아 THIRD_PARTY_NOTICES.md 를 만든다.
// bundle/ (scripts/bundle.mjs 가 만든 것)과 화면 의존성을 읽는다. 쓰는 법: npm run notices
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(DESKTOP, "..");
const BUNDLE = path.join(DESKTOP, "bundle");
const TAR = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "bsdtar";
const OUT = path.join(ROOT, "THIRD_PARTY_NOTICES.md");

const read = (p) => {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
};
const clean = (s) => String(s || "").replace(/\s+/g, " ").replace(/\|/g, "/").trim();

/** 라이선스 전문 첫머리로 이름을 알아본다 */
function guessLicense(text) {
  if (/Apache License,?\s+Version 2\.0|Apache License\s+Version 2/i.test(text)) return "Apache-2.0";
  if (/GNU AFFERO/i.test(text)) return "AGPL-3.0";
  if (/GNU LESSER/i.test(text)) return "LGPL";
  if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return "MIT";
  if (/BSD/i.test(text) || /Redistribution and use in source and binary forms/i.test(text)) return "BSD";
  if (/Eclipse Public License/i.test(text)) return "EPL-2.0";
  return "";
}

// 매니페스트에 라이선스가 없는 서버 라이브러리 (각 프로젝트가 밝힌 라이선스)
const JAVA_FAMILIES = [
  [/^spring-|^micrometer-|^flyway-/, "Apache-2.0"],
  [/^hibernate-/, "Apache-2.0"],
  [/^aspectjweaver/, "EPL-2.0"],
  [/^commonmark/, "BSD-2-Clause"],
  [/^txw2|^jaxb-|^istack-/, "BSD-3-Clause (EDL-1.0)"],
];

// ---------- 파이썬 패키지: *.dist-info/METADATA ----------
function pythonLicense(meta) {
  const field = (k) => (meta.match(new RegExp(`^${k}: (.*)$`, "m")) || [])[1];
  const expr = field("License-Expression");
  if (expr) return expr;
  const lic = field("License");
  if (lic && lic.length < 80 && !/^UNKNOWN$|^Copyright/i.test(lic)) return lic;
  const cls = [...meta.matchAll(/^Classifier: License :: (?:OSI Approved :: )?(.*)$/gm)].map((m) => m[1]);
  if (cls.length) return cls.join(" / ");
  return lic ? lic.split(/\r?\n/)[0].slice(0, 80) : "";
}
function pythonPackages() {
  const site = path.join(BUNDLE, "worker", "python", "Lib", "site-packages");
  const out = [];
  for (const d of fs.existsSync(site) ? fs.readdirSync(site) : []) {
    if (!d.endsWith(".dist-info")) continue;
    const meta = read(path.join(site, d, "METADATA"));
    const name = (meta.match(/^Name: (.*)$/m) || [])[1];
    const version = (meta.match(/^Version: (.*)$/m) || [])[1];
    if (!name || name === "pip" || name === "setuptools") continue;
    let lic = pythonLicense(meta);
    // 빈 껍데기 패키지라 메타데이터에 없다. 코드는 PyMuPDF 에 들어 있다
    if (!lic && /^pymupdf[-_]?(layout|4llm)$/i.test(name)) lic = "AGPL-3.0 (PyMuPDF와 같음)";
    // 메타데이터에 없으면 함께 든 라이선스 파일 첫머리로 알아본다
    if (!lic) {
      const dir = path.join(site, d);
      const files = fs.readdirSync(dir).flatMap((x) => (fs.statSync(path.join(dir, x)).isDirectory() ? fs.readdirSync(path.join(dir, x)).map((y) => path.join(x, y)) : [x]));
      const text = files.filter((x) => /licen[cs]e|copying/i.test(x)).map((x) => read(path.join(dir, x)).slice(0, 400)).join(" ");
      lic = guessLicense(text);
    }
    out.push({ name, version, license: lic || "패키지 안의 라이선스 파일 참고" });
  }
  return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// ---------- Node 패키지: node_modules/**/package.json ----------
function nodeLicense(pkg) {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type || l).join(" OR ");
  return "";
}
function nodePackages(dir) {
  const out = new Map();
  const walk = (nm) => {
    if (!fs.existsSync(nm)) return;
    for (const d of fs.readdirSync(nm)) {
      if (d.startsWith(".")) continue;
      const p = path.join(nm, d);
      if (d.startsWith("@")) {
        for (const s of fs.readdirSync(p)) visit(path.join(p, s));
      } else visit(p);
    }
  };
  const visit = (p) => {
    const raw = read(path.join(p, "package.json"));
    if (!raw) return;
    let pkg;
    try {
      pkg = JSON.parse(raw);
    } catch {
      return;
    }
    if (pkg.name && pkg.version) out.set(`${pkg.name}@${pkg.version}`, { name: pkg.name, version: pkg.version, license: nodeLicense(pkg) || "패키지 안의 라이선스 파일 참고" });
    walk(path.join(p, "node_modules"));
  };
  walk(path.join(dir, "node_modules"));
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
// 화면(React 앱)에 묶여 들어가는 의존성
function appPackages() {
  const deps = Object.keys(JSON.parse(read(path.join(DESKTOP, "package.json"))).dependencies || {});
  return deps
    .map((n) => {
      const pkg = JSON.parse(read(path.join(DESKTOP, "node_modules", n, "package.json")) || "{}");
      return { name: n, version: pkg.version || "", license: nodeLicense(pkg) || "패키지 안의 라이선스 파일 참고" };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- 서버(Java) 라이브러리: server.jar 안의 BOOT-INF/lib/*.jar ----------
function javaPackages() {
  const jar = path.join(BUNDLE, "server", "server.jar");
  if (!fs.existsSync(jar)) return [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dasi-notices-"));
  try {
    // Windows 의 tar(bsdtar)는 zip 도 푼다
    execFileSync(TAR, ["-xf", jar, "-C", tmp, "BOOT-INF/lib"], { stdio: "ignore" });
    const lib = path.join(tmp, "BOOT-INF", "lib");
    return fs
      .readdirSync(lib)
      .filter((f) => f.endsWith(".jar"))
      .map((f) => {
        let license = "";
        try {
          const mf = execFileSync(TAR, ["-xOf", path.join(lib, f), "META-INF/MANIFEST.MF"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/\r?\n /g, "");
          license = (mf.match(/^Bundle-License: (.*)$/m) || [])[1] || "";
        } catch {}
        const m = f.replace(/\.jar$/, "").match(/^(.*?)-(\d[\w.\-]*)$/);
        if (!license) license = (JAVA_FAMILIES.find(([re]) => re.test(f)) || [])[1] || "";
        return { name: m ? m[1] : f, version: m ? m[2] : "", license: clean(license).replace(/;.*$/, "") || "JAR 안의 META-INF 라이선스 참고" };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const javaRuntime = () => {
  const rel = read(path.join(BUNDLE, "jre", "release"));
  return (rel.match(/^JAVA_VERSION="(.*)"$/m) || [])[1] || "";
};
const pythonVersion = () => {
  const dir = path.join(BUNDLE, "worker", "python");
  const dll = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => /^python3\d+\.dll$/.test(f)) : null;
  return dll ? `3.${dll.match(/python3(\d+)/)[1]}` : "3.11";
};
const electronVersion = () => JSON.parse(read(path.join(DESKTOP, "node_modules", "electron", "package.json")) || "{}").version || "";
const nodeVersion = () => {
  try {
    return execFileSync(path.join(BUNDLE, "node", "node.exe"), ["--version"], { encoding: "utf8" }).trim().replace(/^v/, "");
  } catch {
    return "";
  }
};

// 라이선스 주소를 이름으로 바꾼다
const URL_NAMES = [
  [/apache\.org\/licenses\/LICENSE-2\.0/i, "Apache-2.0"],
  [/epl-v20|epl-2\.0/i, "EPL-2.0"],
  [/apache-2\.0\.txt/i, "Apache-2.0"],
  [/opensource\.org\/license\/mit/i, "MIT"],
  [/antlr\.org\/license/i, "BSD-3-Clause"],
  [/edl-v10/i, "EDL-1.0 (BSD-3-Clause)"],
  [/lgpl-2\.1/i, "LGPL-2.1"],
  [/classpath\/license|gpl-2\.0.*classpath/i, "GPL-2.0 WITH Classpath-exception"],
  [/publicdomain\/zero/i, "CC0-1.0"],
  [/opensource\.org\/licenses\/BSD-2-Clause/i, "BSD-2-Clause"],
  [/opensource\.org\/licenses\/MIT|mit-license/i, "MIT"],
];
const nameUrls = (lic) =>
  [...new Set(String(lic).split(/,\s*/).map((p) => (/^https?:/.test(p) ? (URL_NAMES.find(([re]) => re.test(p)) || [, p])[1] : p)))].join(" OR ");

const table = (rows) =>
  ["| 이름 | 버전 | 라이선스 |", "|---|---|---|", ...rows.map((r) => `| ${clean(r.name)} | ${clean(r.version)} | ${clean(nameUrls(r.license))} |`)].join("\n");

const py = pythonPackages();
const java = javaPackages();
const sections = [
  `# 오픈소스 고지 (Third-party notices)

다시노트는 [GNU Affero General Public License v3.0](LICENSE)으로 배포해요. 전체 소스는 https://github.com/FreakRYU/graduation-project 에 있어요.

설치 파일에는 아래 오픈소스가 함께 들어가요. 각 라이선스의 전문은 설치 폴더 안 각 패키지의 라이선스 파일(파이썬은 \`resources/worker/python/Lib/site-packages/*.dist-info\`, Node는 \`node_modules/*/LICENSE\`, Java 런타임은 \`resources/jre/legal\`)에 그대로 들어 있어요. Electron과 Chromium의 고지는 설치 폴더의 \`LICENSE.electron.txt\`, \`LICENSES.chromium.html\`에 있어요.

이 파일은 \`desktop/scripts/notices.mjs\`가 설치본 구성에서 자동으로 만들어요.`,
  `## 실행 환경

${table([
  { name: "Electron (Chromium 포함)", version: electronVersion(), license: "MIT (Chromium: BSD-3-Clause 외, LICENSES.chromium.html)" },
  { name: "Node.js", version: nodeVersion(), license: "MIT 외 (Node.js LICENSE)" },
  { name: "Java 런타임 (OpenJDK)", version: javaRuntime(), license: "GPL-2.0-only WITH Classpath-exception-2.0" },
  { name: "CPython", version: pythonVersion(), license: "PSF-2.0" },
  { name: "PostgreSQL (pgserver에 포함)", version: "", license: "PostgreSQL License" },
  { name: "pgvector", version: "", license: "PostgreSQL License" },
])}`,
  `## AI 모델 (첫 설정 때 받아요)

${table([
  { name: "Whisper large-v3-turbo (OpenAI)", version: "", license: "MIT" },
  { name: "BAAI/bge-m3", version: "", license: "MIT" },
  { name: "BAAI/bge-reranker-v2-m3", version: "", license: "Apache-2.0" },
])}`,
  `## 글꼴 · 아이콘

${table([
  { name: "Pretendard", version: "", license: "OFL-1.1" },
  { name: "Outfit (@fontsource/outfit)", version: "", license: "OFL-1.1" },
  { name: "Microsoft Fluent Emoji", version: "", license: "MIT" },
  { name: "LobeHub Icons", version: "", license: "MIT" },
])}

각 AI 회사의 로고는 해당 회사의 상표예요.`,
  `## 앱 화면 (React)\n\n${table(appPackages())}`,
  `## 무료 모델 게이트웨이 (freellmapi)\n\nfreellmapi (MIT, Copyright (c) 2026 Tashfeen Ahmed)와 그 의존성이에요.\n\n${table(nodePackages(path.join(BUNDLE, "freellmapi")))}`,
  `## 그림 그리기 (worker/render)\n\n${table(nodePackages(path.join(BUNDLE, "worker", "render")))}`,
  `## AI 워커 (Python 패키지 ${py.length}개)\n\nPDF 처리에 쓰는 PyMuPDF·pymupdf4llm은 AGPL-3.0이라, 다시노트 전체도 AGPL-3.0으로 배포해요.\n\n${table(py)}`,
  `## 서버 (Java 라이브러리 ${java.length}개)\n\n${table(java)}`,
];
fs.writeFileSync(OUT, sections.join("\n\n") + "\n");
console.log(`THIRD_PARTY_NOTICES.md: 파이썬 ${py.length}, 자바 ${java.length}`);
