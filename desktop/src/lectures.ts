// 강의 회차. 녹음과 강의자료는 앱 저장 폴더(userData/storage/lectures/<id>/)에 복사해 둔다.

export type FigureMode = "slides" | "generated" | "both" | "none";
export type NoteMode = "pipeline" | "single";

export type StoredFile = { name: string; size: number; path: string };

export type Lecture = {
  id: string;
  courseId: string;
  sessionNo: number;
  title: string;
  date: string; // 수업한 날 YYYY-MM-DD
  audio: StoredFile & { seconds?: number };
  material?: StoredFile & { kind: "pdf" | "ppt" };
  options: { figureMode: FigureMode; allowExternalLlm: boolean; noteMode: NoteMode };
  // queued: 엔진에 아직 안 보냄 · running: 올리는 중이거나 노트를 만드는 중
  status: "queued" | "running" | "done" | "failed";
  stage?: string;
  progress?: number; // 0~100
  message?: string; // 실패 이유나 알림
  server?: { courseId: number; lectureId: number; jobId?: number };
  /** 노트를 쓰는 데 답한 LLM (많이 쓴 순) */
  models?: { provider: string; model: string; calls: number }[];
  /** 앱이 꺼져 멈춘 작업을 저절로 한 번 다시 시작했는지 */
  resumed?: boolean;
  /** 앱에 들어 있는 샘플 노트 */
  sample?: boolean;
  /** 질문에 쓰는 색인을 만든 검색 모델과 고친 시각 */
  index?: string;
  /** 마지막으로 노션에 보낸 페이지 */
  notion?: { url: string; at: string };
  createdAt: string;
};

/** 화면에서 고른 파일: 디스크 경로와 이름·크기. 미리보기에서는 경로 대신 이름 */
export type Picked = { name: string; size: number; path: string; seconds?: number };

export const AUDIO_EXT = ["mp3", "m4a", "wav", "aac", "flac", "ogg", "opus", "webm", "mp4", "mov", "wma"];
export const MATERIAL_EXT = ["pdf", "ppt", "pptx"];
export const AUDIO_MAX = 4 * 1024 ** 3;
export const MATERIAL_MAX = 500 * 1024 ** 2;

export const extOf = (name: string) => (name.split(".").pop() || "").toLowerCase();

export function nextSession(list: Lecture[]) {
  return list.reduce((n, l) => Math.max(n, l.sessionNo), 0) + 1;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function duration(sec?: number) {
  if (!sec || !isFinite(sec)) return "";
  const m = Math.round(sec / 60);
  if (m < 1) return `${Math.round(sec)}초`;
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ""}`;
}

export function fileSize(n: number) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/**
 * 대략 걸리는 시간(분). 받아쓰기 배율은 GTX 1660 SUPER 측정(10분 녹음 21~30초)과 CPU int8 를 바탕으로 넉넉히 잡고,
 * 정리는 섹션 수에 비례해 무료 LLM 한도를 고려한 값이다.
 */
export function estimate(sec: number, stt?: string) {
  const rate = stt === "gpu" ? 0.06 : stt === "cpu" ? 0.5 : 0.04;
  const transcribe = (sec * rate) / 60;
  const write = 3 + (sec / 60) * 0.12;
  return { transcribe: Math.max(1, Math.round(transcribe)), total: Math.max(2, Math.round(transcribe + write)) };
}

/** 브라우저가 읽을 수 있는 형식이면 녹음 길이를 잰다(못 재면 undefined) */
export function probeSeconds(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("audio");
    const done = (v?: number) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = window.setTimeout(() => done(undefined), 4000);
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(isFinite(a.duration) ? a.duration : undefined);
    };
    a.onerror = () => {
      window.clearTimeout(timer);
      done(undefined);
    };
    a.src = url;
  });
}

/** 서버 작업 단계 → 화면에 보일 말 */
export const STAGE_LABEL: Record<string, string> = {
  upload: "엔진으로 옮기는 중",
  queued: "차례를 기다리는 중",
  audio: "녹음 다듬는 중",
  pdf: "강의자료 읽는 중",
  stt: "받아쓰는 중",
  mapping: "슬라이드와 맞추는 중",
  segment: "주제별로 나누는 중",
  sections: "노트 쓰는 중",
  verify: "내용 확인하는 중",
  visualize: "그림 넣는 중",
  merge: "노트 합치는 중",
  index: "검색 준비하는 중",
  done: "다 만들었어요",
};
export const stageLabel = (s?: string) => (s && STAGE_LABEL[s]) || "노트 만드는 중";
