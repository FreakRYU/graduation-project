import type { Hardware } from "./bridge";

export type AiProvider = "gemini" | "groq" | "openrouter";
export type PaidProvider = "openai" | "anthropic" | "gemini";
export type SttMode = "gpu" | "cpu" | "api";

export type Setup = {
  step: number;
  marks: Record<number, "done" | "skipped">;
  hw?: Hardware;
  ai: {
    mode: "free" | "paid" | "existing";
    free: Partial<Record<AiProvider, string>>; // 공급자 → 키 끝 4자리
    paid?: { provider: PaidProvider; last4: string };
    existing?: { base: string; last4: string };
  };
  stt: { mode?: SttMode; search: "local" | "api" };
  lms?: { base: string; user: string; last4: string; courses: { id: string; name: string }[]; picked: string[] };
  /** pageId 는 노트 화면의 노션 보내기가 생긴 뒤 연결한 것에만 있다(없으면 다시 연결한다) */
  notion?: { title: string; last4: string; pageId?: string };
  finished?: boolean;
};

export const blank: Setup = {
  step: 0,
  marks: {},
  ai: { mode: "free", free: {} },
  stt: { search: "local" },
};

export const steps = [
  { title: "시작", need: "" },
  { title: "PC 확인", need: "자동" },
  { title: "AI 연결", need: "필수" },
  { title: "받아쓰기 방식", need: "필수" },
  { title: "학교 LMS", need: "선택" },
  { title: "노션 내보내기", need: "선택" },
  { title: "준비 완료", need: "" },
] as const;

// 단계마다 한 색. 소개 페이지에서 구간마다 색을 나눈 것과 같은 묶음
export const stepColors = ["#a78bfa", "#1f5bd8", "#8cc63f", "#ffc20e", "#e5195e", "#f7931e", "#a78bfa"];

export function aiReady(s: Setup) {
  // 무료 AI: 앱에 든 freellmapi 가 키 없이 쓰는 공급자로 바로 시작한다. 키는 더 넣을수록 덜 막힌다
  if (s.ai.mode === "free") return true;
  if (s.ai.mode === "paid") return !!s.ai.paid;
  return !!s.ai.existing;
}

/** 사양으로 고른 추천 받아쓰기 방식 */
export function recommendStt(hw?: Hardware): SttMode {
  if (!hw) return "cpu";
  if (hw.gpu?.nvidia && hw.gpu.driverOk && hw.gpu.vramMB >= 4000) return "gpu";
  if (hw.cpu.cores >= 8 && hw.ramGB >= 8) return "cpu";
  return "api";
}
