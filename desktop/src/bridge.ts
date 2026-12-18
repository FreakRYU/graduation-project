// 화면이 쓰는 껍데기 기능. Electron 안에서는 preload 가 넣어 준 window.desktop 을 쓰고,
// 그냥 브라우저로 열었을 때(화면 미리보기)는 아래 가짜를 쓴다. 가짜는 아무 곳에도 연결하지 않는다.

export type Gpu = { name: string; vramMB: number; driver: string; nvidia: boolean; driverOk: boolean };
export type Hardware = {
  gpu: Gpu | null;
  others: string[];
  cpu: { model: string; cores: number };
  ramGB: number;
  disk: { freeGB: number; path: string };
};
export type Check = { ok: true; last4: string; message?: string } | { ok: false; message: string };
export type CanvasCheck =
  | { ok: true; last4: string; base: string; user: string; courses: { id: string; name: string }[] }
  | { ok: false; message: string };
export type NotionCheck = { ok: true; last4: string; pageId: string; title: string } | { ok: false; message: string };
export type FreellmCheck = { ok: true; last4: string; base: string; message: string } | { ok: false; message: string };

export type DlId = "whisper" | "cuda" | "embed" | "rerank";
export type DlItem = {
  id: DlId;
  why: string;
  optional?: boolean;
  on?: boolean;
  source: string;
  size: number; // 받을 양(바이트)
  disk: number; // 다 받은 뒤 차지하는 양
  got: number;
  state: "wait" | "run" | "unpack" | "paused" | "error" | "done";
  error?: string;
  speed: number; // 바이트/초
};
export type DlStatus = { dir: string; items: DlItem[]; free: number | null; need: number; running: boolean; allDone: boolean };

type ProcState = "off" | "starting" | "ready" | "failed" | "missing";
/** 노트 엔진(내장 DB · 서버 · AI 워커) 상태 */
export type WorkerStatus = {
  state: "off" | "starting" | "ready" | "failed";
  pg: { state: ProcState; error?: string };
  server: { state: ProcState; error?: string };
  llm: { state: ProcState; error?: string; external?: boolean; providers?: string[] };
  worker: {
    state: ProcState;
    error?: string;
    health?: { stt: string; whisperModel: string; embedder: string; reranker: string; models?: Record<string, unknown> };
  };
};

export type LectureInput = {
  courseId: string;
  sessionNo: number;
  title: string;
  date: string;
  audio: { name: string; size: number; path: string; seconds?: number };
  material?: { name: string; size: number; path: string };
  options: { figureMode: string; allowExternalLlm: boolean; noteMode: string };
};
export type LectureResult = { ok: true; lecture: import("./lectures").Lecture } | { ok: false; message: string };

export type NoteSection = {
  ord: number;
  title: string;
  startSec: number;
  endSec: number;
  markdown: string;
  figureUrl: string | null;
  slides: { page: number; startSec: number; endSec: number; imageUrl: string }[];
  /** 사용자가 고친 노트에만 있다: 슬라이드·그림·직접 넣은 사진을 놓은 순서 */
  media?: NoteMedia[];
};
/** at: 고친 노트에서 그림을 놓은 자리(본문 마크다운의 글자 위치, 문단 경계). 없으면 본문 맨 앞 */
export type NoteMedia = (
  | { kind: "slide"; url: string; page: number; startSec: number; endSec: number }
  | { kind: "figure"; url: string }
  | { kind: "photo"; url: string; name?: string }
) & { at?: number; cid?: string };
export type HeadTimes = Record<string, Record<string, number>>;
export type Note = { summaryMd: string; figureMode: string; sections: NoteSection[]; edited?: boolean };
type Failed = { error: string };

/** 답의 근거. lectureId 는 앱의 강의 id */
export type AskCite = {
  ref: number;
  label: string;
  lectureId: string;
  kind: string;
  startSec: number | null;
  endSec: number | null;
  pageNo: number | null;
  /** 노트 챗봇: 대제목(구간)과 소제목 */
  section?: string;
  head?: string;
};
export type Ask = { id: string; q: string; at: string; answer: string; abstained: boolean; citations: AskCite[];
  /** 뜻이 같은 앞 질문의 답을 캐시에서 꺼냈으면 true */
  cached?: boolean;
  /** 답을 쓴 AI 모델 */
  models?: { provider: string; model: string; calls: number }[] };
