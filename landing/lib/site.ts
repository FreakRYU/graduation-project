// 페이지 전체에서 쓰는 값. 이름·버전·다운로드 주소는 여기만 고친다.
export const site = {
  name: "다시노트",
  wordmark: "dasi",
  // 빌드 때 desktop/package.json 에서 읽고, 페이지에서는 최신 릴리스 버전으로 바꿔 보여 준다 (components/Version.tsx)
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? "",
  // 최신 릴리스 정보 (GitHub API)
  latestApi: "https://api.github.com/repos/FreakRYU/dasi/releases/latest",
  // 공개 저장소(이 페이지와 설치 파일 릴리스가 올라가는 곳)
  repo: "https://github.com/FreakRYU/dasi",
  // 항상 최신판: desktop/scripts/release.mjs 가 릴리스마다 같은 이름(dasi-setup.exe)으로도 올린다. 비우면 "곧 공개"
  download: "https://github.com/FreakRYU/dasi/releases/latest/download/dasi-setup.exe",
  // 앱 소스 코드 (공개 저장소)
  code: "https://github.com/FreakRYU/graduation-project",
  year: 2026,
};
