"use client";
// 기능별로 탭을 바꿔 가며 실제 앱 화면을 본다. 고른 탭의 영상만 재생하고 나머지는 멈춘다.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Shot, { type ShotMedia } from "./Shot";

type Tab = { id: string; label: string; title: string; body: string; points: string[]; color: string; m: ShotMedia };

const tabs: Tab[] = [
  {
    id: "chat",
    label: "노트 챗봇",
    title: "보던 노트에 바로 묻고, 답의 근거 시각으로 이동",
    body: "노트 오른쪽 아래 단추를 누르면 질문 막대가 펼쳐져요. 답은 지금 노트 안에서만 찾아서, 근거마다 몇 분에 나온 얘기인지 붙여 줘요.",
    points: ["▶ 시각을 누르면 노트의 그 자리로 가서 녹음을 들려줘요", "교수님이 직접 강조한 말은 🎙 로 따로 짚어요", "답한 AI 모델과 찾아본 부분을 함께 보여 줘요"],
    color: "var(--violet)",
    m: { kind: "video", src: "chat.mp4", poster: "chat-poster.webp", w: 1600, h: 860 },
  },
  {
    id: "ask",
    label: "과목 전체 질문",
    title: "쌓인 노트 전체에서 찾고, 회차·시각·쪽까지 붙는 답",
    body: "한 과목의 노트와 강의자료를 통틀어 물어볼 수 있어요. 답 안의 번호를 누르면 그 회차 노트의 그 시각으로 바로 열려요.",
    points: ["답 아래에 몇 회차 몇 분, 몇 쪽인지 근거가 붙어요", "수업에서 다루지 않은 질문이면 모른다고 답해요"],
    color: "var(--rasp)",
    m: { kind: "video", src: "ask.mp4", poster: "ask-poster.webp", w: 1600, h: 860 },
  },
  {
    id: "note",
    label: "시간대별 노트",
    title: "주제가 바뀌는 지점마다 나눈 정리와 그림",
    body: "녹음을 받아쓴 글을 수업 흐름대로 나눠 정리해요. 왼쪽 목차의 시각을 누르면 그 부분으로 넘어가고, 구조를 설명한 부분에는 그림이 붙어요.",
    points: ["대제목마다 시작~끝 시각이 붙어요", "강의 PDF를 넣으면 그때 띄운 슬라이드가 같이 붙어요"],
    color: "var(--cobalt)",
    m: { kind: "image", src: "io.webp", w: 1600, h: 860 },
  },
  {
    id: "edit",
    label: "노트 편집",
    title: "정리된 노트를 내 말로 고치고 자료를 끼워 넣기",
    body: "글을 눌러 바로 고치고, 슬라이드나 그림을 끌어서 원하는 자리로 옮겨요. 필기한 PDF를 올리면 쪽마다 펼쳐져서 노트 사이에 끌어다 놓을 수 있어요.",
    points: ["굵게·소제목·목록을 단추 하나로", "처음 노트로 언제든 되돌릴 수 있어요"],
    color: "var(--tang)",
    m: { kind: "image", src: "edit.webp", w: 1600, h: 860 },
  },
  {
    id: "setup",
    label: "첫 실행 설정",
    title: "AI 연결과 받아쓰기 방식만 고르면 시작",
    body: "처음 켜면 PC 사양을 보고 받아쓰기 방식을 골라 두어요. 정리용 AI는 앱에 든 freellmapi가 무료 AI 여러 곳을 묶어 써서 키 없이도 시작할 수 있어요.",
    points: ["무료 키를 더 넣으면 그만큼 덜 막혀요", "설정은 나중에 언제든 바꿀 수 있어요"],
    color: "var(--lime)",
    m: { kind: "image", src: "setup-ai.webp", w: 1180, h: 780 },
  },
];

export default function Features() {
  const [cur, setCur] = useState(0);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const vids = useRef<(HTMLVideoElement | null)[]>([]);
  useEffect(() => {
    // 좁은 화면에서 가로로 넘기는 탭 줄: 고른 탭이 보이게 (페이지 세로 위치는 그대로)
    const b = btns.current[cur];
    const bar = b?.parentElement;
    if (b && bar && bar.scrollWidth > bar.clientWidth) {
      const r = b.getBoundingClientRect(), br = bar.getBoundingClientRect();
      bar.scrollTo({ left: bar.scrollLeft + r.left - br.left - (br.width - r.width) / 2, behavior: "smooth" });
    }
    vids.current.forEach((v, i) => {
      if (!v) return;
      if (i === cur) {
        v.currentTime = 0;
        void v.play().catch(() => {});
      } else v.pause();
    });
  }, [cur]);
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : d ? (cur + d + tabs.length) % tabs.length : -1;
    if (to < 0) return;
    e.preventDefault();
    setCur(to);
    btns.current[to]?.focus();
  };
  return (
    <div className="feat">
      <div className="feat__tabs" role="tablist" aria-label="기능" onKeyDown={onKey}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(b) => {
              btns.current[i] = b;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={i === cur}
            aria-controls={`panel-${t.id}`}
            tabIndex={i === cur ? 0 : -1}
            className="feat__tab"
            style={{ "--c": t.color } as React.CSSProperties}
            onClick={() => setCur(i)}
          >
            <span className="feat__no">{String(i + 1).padStart(2, "0")}</span>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`panel-${t.id}`}
          aria-labelledby={`tab-${t.id}`}
          hidden={i !== cur}
          className="feat__panel"
        >
          <div className="feat__text">
            <h3>{t.title}</h3>
            <p>{t.body}</p>
            <ul>
              {t.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
          <Shot
            title={`다시노트 · ${t.label}`}
            m={t.m}
            color={t.color}
            autoPlay={i === 0}
            videoRef={(v) => {
              vids.current[i] = v;
            }}
          />
        </div>
      ))}
    </div>
  );
}
