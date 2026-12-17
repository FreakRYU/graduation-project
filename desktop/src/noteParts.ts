// 노트 보기와 고치기가 함께 쓰는 것들
import DOMPurify from "dompurify";
import katex from "katex";
import { marked, type TokenizerAndRendererExtension } from "marked";
import type { Note, NoteMedia, NoteSection } from "./bridge";

marked.setOptions({ gfm: true, breaks: false });

/* ---------- 수식: $…$ (글 속), $…$ (한 줄 전체) ----------
 * KaTeX 의 MathML 출력만 쓴다(스타일 속성이 필요 없어 DOMPurify 를 그대로 통과한다).
 * 원래 LaTeX 는 data-tex 에 남겨 고치기에서 다시 $…$ 로 돌린다.
 * "$5 와 $10" 같은 돈 표기는 수식으로 보지 않는다: 여는 $ 뒤·닫는 $ 앞이 공백이면 안 되고 닫는 $ 뒤에 숫자가 오면 안 된다. */
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export function mathHtml(tex: string, display: boolean) {
  const out = katex.renderToString(tex, { output: "mathml", displayMode: display, throwOnError: false, strict: "ignore" });
  const tag = display ? "div" : "span";
  return `<${tag} class="nmath${display ? " nmath--block" : ""}" data-tex="${escAttr(tex)}" data-display="${display ? 1 : 0}">${out}</${tag}>`;
}
const mathBlock: TokenizerAndRendererExtension = {
  name: "mathBlock",
  level: "block",
  start: (src) => src.match(/^\$\$/m)?.index,
  tokenizer(src) {
    const m = /^\$\$\n?([\s\S]+?)\n?\$\$(?:\n|$)/.exec(src);
    if (m) return { type: "mathBlock", raw: m[0], text: m[1].trim() };
  },
  renderer: (t) => mathHtml(t.text, true),
};
const mathInline: TokenizerAndRendererExtension = {
  name: "mathInline",
  level: "inline",
  start: (src) => src.indexOf("$") < 0 ? undefined : src.indexOf("$"),
  tokenizer(src) {
    const m = /^\$(?!\s)((?:\\.|[^$\n\\])+?)(?<!\s)\$(?!\d)/.exec(src);
    if (m) return { type: "mathInline", raw: m[0], text: m[1] };
  },
  renderer: (t) => mathHtml(t.text, false),
};
marked.use({ extensions: [mathBlock, mathInline] });

/** 줄 전체가 굵은 목록 줄에 is-bold 를 붙인다 (그 줄의 • · 1. 기호도 굵게 보이게). 하위 목록 글은 세지 않는다 */
export function markBoldItems(root: ParentNode) {
  for (const li of root.querySelectorAll("li")) {
    let all = 0;
    let bold = 0;
    const walk = (n: Node, inBold: boolean) => {
      if (n.nodeType === 3) {
        const k = (n.textContent ?? "").replace(/\s+/g, "").length;
        all += k;
        if (inBold) bold += k;
      } else if (n instanceof Element && n.tagName !== "UL" && n.tagName !== "OL")
        n.childNodes.forEach((c) => walk(c, inBold || /^(STRONG|B)$/.test(n.tagName)));
    };
    li.childNodes.forEach((c) => walk(c, false));
    li.classList.toggle("is-bold", all > 0 && bold === all);
    if (!li.classList.length) li.removeAttribute("class");
  }
}

/** LLM 이 쓴 마크다운 → 안전한 HTML (스크립트·이벤트 속성·외부 이미지 제거) */
export function html(md: string) {
  const raw = marked.parse(md, { async: false }) as string;
  const clean = DOMPurify.sanitize(raw, { FORBID_TAGS: ["style", "img", "iframe", "form"], FORBID_ATTR: ["style"] });
  if (!clean.includes("<li")) return clean;
  const t = document.createElement("template");
  t.innerHTML = clean;
  markBoldItems(t.content);
  return t.innerHTML;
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
 * 슬라이드를 놓을 자리(본문 글자 위치). 구간 안의 소제목(###) 바로 아래 자리 가운데, 글 길이로 어림한 시각이
 * 슬라이드가 화면에 나온 시각과 가장 가까운 곳을 고른다. 노트는 강의 순서대로 쓰이므로 글 위치 ≈ 시간이다.
 * 소제목이 없으면 맨 앞.
 */
export function slideAt(body: string, startSec: number, endSec: number, slideSec: number) {
  // 소제목 줄 바로 다음(소제목 → 슬라이드 → 내용이 한 묶음으로 보이게)
  const marks: number[] = [];
  for (const m of body.matchAll(/^###\s[^\n]*\n?/gm)) marks.push(m.index! + m[0].length);
  if (!marks.length || !(endSec > startSec)) return 0;
  if (!/^###\s/.test(body)) marks.unshift(0);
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
  (m.kind === "slide" ? `slide:${m.page}:${m.startSec}` : `${m.kind}:${m.url}`) + (m.cid ? `:${m.cid}` : "");
/** 복사해 넣은 그림에 붙이는 이름 (원본과 구별) */
export const newCid = () => Math.random().toString(36).slice(2, 10);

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

/** 답의 [1] 을 누를 수 있는 번호로 바꾼다. 코드 안의 a[1] 같은 글자는 건드리지 않는다 */
export function withRefs(md: string, cites: { ref: number }[]) {
  const known = new Set(cites.map((c) => c.ref));
  const root = document.createElement("div");
  root.innerHTML = html(md);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const t of texts) {
    if (t.parentElement?.closest("code, pre") || !/\[\d+\]/.test(t.data)) continue;
    const parts = t.data.split(/\[(\d+)\]/);
    t.replaceWith(
      ...parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (!known.has(Number(p))) return `[${p}]`;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "qa__ref";
        b.dataset.ref = p;
        b.textContent = p;
        b.setAttribute("aria-label", `근거 ${p}번 노트 열기`);
        return b;
      }),
    );
  }
  return root.innerHTML;
}


/** LLM 이 쓴 **굵게** 가 괄호·한글 바로 앞뒤에서 깨지지 않게 미리 <strong> 으로 바꾼다 */
export const boldFix = (md: string) =>
  md
    .split("\n")
    .map((line) => {
      // AI 가 굵게를 겹쳐 쓴 줄(**A **B****)은 처음과 마지막 ** 만 남긴다
      let l = line.replace(/\*{4,}/g, "**");
      const marks = l.match(/\*\*/g)?.length ?? 0;
      if (marks > 2 && marks % 2 === 1) {
        const first = l.indexOf("**");
        const last = l.lastIndexOf("**");
        l = l.slice(0, first + 2) + l.slice(first + 2, last).replace(/\*\*/g, "") + l.slice(last);
      }
      return l.replace(/\*\*([^*\n]{1,200}?)\*\*/g, "<strong>$1</strong>");
    })
    .join("\n");