export type Asks = { courseId: string; list: Ask[]; pending: { id: string; q: string; at: string } | null;
  /** 마지막에 실패한 질문 */
  failed?: { id: string; q: string; at: string; error: string } | null;
};

export type Update = {
  state: "idle" | "checking" | "latest" | "downloading" | "ready" | "error";
  /** 새 버전 */
  version?: string;
  percent?: number;
  error?: string;
  /** 지금 버전 */
  current?: string;
  packaged?: boolean;
  /** 이번에 켜기 직전 버전. 업데이트하고 처음 켰을 때만 있다 */
  updatedFrom?: string;
};

export type Desktop = {
  getSetup: () => Promise<Record<string, unknown>>;
  saveSetup: (patch: Record<string, unknown>) => Promise<unknown>;
  getCourses: () => Promise<unknown[]>;
  saveCourses: (list: unknown[]) => Promise<void>;
  detectHardware: () => Promise<Hardware>;
  verifyAi: (provider: string, key: string) => Promise<Check>;
  verifyFreellm: (url: string, key: string) => Promise<FreellmCheck>;
  verifyCanvas: (base: string, token: string) => Promise<CanvasCheck>;
  verifyNotion: (token: string, link: string) => Promise<NotionCheck>;
  hasSecret: (name: string) => Promise<string>;
  removeSecret: (name: string) => Promise<void>;
  openUrl: (url: string) => Promise<void>;
  dlStatus: () => Promise<DlStatus>;
  dlStart: () => Promise<void>;
  dlPause: () => Promise<void>;
  dlOption: (patch: { rerank?: boolean; dir?: string }) => Promise<void>;
  dlPickDir: () => Promise<string | null>;
  onDl: (cb: (s: DlStatus) => void) => () => void;
  pathOf: (file: File) => string;
  getLectures: () => Promise<unknown[]>;
  createLecture: (input: LectureInput) => Promise<LectureResult>;
  removeLecture: (id: string) => Promise<number>;
  removeCourseLectures: (courseId: string) => Promise<number>;
  retryLecture: (id: string) => Promise<void>;
  onLectures: (cb: (l: unknown[]) => void) => () => void;
  workerStatus: () => Promise<WorkerStatus>;
  aiQuota: () => Promise<import("./llm").Quota | { error: string } | null>;
  getNote: (id: string) => Promise<Note | Failed>;
  getTranscript: (id: string) => Promise<{ lineNo: number; startSec: number; endSec: number; text: string }[] | Failed>;
  saveNoteMd: (id: string, name: string) => Promise<{ path?: string; canceled?: boolean; error?: string }>;
  /** 노트를 노션 페이지로 보낸다. connect 면 노션을 먼저 연결해야 한다 */
  sendNotion: (id: string) => Promise<{ url?: string; images?: number; error?: string; connect?: boolean }>;
  saveNoteEdit: (id: string, note: Note) => Promise<{ ok?: boolean; error?: string }>;
  resetNoteEdit: (id: string) => Promise<{ ok?: boolean; error?: string }>;
  /** 소제목마다 고른 녹음 시각: { 섹션 ord: { 소제목 글: 초 } } */
  /** 고치기 화면 오른쪽에 더 올린 PDF 이름들 (올린 순서) */
  extraList: (id: string) => Promise<string[] | Failed>;
  extraAdd: (id: string, name: string, bytes: ArrayBuffer) => Promise<{ name?: string; error?: string }>;
  extraRead: (id: string, name: string) => Promise<Uint8Array | Failed>;
  extraRemove: (id: string, name: string) => Promise<{ ok?: boolean; error?: string }>;
  getHeadTimes: (id: string) => Promise<HeadTimes>;
  setHeadTimes: (id: string, times: HeadTimes) => Promise<{ ok?: boolean; error?: string }>;
  getAsks: (courseId: string) => Promise<Asks>;
  ask: (courseId: string, question: string) => Promise<{ ok?: boolean; error?: string }>;
  /** 노트 하나에만 묻기. 대화는 getAsks("lecture:<id>") 로 읽는다 */
  askNote: (lectureId: string, question: string) => Promise<{ ok?: boolean; error?: string }>;
  clearAsks: (courseId: string) => Promise<void>;
  onAsks: (cb: (v: Asks) => void) => () => void;
  /** 자동 업데이트 (설치본만) */
  getUpdate: () => Promise<Update>;
  checkUpdate: () => Promise<{ ok?: boolean; error?: string }>;
  installUpdate: () => Promise<{ ok?: boolean; error?: string }>;
  onUpdate: (cb: (v: Update) => void) => () => void;
  revealFile: (path: string) => Promise<void>;
  workerRestart: () => Promise<boolean>;
  onWorker: (cb: (s: WorkerStatus) => void) => () => void;
};

