// 노트 보기와 고치기가 함께 쓰는 것들
import DOMPurify from "dompurify";
import { marked } from "marked";
import type { NoteMedia, NoteSection } from "./bridge";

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

export type Piece = { kind: "media"; at: number; items: NoteMedia[] } | { kind: "text"; md: string };

/** 본문을 그림을 놓은 자리에서 나눈다: 그림 묶음과 글 조각이 번갈아 온다 */
export function piecesOf(body: string, media: NoteMedia[]): Piece[] {
  const groups = new Map<number, NoteMedia[]>();
  for (const m of media) {
    const at = Math.max(0, Math.min(body.length, Math.round(m.at ?? 0)));
    groups.set(at, [...(groups.get(at) ?? []), m]);
  }
  const out: Piece[] = [];
  let pos = 0;
  for (const at of [...groups.keys()].sort((x, y) => x - y)) {
    if (at > pos && body.slice(pos, at).trim()) out.push({ kind: "text", md: body.slice(pos, at).trim() });
    pos = Math.max(pos, at);
    out.push({ kind: "media", at, items: groups.get(at)! });
  }
  if (body.slice(pos).trim()) out.push({ kind: "text", md: body.slice(pos).trim() });
  return out;
}
