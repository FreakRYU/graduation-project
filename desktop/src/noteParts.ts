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

/** 섹션 본문 맨 앞의 "## [00:00 ~ 03:38] 제목" 줄은 화면 머리에서 따로 보여 주므로 뺀다 */
export const dropHead = (md: string) => md.replace(/^\s*#{1,3} [^\n]*\n+/, "");

export const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

/** 섹션에 붙은 그림들. 고친 노트면 사용자가 놓은 순서대로, 아니면 슬라이드 → 그림 순서 */
export const mediaOf = (s: NoteSection): NoteMedia[] =>
  s.media ?? [
    ...s.slides.map((x) => ({ kind: "slide" as const, url: x.imageUrl, page: x.page, startSec: x.startSec, endSec: x.endSec })),
    ...(s.figureUrl ? [{ kind: "figure" as const, url: s.figureUrl }] : []),
  ];

export const mediaLabel = (m: NoteMedia, title: string) =>
  m.kind === "slide" ? `${m.page}쪽 슬라이드` : m.kind === "figure" ? `${title} 그림` : m.name || "넣은 사진";