declare global {
  interface Window {
    desktop?: Desktop;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const store = "dasi-preview-setup";

// ---------- 미리보기용 가짜 내려받기: 실제로는 아무것도 받지 않고 진행만 흉내 낸다 ----------
const GB = 1024 ** 3;
const fake = {
  whisper: { size: 1621665983, disk: 1621665983, source: "huggingface.co/dropbox-dash/faster-whisper-large-v3-turbo" },
  cuda: { size: 1249463701, disk: 1856000000, source: "pypi.org (NVIDIA)" },
  embed: { size: 2293315801, disk: 2293315801, source: "huggingface.co/BAAI/bge-m3" },
  rerank: { size: 2293242108, disk: 2293242108, source: "huggingface.co/BAAI/bge-reranker-v2-m3" },
};
const sim = { got: {} as Partial<Record<DlId, number>>, rerank: false, dir: "C:\\Users\\student\\AppData\\Local\\dasi\\models", timer: 0, run: null as DlId | null };
const subs = new Set<(s: DlStatus) => void>();
function previewFree() {
  try {
    const v = localStorage.getItem("dasi-preview-free");
    if (v) return Number(v) * GB;
  } catch {}
  return 182 * GB;
}
async function simStatus(): Promise<DlStatus> {
  const s = (await preview.getSetup()) as { stt?: { mode?: string; search?: string }; hw?: Hardware };
  const want: Omit<DlItem, "source" | "size" | "disk" | "got" | "state" | "speed">[] = [];
  const mode = s.stt?.mode;
  if (mode === "gpu" || mode === "cpu") {
    want.push({ id: "whisper", why: mode === "gpu" ? "받아쓰기를 이 PC의 GPU로 해요" : "받아쓰기를 이 PC의 CPU로 해요" });
    if (mode === "gpu" && s.hw?.gpu?.nvidia) want.push({ id: "cuda", why: "NVIDIA GPU로 받아쓰려면 필요해요" });
  }
  if ((s.stt?.search ?? "local") === "local") {
    want.push({ id: "embed", why: "질문할 때 강의 내용을 이 PC에서 찾아요" });
    want.push({ id: "rerank", why: "찾은 내용을 한 번 더 골라 엉뚱한 근거를 줄여요", optional: true, on: sim.rerank });
  }
  const items: DlItem[] = want.map((w) => {
    const f = fake[w.id];
    const got = Math.min(sim.got[w.id] ?? 0, f.size);
    const state = got >= f.size ? "done" : sim.run === w.id ? "run" : got > 0 ? "paused" : "wait";
    return { ...w, ...f, got, state, speed: sim.run === w.id ? 38 * 1024 ** 2 : 0 };
  });
  const todo = items.filter((x) => x.state !== "done" && (!x.optional || x.on));
  const need = todo.length ? todo.reduce((n, x) => n + (x.size - x.got) * 1.1 + (x.disk !== x.size ? x.disk : 0), 0) + 2 * GB : 0;
  return { dir: sim.dir, items, free: previewFree(), need: Math.round(need), running: !!sim.run, allDone: !todo.length };
}
async function simTick() {
  const st = await simStatus();
  const next = st.items.find((x) => x.state !== "done" && (!x.optional || x.on));
  if (!next || !sim.timer) {
    window.clearInterval(sim.timer);
    sim.timer = 0;
    sim.run = null;
  } else {
    sim.run = next.id;
    sim.got[next.id] = Math.min(next.size, (sim.got[next.id] ?? 0) + next.size / 40);
  }
  const s2 = await simStatus();
  subs.forEach((cb) => cb(s2));
}

let previewAsks: Ask[] = [];
const askListeners = new Set<(v: Asks) => void>();

const preview: Desktop = {
  async getSetup() {
    try {
      return JSON.parse(localStorage.getItem(store) || "{}");
    } catch {
      return {};
    }
  },
  async saveSetup(patch) {
    try {
      localStorage.setItem(store, JSON.stringify(patch));
    } catch {}
    return patch;
  },
  async getCourses() {
    try {
      return JSON.parse(localStorage.getItem("dasi-preview-courses") || "[]");
    } catch {
      return [];
    }
  },
  async saveCourses(list) {
    try {
      localStorage.setItem("dasi-preview-courses", JSON.stringify(list));
    } catch {}
  },
  async detectHardware() {
    await wait(1400);
    return {
      gpu: { name: "NVIDIA GeForce GTX 1660 SUPER", vramMB: 6144, driver: "566.36", nvidia: true, driverOk: true },
      others: [],
      cpu: { model: "AMD Ryzen 5 3600 6-Core Processor", cores: 12 },
      ramGB: 16,
      disk: { freeGB: 182.4, path: "C:\\Users\\student\\AppData\\Roaming\\dasi" },
    };
  },
  async verifyAi(_p, key) {
    await wait(700);
    return key.trim().length >= 10 ? { ok: true, last4: key.trim().slice(-4), message: "연결됐어요." } : { ok: false, message: "키가 너무 짧아요. 전체를 복사해 붙여 넣어 주세요." };
  },
  async verifyFreellm(url, key) {
    await wait(700);
    return url ? { ok: true, last4: key.slice(-4), base: url, message: "연결됐어요. 쓸 수 있는 모델 12개를 찾았어요." } : { ok: false, message: "주소를 넣어 주세요." };
  },
  async verifyCanvas(base, token) {
    await wait(900);
    if (token.trim().length < 10) return { ok: false, message: "토큰이 너무 짧아요. 전체를 복사해 붙여 넣어 주세요." };
    return {
      ok: true,
      last4: token.slice(-4),
      base: base.startsWith("http") ? base : `https://${base}`,
      user: "김학생",
      courses: [
        { id: "1", name: "운영체제" },
        { id: "2", name: "소프트웨어 보안" },
        { id: "3", name: "신호및시스템" },
        { id: "4", name: "데이터베이스" },
      ],
    };
  },
  async verifyNotion(token, link) {
    await wait(800);
    if (token.trim().length < 10) return { ok: false, message: "통합 토큰이 너무 짧아요. 전체를 복사해 붙여 넣어 주세요." };
    if (!/[0-9a-f]{32}/i.test(link.replace(/-/g, ""))) return { ok: false, message: "페이지 링크에서 페이지를 찾지 못했어요. 노션에서 '링크 복사'한 주소를 그대로 붙여 넣어 주세요." };
    return { ok: true, last4: token.slice(-4), pageId: "x", title: "강의 노트" };
  },
  async hasSecret() {
    return "";
  },
  async removeSecret() {},
  async openUrl(url) {
    window.open(url, "_blank", "noopener");
  },
  dlStatus: simStatus,
  async dlStart() {
    const st = await simStatus();
    if (sim.timer || (st.free != null && st.free < st.need)) return;
    sim.timer = window.setInterval(simTick, 250);
    simTick();
  },
  async dlPause() {
    window.clearInterval(sim.timer);
    sim.timer = 0;
    sim.run = null;
    const s2 = await simStatus();
    subs.forEach((cb) => cb(s2));
  },
  async dlOption(patch) {
    if ("rerank" in patch) sim.rerank = !!patch.rerank;
    if (patch.dir) sim.dir = patch.dir;
    const s2 = await simStatus();
    subs.forEach((cb) => cb(s2));
  },
  async dlPickDir() {
    await wait(300);
    sim.dir = "D:\\dasi-models";
    try {
      localStorage.removeItem("dasi-preview-free");
    } catch {}
    const s2 = await simStatus();
    subs.forEach((cb) => cb(s2));
    return sim.dir;
  },
  onDl(cb) {
    subs.add(cb);
    return () => subs.delete(cb);
  },
  // 미리보기: 파일은 복사하지 않고 이름·크기만 남긴다
  pathOf(file) {
    return file.name;
  },
  async getLectures() {
    try {
      return JSON.parse(localStorage.getItem("dasi-preview-lectures") || "[]");
    } catch {
      return [];
    }
  },
  async createLecture(i) {
    await wait(900);
    const list = (await preview.getLectures()) as { courseId: string; sessionNo: number }[];
    if (list.some((l) => l.courseId === i.courseId && l.sessionNo === i.sessionNo)) return { ok: false, message: `${i.sessionNo}회차는 이미 있어요. 다른 번호를 넣어 주세요.` };
    const lecture = {
      id: Math.random().toString(36).slice(2, 10),
      courseId: i.courseId,
      sessionNo: i.sessionNo,
      title: i.title,
      date: i.date,
      audio: i.audio,
      ...(i.material ? { material: { ...i.material, kind: i.material.name.toLowerCase().endsWith(".pdf") ? "pdf" : "ppt" } } : {}),
      options: i.options,
      status: "queued",
      createdAt: new Date().toISOString(),
    } as import("./lectures").Lecture;
    try {
      localStorage.setItem("dasi-preview-lectures", JSON.stringify([...list, lecture]));
    } catch {}
    return { ok: true, lecture };
  },
  async removeLecture(id) {
    const list = (await preview.getLectures()) as { id: string }[];
    try {
      localStorage.setItem("dasi-preview-lectures", JSON.stringify(list.filter((l) => l.id !== id)));
    } catch {}
    return 1;
  },
  async removeCourseLectures(courseId) {
    const list = (await preview.getLectures()) as { courseId: string }[];
    try {
      localStorage.setItem("dasi-preview-lectures", JSON.stringify(list.filter((l) => l.courseId !== courseId)));
    } catch {}
    return 1;
  },
  // 미리보기에서는 워커를 띄우지 않는다. 켜진 것처럼만 보여 준다
  // 미리보기: 대기 중인 강의를 흉내 내 진행시킨다
  async retryLecture(id) {
    const list = (await preview.getLectures()) as import("./lectures").Lecture[];
    const l = list.find((x) => x.id === id);
    if (l) Object.assign(l, { status: "queued", message: undefined, progress: 0 });
    try {
      localStorage.setItem("dasi-preview-lectures", JSON.stringify(list));
    } catch {}
    previewTick();
  },
  onLectures(cb) {
    previewListeners.add(cb);
    previewTick();
    return () => previewListeners.delete(cb);
  },
  async workerStatus() {
    const ok = { state: "ready" as const };
    return {
      state: "ready",
      pg: ok,
      server: ok,
      llm: { state: "ready", providers: [] },
      worker: { state: "ready", health: { stt: "faster_whisper", whisperModel: "large-v3-turbo", embedder: "bge_m3", reranker: "none" } },
    };
  },
  async workerRestart() {
    return true;
  },
  // 미리보기: 짧은 가짜 노트
  async getNote() {
    const sec = (ord: number, title: string, a: number, b: number, md: string): NoteSection => ({
      ord, title, startSec: a, endSec: b, markdown: md, figureUrl: null, slides: [],
    });
    return {
      summaryMd: `## 전체 요약

* 푸리에 급수는 주기 신호를 복소 지수 함수의 합으로 나타낸다
* 계수 a_k 는 한 주기 적분으로 구한다

다음 시간 전에 확인할 것
* 오일러 공식 복습`,
      figureMode: "slides",
      sections: [
        sec(0, "주기 신호와 기본 주파수", 0, 218, `### 주기 신호
* x(t) = x(t + T) 를 만족하면 주기 신호
* 가장 작은 T 가 기본 주기 T0, ω0 = 2π/T0

| 기호 | 뜻 |
|---|---|
| T0 | 기본 주기 |
| ω0 | 기본 각주파수 |`),
        sec(1, "푸리에 급수 계수 구하기", 218, 540, `### 분석식
* a_k = (1/T0) ∫ x(t) e^(-jkω0t) dt
* k = 0 이면 평균값(직류 성분)

> 시험에 자주 나오는 부분: 대칭성으로 적분 구간을 줄이기`),
      ],
    } as Note;
  },
  async getTranscript() {
    return [
      { lineNo: 1, startSec: 0, endSec: 5, text: "자 오늘은 푸리에 급수를 시작하겠습니다." },
      { lineNo: 2, startSec: 5, endSec: 12, text: "지난 시간에 주기 신호가 뭔지 이야기했죠." },
    ];
  },
  async saveNoteMd() {
    return { canceled: true };
  },
  async sendNotion() {
    await wait(1500);
    return { url: "https://www.notion.so/preview", images: 4 };
  },
  async saveNoteEdit() {
    return { ok: true };
  },
  async resetNoteEdit() {
    return { ok: true };
  },
  async extraList() {
    return [];
  },
  async extraAdd() {
    return { error: "미리보기에서는 PDF를 올릴 수 없어요." };
  },
  async extraRead() {
    return { error: "미리보기에서는 열 수 없어요." };
  },
  async extraRemove() {
    return { ok: true };
  },
  async getHeadTimes() {
    return {};
  },
  async setHeadTimes() {
    return { ok: true };
  },
  async getAsks(courseId) {
    return { courseId, list: previewAsks, pending: null };
  },
  // 미리보기: "범위"가 들어간 질문은 답을 못 찾은 모습, "오류"는 실패한 모습
  async askNote(lectureId, q) {
    return this.ask(`lecture:${lectureId}`, q);
  },
  async ask(courseId, q) {
    const item = { id: String(Date.now()), q, at: new Date().toISOString() };
    const tell = (pending: Asks["pending"], failed: Asks["failed"] = null) =>
      askListeners.forEach((f) => f({ courseId, list: previewAsks, pending, failed }));
    tell(item);
    await new Promise((ok) => setTimeout(ok, 900));
    if (q.includes("오류")) {
      tell(null, { ...item, error: "무료 AI 사용 한도에 걸렸어요. 잠시 뒤 다시 시도하거나 키를 하나 더 연결해 주세요." });
      return { ok: true };
    }
    const first = ((await preview.getLectures()) as { id: string; courseId: string }[]).find((l) => l.courseId === courseId);
    const cite = { lectureId: first?.id ?? "", kind: "note" };
    previewAsks = [
      ...previewAsks,
      q.includes("범위")
        ? { ...item, answer: "", abstained: true, citations: [] }
        : {
            ...item,
            abstained: false,
            answer: "기본 주기는 `x(t) = x(t + T)` 를 만족하는 **가장 작은 T** 예요 [1].\n\n- 계수 a_k 는 한 주기 적분으로 구해요 [2]\n- 코드 `a[1]` 은 그대로 둬요",
            citations: [
              { ...cite, ref: 1, label: "1회차 00:00~03:38", startSec: 0, endSec: 218, pageNo: null },
              { ...cite, ref: 2, label: "1회차 03:38~09:00", startSec: 218, endSec: 540, pageNo: null },
            ],
          },
    ];
    tell(null);
    return { ok: true };
  },
  async clearAsks(courseId) {
    previewAsks = [];
    askListeners.forEach((f) => f({ courseId, list: [], pending: null }));
  },
  onAsks(cb) {
    askListeners.add(cb);
    return () => askListeners.delete(cb);
  },
  async getUpdate() {
    return { state: "idle", current: "0.0.0", packaged: false };
  },
  async checkUpdate() {
    return { ok: true };
  },
  async installUpdate() {
    return { ok: true };
  },
  onUpdate() {
    return () => {};
  },
  async revealFile() {},
  // 미리보기: 한도가 걸린 곳·얼마 안 남은 곳·넉넉한 곳이 섞인 모습
  async aiQuota() {
    const now = Date.now();
    const at = (min: number) => new Date(now + min * 60_000).toISOString();
    const providers = [
      { platform: "groq", name: "Groq", status: "rate_limited", remainingPct: 0, remaining: 0, limit: 1000, low: true, resetAt: at(23), resetGuessed: false },
      { platform: "google", name: "Google AI Studio", status: "healthy", remainingPct: 18, remaining: 45, limit: 250, low: true, resetAt: at(9 * 60 + 12), resetGuessed: true },
      { platform: "openrouter", name: "OpenRouter", status: "healthy", remainingPct: 64, remaining: 32, limit: 50, low: false, resetAt: at(5 * 60 + 40), resetGuessed: false },
      { platform: "kilo", name: "Kilo", status: "healthy", remainingPct: null, remaining: null, limit: null, low: false, resetAt: null, resetGuessed: false },
      { platform: "llm7", name: "LLM7", status: "healthy", remainingPct: null, remaining: null, limit: null, low: false, resetAt: null, resetGuessed: false },
      { platform: "ovh", name: "OVHcloud", status: "unknown", remainingPct: null, remaining: null, limit: null, low: false, resetAt: null, resetGuessed: false },
    ] as import("./llm").QuotaProvider[];
    return { at: new Date(now).toISOString(), total: 6, usable: 5, limited: 1, nextFree: null, providers };
  },
  onWorker() {
    return () => {};
  },
};

const previewListeners = new Set<(l: unknown[]) => void>();
const PREVIEW_MODELS = [
  { provider: "google", model: "gemini-2.5-flash", calls: 14 },
  { provider: "groq", model: "llama-3.3-70b-versatile", calls: 6 },
  { provider: "openrouter", model: "deepseek/deepseek-chat-v3.1:free", calls: 3 },
  { provider: "kilo", model: "qwen/qwen3-coder:free", calls: 2 },
  { provider: "llm7", model: "gpt-oss-20b", calls: 1 },
];
const STAGES = ["upload", "audio", "pdf", "stt", "mapping", "segment", "sections", "verify", "visualize", "merge", "index"];
let previewTimer = 0;
function previewTick() {
  if (previewTimer) return;
  previewTimer = window.setTimeout(async () => {
    previewTimer = 0;
    const list = (await preview.getLectures()) as import("./lectures").Lecture[];
    let busy = false;
    for (const l of list) {
      if (l.status === "queued") Object.assign(l, { status: "running", stage: "upload", progress: 0 });
      else if (l.status === "running") {
        const p = Math.min(100, (l.progress ?? 0) + 4);
        Object.assign(l, { progress: p, stage: STAGES[Math.min(STAGES.length - 1, Math.floor((p / 100) * STAGES.length))] });
        if (p > 50) l.models = PREVIEW_MODELS.slice(0, Math.min(PREVIEW_MODELS.length, 1 + Math.floor((p - 50) / 12)));
        if (p >= 100) l.status = /실패/.test(l.title) ? "failed" : "done";
        if (l.status === "failed") l.message = "무료 AI 사용 한도에 걸렸어요. 잠시 뒤 다시 시도하거나 키를 하나 더 연결해 주세요.";
      }
      busy ||= l.status === "running";
    }
    try {
      localStorage.setItem("dasi-preview-lectures", JSON.stringify(list));
    } catch {}
    previewListeners.forEach((f) => f(list));
    if (busy) previewTick();
  }, 700);
}

export const isPreview = typeof window !== "undefined" && !window.desktop;
export const desktop: Desktop = (typeof window !== "undefined" && window.desktop) || preview;
