// GitHub Pages 같은 정적 호스팅에 올리도록 out/ 으로 내보낸다.
// 저장소 하위 경로(https://<소유자>.github.io/<저장소>/)에 올릴 때는 BASE_PATH=/<저장소> 로 빌드한다.
const basePath = process.env.BASE_PATH || "";
// 빌드할 때의 앱 버전 (desktop/package.json). 페이지가 열리면 GitHub 최신 릴리스 버전으로 다시 맞춘다 (components/Version.tsx)
import fs from "node:fs";
const appVersion = JSON.parse(fs.readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8")).version;

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath, NEXT_PUBLIC_APP_VERSION: appVersion },
};

export default nextConfig;
