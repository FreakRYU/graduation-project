import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], weight: ["600", "800"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "다시노트 · 강의 녹음을 시간대별 노트로 만드는 Windows 앱",
  description:
    "강의 녹음과 강의자료 PDF를 넣으면 시간대마다 정리한 노트와 그때 띄운 슬라이드가 붙어 나옵니다. 받아쓰기는 내 PC에서, 정리는 무료 AI를 묶어서 합니다.",
  openGraph: {
    title: "다시노트 · 강의 녹음을 시간대별 노트로",
    description: "녹음과 강의자료로 시간대별 노트를 만들고, 과목 전체에 질문하면 회차·시각·쪽을 붙여 답하는 Windows 앱",
    type: "website",
    locale: "ko_KR",
  },
  icons: { icon: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/icon.svg` },
};

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={outfit.variable}>
      <body>
        <a className="skip" href="#main">
          본문으로 건너뛰기
        </a>
        {children}
      </body>
    </html>
  );
}
