// GitHub Pages 같은 정적 호스팅에 올리도록 out/ 으로 내보낸다.
// 저장소 하위 경로(https://<소유자>.github.io/<저장소>/)에 올릴 때는 BASE_PATH=/<저장소> 로 빌드한다.
const basePath = process.env.BASE_PATH || "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default nextConfig;
