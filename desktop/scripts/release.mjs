// 새 버전을 GitHub Releases(FreakRYU/dasi)에 올린다. 앱의 자동 업데이트와 소개 페이지 다운로드 단추가 여기를 본다.
//   1) package.json 버전을 올린다          npm version patch --no-git-tag-version   (또는 minor)
//   2) 설치 파일을 만든다                  npm run dist        (워커·서버가 안 바뀌었으면 npm run dist:fast)
//   3) 올린다                              npm run release      (gh 로그인 필요)
// 올리는 것: dasi-setup-<버전>.exe, .blockmap(차등 업데이트), latest.yml(앱이 새 버전을 알아보는 파일),
//          dasi-setup.exe(같은 파일, 소개 페이지의 "항상 최신판" 주소용)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "FreakRYU/dasi";
const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(fs.readFileSync(path.join(desktop, "package.json"), "utf8"));
const rel = path.join(desktop, "release");
const exe = path.join(rel, `dasi-setup-${version}.exe`);
const files = [exe, `${exe}.blockmap`, path.join(rel, "latest.yml")];
for (const f of files) if (!fs.existsSync(f)) throw new Error(`없음: ${path.relative(desktop, f)} — npm run dist 를 먼저 하세요`);
const yml = fs.readFileSync(path.join(rel, "latest.yml"), "utf8");
if (!yml.includes(`version: ${version}`)) throw new Error(`latest.yml 버전이 ${version} 이 아니에요. 다시 빌드하세요.`);

const stable = path.join(rel, "dasi-setup.exe");
fs.copyFileSync(exe, stable);

const gh = (args, opts = {}) => execFileSync("gh", args, { stdio: "inherit", ...opts });
const tag = `v${version}`;
const exists = (() => {
  try {
    execFileSync("gh", ["release", "view", tag, "-R", REPO], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
// 릴리스 설명: 지난 릴리스 뒤 커밋 제목들 (process.argv[2] 로 직접 줄 수도 있다)
let notes = process.argv[2] || "";
if (!notes) {
  try {
    notes = execFileSync("git", ["log", "--pretty=- %s", "-15", "--", "."], { cwd: desktop, encoding: "utf8" });
  } catch {}
}
if (exists) gh(["release", "upload", tag, ...files, stable, "--clobber", "-R", REPO]);
else gh(["release", "create", tag, ...files, stable, "-R", REPO, "--title", `다시노트 ${version}`, "--notes", notes || `다시노트 ${version}`, "--latest"]);
console.log(`https://github.com/${REPO}/releases/tag/${tag}`);
