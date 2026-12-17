// 노트 보기와 고치기가 함께 쓰는 것들
import DOMPurify from "dompurify";
import { marked } from "marked";
import type { Note, NoteMedia, NoteSection } from "./bridge";

marked.setOptions({ gfm: true, breaks: false });

/** LLM 이 쓴 마크다운 → 안전한 HTML (스크립트·이벤트 속성·외부 이미지 제거) */
export function html(md: string) {
  const raw = marked.parse(md, { async: false }) as string;
  return DOMPurify.sanitize(raw, { FORBID_TAGS: ["style", "img", "iframe", "form"], FORBID_ATTR: ["style"] });
}

/** 섹션 본문 맨 앞의 "## [00:00 ~ 03:38] 제목" 줄은 화면 머리에서 따로 보여 주므로 뺀다. 본문 첫 ### 소제목은 남긴다 */
export const dropHead = (md: string) => md.replace(/^\s*(?:#{1,2} [^\n]*|### \[[^\n]*)\n+/, "");

export const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

/**
 * 슬라이드를 놓을 자리(본문 글자 위치). 구간 안의 소제목(###) 앞자리 가운데, 글 길이로 어림한 시각이
 * 슬라이드가 화면에 나온 시각과 가장 가까운 곳을 고른다. 노트는 강의 순서대로 쓰이므로 글 위치 ≈ 시간이다.
 * 소제목이 없으면 맨 앞.
 */
export function slideAt(body: string, startSec: number, endSec: number, slideSec: number) {
  const marks = [0];
  for (const m of body.matchAll(/^###\s/gm)) if (m.index! > 0) marks.push(m.index!);
  if (marks.length < 2 || !(endSec > startSec)) return 0;
  const len = body.length || 1;
  let best = 0;
  let gap = Infinity;
  for (const at of marks) {
    const t = startSec + (at / len) * (endSec - startSec);
    const d = Math.abs(t - slideSec);
    if (d < gap) [best, gap] = [at, d];
  }
  return best;
}

/** 섹션에 붙은 그림들. 고친 노트면 사용자가 놓은 자리대로, 아니면 슬라이드는 소제목 사이에, 그림은 맨 앞에 */
export const mediaOf = (s: NoteSection): NoteMedia[] => {
  if (s.media) return s.media;
  const body = dropHead(s.markdown);
  return [
    ...(s.figureUrl ? [{ kind: "figure" as const, url: s.figureUrl, at: 0 }] : []),
    ...s.slides.map((x) => ({
      kind: "slide" as const,
      url: x.imageUrl,
      page: x.page,
      startSec: x.startSec,
      endSec: x.endSec,
      at: slideAt(body, s.startSec, s.endSec, x.startSec),
    })),
  ];
};

export const mediaLabel = (m: NoteMedia, title: string) =>
  m.kind === "slide" ? `${m.page}쪽 슬라이드` : m.kind === "figure" ? `${title} 그림` : m.name || "넣은 사진";

/** 글 조각: md 는 화면에 그릴 글(들여쓰기로 시작하면 그만큼 걷어 냄), src 는 본문 그대로, from 은 본문 속 시작 위치 */
export type Piece = { kind: "media"; at: number; items: NoteMedia[] } | { kind: "text"; md: string; src: string; from: number };

/** 목록 중간에서 나뉜 조각은 "  - …" 처럼 들여쓴 줄로 시작한다. 코드 블록으로 보이지 않게 첫 줄 들여쓰기만큼 걷어 낸다 */
function dedent(md: string) {
  const pad = /^[ \t]*/.exec(md)![0].length;
  if (!pad) return md;
  return md
    .split("\n")
    .map((l) => l.replace(new RegExp(`^[ \\t]{0,${pad}}`), ""))
    .join("\n");
}

/** 본문을 그림을 놓은 자리에서 나눈다: 그림 묶음과 글 조각이 번갈아 온다 */
export function piecesOf(body: string, media: NoteMedia[]): Piece[] {
  const groups = new Map<number, NoteMedia[]>();
  for (const m of media) {
    const at = Math.max(0, Math.min(body.length, Math.round(m.at ?? 0)));
    groups.set(at, [...(groups.get(at) ?? []), m]);
  }
  const out: Piece[] = [];
  const text = (a: number, b: number) => {
    const raw = body.slice(a, b);
    const src = raw.replace(/^\s*\n/, "").trimEnd();
    if (!src.trim()) return;
    out.push({ kind: "text", md: dedent(src), src, from: a + raw.indexOf(src) });
  };
  let pos = 0;
  for (const at of [...groups.keys()].sort((x, y) => x - y)) {
    if (at > pos) text(pos, at);
    pos = Math.max(pos, at);
    out.push({ kind: "media", at, items: groups.get(at)! });
  }
  text(pos, body.length);
  return out;
}

/* ---------- 노트 보기에서 그림 끌어 옮기기 ---------- */

/** 그림 하나를 가리키는 이름 (같은 노트 안에서 겹치지 않는다) */
export const mediaKey = (m: NoteMedia) =>
  m.kind === "slide" ? `slide:${m.page}:${m.startSec}` : `${m.kind}:${m.url}`;

/**
 * 글 조각 안에서 그림을 놓을 수 있는 자리: 화면의 블록(문단·소제목·표…)과 목록 줄(li)마다 그 줄이 시작하는 글자 위치.
 * 순서는 화면에 그려지는 순서(문서 순서)와 같다. 맞춰 보지 못한 자리는 null.
 */
export function dropSlots(src: string, md: string): { deep: (number | null)[]; top: (number | null)[] } {
  const toks = marked.lexer(md);
  const deep: (number | null)[] = [];
  const top: (number | null)[] = [];
  let cur = 0;
  const lineOf = (raw: string) => {
    const first = raw.split("\n").find((l) => l.trim())?.trim() ?? "";
    const p = first ? src.indexOf(first, cur) : -1;
    if (p < 0) return null;
    cur = p + 1;
    return src.lastIndexOf("\n", p) + 1;
  };
  type Tok = { type: string; raw: string; items?: { raw: string; tokens?: Tok[] }[] };
  const list = (t: Tok) => {
    for (const it of t.items ?? []) {
      deep.push(lineOf(it.raw));
      for (const k of it.tokens ?? []) if (k.type === "list") list(k);
    }
  };
  for (const t of toks as Tok[]) {
    if (t.type === "space") continue;
    const save = cur;
    top.push(lineOf(t.raw));
    cur = save;
    if (t.type === "list") list(t);
    else deep.push(lineOf(t.raw));
  }
  return { deep, top };
}

/** 그림 하나를 다른 자리(같은 구간이나 다른 구간)로 옮긴 노트. 고치지 않은 노트면 지금 보이는 자리를 그대로 굳힌다 */
export function moveMedia(note: Note, key: string, toOrd: number, at: number): Note {
  const sections = note.sections.map((s) => ({ ...s, media: mediaOf(s).map((m) => ({ ...m })) }));
  const from = sections.find((s) => s.media.some((m) => mediaKey(m) === key));
  const to = sections.find((s) => s.ord === toOrd);
  if (!from || !to) return note;
  const [m] = from.media.splice(from.media.findIndex((x) => mediaKey(x) === key), 1);
  m.at = Math.max(0, Math.min(at, dropHead(to.markdown).length));
  const j = to.media.findIndex((x) => (x.at ?? 0) > m.at!);
  to.media.splice(j < 0 ? to.media.length : j, 0, m);
  for (const s of [from, to]) {
    s.slides = s.media.flatMap((x) =>
      x.kind === "slide" ? [{ page: x.page, startSec: x.startSec, endSec: x.endSec, imageUrl: x.url }] : [],
    );
    s.figureUrl = s.media.find((x) => x.kind === "figure")?.url ?? null;
  }
  return { ...note, sections };
}
