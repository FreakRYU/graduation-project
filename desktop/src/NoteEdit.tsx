// 노트 고치기: 제목·글은 그 자리에서 바로 고치고, 슬라이드·그림·사진은 끌어서 글 사이 아무 자리에나 옮긴다.
// 글은 화면에 보이는 모양 그대로 고치고(contentEditable), 저장할 때 고친 칸만 마크다운으로 바꾼다.
// 손대지 않은 칸은 원래 마크다운을 그대로 둬서 저장만 해도 글이 바뀌는 일이 없게 한다.
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type MouseEvent } from "react";
import type { Note, NoteMedia, NoteSection } from "./bridge";
import { Icon } from "./Home";
import { clock, dropHead, html, markBoldItems, mediaLabel, mediaOf, newCid, piecesOf } from "./noteParts";
import { ExtraPdfs } from "./ExtraPdfs";

const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*" });
td.use(gfm);
// 수식은 화면에서 MathML 로 보이지만 저장할 땐 원래 LaTeX($…$) 로 돌린다
td.addRule("math", {
  filter: (node) => node instanceof HTMLElement && node.classList.contains("nmath"),
  replacement: (_c, node) => {
    const el = node as HTMLElement;
    const tex = el.dataset.tex ?? "";
    return el.dataset.display === "1" ? "\n\n$$\n" + tex + "\n$$\n\n" : "$" + tex + "$";
  },
});
const toMd = (h: string) => td.turndown(h).replace(/\n{3,}/g, "\n\n").trim();

const PHOTO_MAX = 1600; // 넣은 사진은 긴 변을 이만큼으로 줄여 노트 파일이 너무 커지지 않게 한다
const PHOTO_MB = 20;

/** 섹션 본문은 글 조각과 그림 묶음이 번갈아 온다. 맨 앞은 늘 그림 묶음(비어 있어도) */
type Part = { t: "text"; key: string; md: string } | { t: "media"; key: string; items: NoteMedia[] };

type Draft = {
  key: string;
  ord: number;
  title: string;
  startSec: number;
  endSec: number;
  head: string; // 원래 본문 맨 앞 머리줄(있으면)
  parts: Part[];
};

const headOf = (md: string) => md.match(/^\s*(?:#{1,2} [^\n]*|### \[[^\n]*)\n+/)?.[0] ?? "";

let seq = 0;
const newKey = (p: string) => `${p}${++seq}`;

/** 글을 ### 소제목마다 나눈다 (소제목 앞 글이 있으면 그것이 첫 조각) */
function byHeading(md: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let code = false;
  for (const line of md.split("\n")) {
    if (line.trimStart().startsWith("```")) code = !code;
    if (!code && /^###\s/.test(line) && cur.join("").trim()) {
      out.push(cur.join("\n").trim());
      cur = [];
    }
    cur.push(line);
  }
  if (cur.join("").trim()) out.push(cur.join("\n").trim());
  return out;
}

function draftOf(n: Note): { summary: { head: string; md: string }; sections: Draft[] } {
  const d = (s: NoteSection): Draft => {
    // 소제목마다 글 칸을 따로 두어, 화면에서 소제목 → 그림 → 내용을 한 묶음(점선 상자)으로 보인다
    const parts: Part[] = piecesOf(dropHead(s.markdown), mediaOf(s)).flatMap((p): Part[] =>
      p.kind === "media"
        ? [{ t: "media", key: newKey("m"), items: p.items.map(({ at: _at, ...m }) => m as NoteMedia) }]
        : byHeading(p.md).map((md) => ({ t: "text", key: newKey("t"), md })),
    );
    if (parts[0]?.t !== "media") parts.unshift({ t: "media", key: newKey("m"), items: [] });
    if (parts.at(-1)?.t !== "text") parts.push({ t: "text", key: newKey("t"), md: "" });
    return { key: `s${s.ord}`, ord: s.ord, title: s.title, startSec: s.startSec, endSec: s.endSec, head: headOf(s.markdown), parts };
  };
  return { summary: { head: headOf(n.summaryMd), md: dropHead(n.summaryMd) }, sections: n.sections.map(d) };
}

/** 글 칸의 HTML 을 맨 위 단락 경계에서 둘로 나눈다 */
function splitHtml(h: string, at: number): [string, string] {
  const box = document.createElement("div");
  box.innerHTML = h;
  const kids = [...box.childNodes].filter((n) => n.nodeType === 1 || (n.textContent ?? "").trim());
  const wrap = (ns: Node[]) => {
    const b = document.createElement("div");
    ns.forEach((x) => b.appendChild(x.cloneNode(true)));
    return b.innerHTML;
  };
  return [wrap(kids.slice(0, at)), wrap(kids.slice(at))];
}

const mmss = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** 사진 파일 → 줄인 data URL */
async function readPhoto(file: File): Promise<NoteMedia> {
  if (file.size > PHOTO_MB * 1024 * 1024) throw new Error(`${file.name}: ${PHOTO_MB}MB보다 큰 사진은 넣을 수 없어요.`);
  // 화면 보안 규칙(CSP)이 blob: 그림을 막으므로 data: 로 읽는다
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(file);
  }).catch(() => "");
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; // 투명한 PNG 를 JPEG 로 줄여도 검게 되지 않게
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { kind: "photo", url: c.toDataURL("image/jpeg", 0.86), name: file.name.replace(/\.[^.]+$/, "") };
  } catch {
    throw new Error(`${file.name}: 열 수 없는 사진이에요.`);
  }
}

const imageFiles = (e: DragEvent) => [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));

/** 고칠 수 있는 글 칸. 화면은 React 가 다시 그리지 않고(커서가 튀지 않게), 바뀐 HTML 만 알린다 */
/** 커서가 있는 맨 위 단락 바로 뒤 자리(splitHtml 과 같은 단락 셈). 커서가 칸 밖이면 맨 뒤 */
function caretBlock(box: HTMLElement) {
  const kids = [...box.childNodes].filter((n) => n.nodeType === 1 || (n.textContent ?? "").trim());
  let n: Node | null = window.getSelection()?.anchorNode ?? null;
  while (n && n.parentNode !== box) n = n.parentNode;
  const i = n ? kids.indexOf(n as ChildNode) : -1;
  return i < 0 ? kids.length : i + 1;
}

function Rich({
  md,
  label,
  onInput,
  onPasteMedia,
}: {
  md: string;
  label: string;
  onInput: (html: string) => void;
  /** 복사해 둔 슬라이드를 붙여 넣을 차례면 그 자리(단락 번호)로 넣고 true */
  onPasteMedia?: (text: string, at: number) => boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.innerHTML = html(md);
      // 수식은 통째로 하나로 다룬다(안을 고치면 LaTeX 와 어긋난다). 고치려면 지우고 $…$ 로 다시 쓴다
      ref.current.querySelectorAll<HTMLElement>(".nmath").forEach((e) => (e.contentEditable = "false"));
    }
    // 처음 한 번만 채운다
  }, []);
  // 웹·워드에서 붙여 넣은 글꼴·색은 버리고 글자만
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    if (ref.current && onPasteMedia?.(text, caretBlock(ref.current))) return;
    document.execCommand("insertText", false, text);
  };
  return (
    <div
      ref={ref}
      className="prose nedit__text"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      spellCheck={false}
      onInput={() => {
        if (ref.current) markBoldItems(ref.current); // 굵게 바꾼 목록 줄은 기호도 바로 굵게
        onInput(ref.current?.innerHTML ?? "");
      }}
      onPaste={onPaste}
      onDrop={(e) => e.preventDefault()}
    />
  );
}

/** 커서가 있는 줄을 소제목(h3)으로 바꾼다. 목록 줄이면 목록을 그 앞뒤로 나누고 소제목을 목록 밖으로 꺼낸다.
 *  (브라우저의 formatBlock 은 목록 줄에서 빈 소제목만 만들고 글은 목록에 남긴다) 바꾼 소제목 글을 돌려준다 */
function makeHead(): string | null {
  const a = window.getSelection()?.anchorNode;
  let el = a instanceof Element ? a : (a?.parentElement ?? null);
  const box = el?.closest<HTMLElement>(".nedit__text");
  if (!el || !box || !a) return null;
  const done = (h: Element) => {
    const rg = document.createRange();
    rg.selectNodeContents(h);
    rg.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(rg);
    // 이미 소제목이어도 알린다: 손대지 않은 칸도 고친 칸이 되어야 상자를 나눌 수 있다
    box.dispatchEvent(new Event("input", { bubbles: true }));
    return (h.textContent ?? "").trim();
  };
  // 칸 바로 밑의 낱글(단락으로 안 감싼 글·굵게 등): <br>·블록 사이의 한 줄을 소제목으로 감싼다
  let top: Node = a;
  while (top.parentNode && top.parentNode !== box) top = top.parentNode;
  const inline = (n: Node | null) =>
    !!n && (n.nodeType === 3 || (n instanceof Element && !/^(P|H[1-6]|UL|OL|LI|DIV|BLOCKQUOTE|PRE|TABLE|HR|BR)$/.test(n.tagName)));
  if (top.parentNode === box && inline(top)) {
    let first: Node = top;
    while (inline(first.previousSibling)) first = first.previousSibling!;
    let last: Node = top;
    while (inline(last.nextSibling)) last = last.nextSibling!;
    const h3 = document.createElement("h3");
    box.insertBefore(h3, first);
    for (let n: Node | null = first; n; ) {
      const next: Node | null = n === last ? null : n.nextSibling;
      h3.appendChild(n);
      n = next;
    }
    if (h3.nextSibling instanceof Element && h3.nextSibling.tagName === "BR") h3.nextSibling.remove();
    h3.textContent = (h3.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!h3.textContent) {
      h3.remove();
      return null;
    }
    return done(h3);
  }
  if (el === box) return null;
  const li = el.closest("li");
  let line: Element;
  if (li && box.contains(li)) line = li;
  else {
    while (el.parentElement && el.parentElement !== box) el = el.parentElement;
    line = el;
  }
  if (line.tagName === "H3") return done(line);
  const bare = line.cloneNode(true) as Element;
  bare.querySelectorAll("ul,ol").forEach((x) => x.remove());
  const text = (bare.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const h3 = document.createElement("h3");
  h3.textContent = text;
  if (line.tagName === "LI") {
    let top: Element = line;
    while (top.parentElement && top.parentElement !== box) top = top.parentElement;
    const part = (start: boolean) => {
      const rg = document.createRange();
      if (start) {
        rg.setStart(top, 0);
        rg.setEndBefore(line);
      } else {
        rg.setStartAfter(line);
        rg.setEnd(top, top.childNodes.length);
      }
      const w = top.cloneNode(false) as Element;
      w.appendChild(rg.cloneContents());
      return w.querySelector("li") && (w.textContent ?? "").trim() ? w : null;
    };
    const before = part(true);
    const after = part(false);
    // 그 줄 밑에 달린 하위 목록은 소제목 바로 밑의 목록이 된다
    const subs = [...line.children].filter((x) => x.tagName === "UL" || x.tagName === "OL").map((x) => x.cloneNode(true) as Element);
    top.replaceWith(...[before, h3, ...subs, after].filter((x): x is Element => !!x));
  } else line.replaceWith(h3);
  const rg = document.createRange();
  rg.selectNodeContents(h3);
  rg.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(rg);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  return text;
}

/** 글 꾸미기 단추. 누를 때 글 칸의 선택이 풀리지 않게 mousedown 에서 처리한다 */
function Tools({ onBlock }: { onBlock: (headText: string | null) => void }) {
  const run = (cmd: string, arg?: string) => (e: MouseEvent) => {
    e.preventDefault();
    document.execCommand(cmd, false, arg);
    // execCommand 는 input 이벤트를 내므로 바뀐 내용은 Rich 가 알아서 알린다.
    // 소제목·본문으로 바꾸면 점선 상자를 그 자리에서 다시 나눈다(소제목마다 상자 하나)
    if (cmd === "formatBlock") {
      let n: Node | null = window.getSelection()?.anchorNode ?? null;
      while (n && !(n instanceof HTMLElement && /^H3$/.test(n.tagName)) && !(n instanceof HTMLElement && n.classList.contains("nedit__text"))) n = n.parentNode;
      onBlock(n instanceof HTMLElement && n.tagName === "H3" ? (n.textContent ?? "") : null);
    }
  };
  return (
    <div className="nedit__tools" role="toolbar" aria-label="글 꾸미기">
      <button type="button" onMouseDown={run("bold")} title="굵게 (Ctrl+B)">
        <b>굵게</b>
      </button>
      <button
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          const t = makeHead();
          if (t !== null) onBlock(t);
        }}
      >
        소제목
      </button>
      <button type="button" onMouseDown={run("formatBlock", "p")}>본문</button>
      <button type="button" onMouseDown={run("insertUnorderedList")}>• 목록</button>
      <button type="button" onMouseDown={run("insertOrderedList")}>1. 번호</button>
      <button type="button" onMouseDown={run("undo")} title="되돌리기 (Ctrl+Z)">되돌리기</button>
    </div>
  );
}

/** 끌고 있는 그림: 섹션 k, 조각 j, 묶음 안 i 번째 */
type Drag = { k: number; j: number; i: number } | null;
/** 놓일 자리: 그림 묶음 안 at 번째 앞, 또는 글 조각의 block 번째 단락 앞(y 는 표시선 위치) */
type Spot = { k: number; j: number; at: number; y?: number } | null;

export function NoteEditor({
  note,
  lectureId,
  onCancel,
  onSave,
  onDirty,
}: {
  note: Note;
  lectureId: string;
  onCancel: () => void;
  onSave: (n: Note) => Promise<string | null>;
  onDirty: (dirty: boolean) => void;
}) {
  const [d, setD] = useState(() => draftOf(note));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const drag = useRef<Drag>(null);
  const ext = useRef<NoteMedia | null>(null); // 오른쪽 PDF 칸에서 끌어 오는 쪽 그림
  const [spot, setSpot] = useState<Spot>(null);
  const pick = useRef<HTMLInputElement>(null);
  const pickFor = useRef(0);
  const htmls = useRef<Record<string, string>>({}); // 고친 글 칸의 지금 HTML (칸 key 별)
  // 슬라이드 복사: 누르면 고르고(picked), Ctrl+C·복사 단추로 담아 두었다가(copied) 글 칸이나 고른 슬라이드 뒤에 Ctrl+V
  const [picked, setPicked] = useState<{ k: number; j: number; i: number } | null>(null);
  const copied = useRef<{ m: NoteMedia; mark: string } | null>(null);
  const [tip, setTip] = useState("");

  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  // 끄는 동안 화면 위·아래 가장자리에 가까이 가면 그쪽으로 저절로 넘긴다 (슬라이드가 커서 끌 거리가 길다)
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let el: HTMLElement | null = root.current?.parentElement ?? null;
    while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement;
    let y = -1;
    let until = 0; // 끄는 중이면 dragover 가 계속 온다. 끊기면 멈춘다
    const over = (e: globalThis.DragEvent) => {
      y = e.clientY;
      until = Date.now() + 250;
    };
    const stop = () => {
      until = 0;
    };
    const tick = () => {
      if (Date.now() > until) return;
      const { top, bottom } = el ? el.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const zone = 120;
      const d = y < top + zone ? y - (top + zone) : y > bottom - zone ? y - (bottom - zone) : 0;
      if (!d) return;
      const step = Math.sign(d) * Math.min(20, 3 + Math.abs(d) * 0.16);
      if (el) el.scrollBy(0, step);
      else window.scrollBy(0, step);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragend", stop);
    document.addEventListener("drop", stop);
    const timer = window.setInterval(tick, 16);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragend", stop);
      document.removeEventListener("drop", stop);
      window.clearInterval(timer);
    };
  }, []);

  const touch = () => setDirty(true);
  const setSec = (k: number, p: Partial<Draft>) => {
    setD((x) => ({ ...x, sections: x.sections.map((s, i) => (i === k ? { ...s, ...p } : s)) }));
    touch();
  };
  // 글은 다시 그리지 않으므로 상태 대신 ref 에 둔다(화면은 그대로)
  const setHtml = (key: string, h: string) => {
    htmls.current[key] = h;
    touch();
  };
  const mdOf = (p: { key: string; md: string }) => (p.key in htmls.current ? toMd(htmls.current[p.key]) : p.md);
  const htmlOf = (p: { key: string; md: string }) => htmls.current[p.key] ?? html(p.md);
  /** 이 글 칸이 ### 소제목으로 시작하나 (소제목 묶음의 시작) */
  const isHead = (p: Part) =>
    p.t === "text" && (p.key in htmls.current ? /^\s*<h3[\s>]/i.test(htmls.current[p.key]) : /^###\s/.test(p.md.trimStart()));

  /** 빈 그림 묶음을 지우고, 이웃한 글 조각·그림 묶음을 합친다 */
  const tidy = (parts: Part[]): Part[] => {
    const out: Part[] = [];
    for (const p of parts) {
      const last = out.at(-1);
      if (p.t === "media" && !p.items.length && out.length) continue;
      if (p.t === "text" && last?.t === "text" && !isHead(p)) {
        const md = [mdOf(last), mdOf(p)].filter((x) => x.trim()).join("\n\n");
        delete htmls.current[last.key];
        delete htmls.current[p.key];
        out[out.length - 1] = { t: "text", key: newKey("t"), md };
      } else if (p.t === "media" && last?.t === "media") out[out.length - 1] = { ...last, items: [...last.items, ...p.items] };
      else out.push(p);
    }
    // 그림 묶음 사이의 빈 글 조각은 빼고 묶음을 합친다
    for (let j = out.length - 2; j > 0; j--) {
      const p = out[j];
      if (p.t === "text" && !mdOf(p).trim() && out[j - 1].t === "media" && out[j + 1].t === "media") {
        const a = out[j - 1] as Extract<Part, { t: "media" }>;
        const b = out[j + 1] as Extract<Part, { t: "media" }>;
        out.splice(j - 1, 3, { ...a, items: [...a.items, ...b.items] });
      }
    }
    if (out[0]?.t !== "media") out.unshift({ t: "media", key: newKey("m"), items: [] });
    if (out.at(-1)?.t !== "text") out.push({ t: "text", key: newKey("t"), md: "" });
    return out;
  };

  /** 그림을 (k, j, at) 자리로 옮기거나, 새 사진들을 그 자리에 넣는다. j 가 글 조각이면 at 번째 단락 앞에서 글을 나눈다 */
  const place = (k: number, j: number, at: number, add?: NoteMedia[]) => {
    const moving = drag.current; // 상태 갱신은 나중에 돌므로 지금 값을 잡아 둔다
    {
      const x = d;
      const secs = x.sections.map((s) => ({ ...s, parts: s.parts.map((p) => (p.t === "media" ? { ...p, items: [...p.items] } : p)) }));
      let items = add ?? [];
      if (!add && moving) {
        const src = secs[moving.k].parts[moving.j];
        if (src?.t !== "media") return;
        const [m] = src.items.splice(moving.i, 1);
        if (!m) return;
        if (moving.k === k && moving.j === j && moving.i < at) at -= 1;
        items = [m];
      }
      if (!items.length) return;
      const parts = secs[k].parts;
      const target = parts[j];
      if (target.t === "media") target.items.splice(at, 0, ...items);
      else {
        const [a, b] = splitHtml(htmlOf(target), at);
        delete htmls.current[target.key];
        parts.splice(
          j,
          1,
          { t: "text", key: newKey("t"), md: toMd(a) },
          { t: "media", key: newKey("m"), items },
          { t: "text", key: newKey("t"), md: toMd(b) },
        );
      }
      for (const i of new Set([k, moving?.k ?? k])) secs[i] = { ...secs[i], parts: tidy(secs[i].parts) };
      setD({ ...x, sections: secs });
    }
    touch();
  };

  const addFiles = async (k: number, j: number, at: number, files: File[]) => {
    setErr("");
    const ok: NoteMedia[] = [];
    for (const f of files) {
      try {
        ok.push(await readPhoto(f));
      } catch (e) {
        setErr(String((e as Error).message));
      }
    }
    if (ok.length) place(k, j, at, ok);
  };

  const editGroup = (k: number, j: number, fn: (items: NoteMedia[]) => NoteMedia[]) => {
    setD({
      ...d,
      sections: d.sections.map((s, i) =>
        i !== k ? s : { ...s, parts: tidy(s.parts.map((p, q) => (q === j && p.t === "media" ? { ...p, items: fn([...p.items]) } : p))) },
      ),
    });
    touch();
  };
  const remove = (k: number, j: number, i: number) => editGroup(k, j, (m) => m.filter((_, q) => q !== i));
  const nudge = (k: number, j: number, i: number, by: -1 | 1) =>
    editGroup(k, j, (m) => {
      const q = i + by;
      if (q >= 0 && q < m.length) [m[i], m[q]] = [m[q], m[i]];
      return m;
    });

  const copyMedia = (m: NoteMedia, label: string) => {
    const mark = `[다시노트 ${label}]`;
    copied.current = { m: { ...m }, mark };
    // 클립보드에 표시 글을 남겨, 그 뒤에 다른 글을 복사했으면 글 붙여 넣기로 돌아가게 한다
    navigator.clipboard?.writeText(mark).catch(() => undefined);
    setTip(`복사했어요: ${label}. 넣을 글 줄을 누르고 Ctrl+V 하세요.`);
  };
  const pasteMedia = (k: number, j: number, at: number, text?: string) => {
    const c = copied.current;
    if (!c || (text !== undefined && text.trim() !== c.mark)) return false;
    place(k, j, at, [{ ...c.m, cid: newCid() }]); // 원본과 구별해야 다시 열 때 겹친 슬라이드로 지워지지 않는다
    setPicked(null);
    setTip("붙여 넣었어요. 같은 슬라이드를 또 넣으려면 다른 자리에서 Ctrl+V 하세요.");
    return true;
  };

  const accepts = (e: DragEvent) => !!drag.current || !!ext.current || e.dataTransfer.types.includes("Files");
  // 그림 묶음 위: 그림의 위/아래 절반(그림은 노트 폭으로 한 줄에 하나), 빈 곳이면 맨 뒤
  const overGroup = (k: number, j: number, i: number, len: number) => (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = drag.current ? "move" : "copy";
    let at = len;
    if (i >= 0) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      // 넘겨 보기 묶음(여러 장)은 가로로 늘어서므로 좌우 절반, 한 장이면 위아래 절반
      at = len > 1 ? (e.clientX > r.left + r.width / 2 ? i + 1 : i) : e.clientY > r.top + r.height / 2 ? i + 1 : i;
    }
    if (spot?.k !== k || spot.j !== j || spot.at !== at) setSpot({ k, j, at });
  };
  // 글 위: 가장 가까운 단락 경계
  const overText = (k: number, j: number) => (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = drag.current ? "move" : "copy";
    const box = e.currentTarget as HTMLElement;
    const kids = [...(box.querySelector(".nedit__text")?.children ?? [])] as HTMLElement[];
    const top = box.getBoundingClientRect().top;
    let at = kids.length;
    for (let q = 0; q < kids.length; q++) {
      const r = kids[q].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        at = q;
        break;
      }
    }
    const y = !kids.length ? 0 : at < kids.length ? kids[at].getBoundingClientRect().top - top - 6 : kids.at(-1)!.getBoundingClientRect().bottom - top + 4;
    if (spot?.k !== k || spot.j !== j || spot.at !== at) setSpot({ k, j, at, y });
  };
  const dropAt = (k: number, j: number) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const at = spot?.k === k && spot.j === j ? spot.at : 0;
    setSpot(null);
    if (drag.current) place(k, j, at);
    else if (ext.current) {
      place(k, j, at, [{ ...ext.current }]);
      ext.current = null;
    } else {
      const files = imageFiles(e);
      if (files.length) void addFiles(k, j, at, files);
    }
    drag.current = null;
  };
  const leave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setSpot(null);
  };

  /** 화면 묶음: 소제목 글 칸에서 시작해 다음 소제목 앞까지(그 사이 그림 포함). 첫 소제목 앞은 머리 묶음 */
  const blocksOf = (parts: Part[]) => {
    const out: { key: string; head: boolean; parts: [Part, number][] }[] = [];
    parts.forEach((p, j) => {
      if (!out.length || isHead(p)) out.push({ key: p.key, head: isHead(p), parts: [] });
      out.at(-1)!.parts.push([p, j]);
    });
    return out;
  };

  /** 고친 글 칸 안에 소제목(h3)이 중간에 생겼으면 그 앞에서 칸을 나누고, 소제목이 아니게 된 칸은 앞 칸과 합친다 */
  const focusHead = useRef<string | null>(null);
  const resplit = (headText: string | null) => {
    const secs = d.sections.map((sec) => {
      let changed = false;
      const parts = sec.parts.flatMap((p): Part[] => {
        if (p.t !== "text") return [p];
        const box = document.createElement("div");
        box.innerHTML = htmlOf(p);
        const kids = [...box.childNodes].filter((n) => n.nodeType === 1 || (n.textContent ?? "").trim());
        const cuts = kids.flatMap((n, i) => (i > 0 && n instanceof HTMLElement && n.tagName === "H3" ? [i] : []));
        if (!cuts.length) return [p];
        changed = true;
        const html0 = htmlOf(p);
        delete htmls.current[p.key];
        return [0, ...cuts].map((from, q, all) => {
          const [, rest] = splitHtml(html0, from);
          const [chunk] = splitHtml(rest, (all[q + 1] ?? kids.length) - from);
          return { t: "text", key: newKey("t"), md: toMd(chunk) } as Part;
        });
      });
      const next = tidy(parts);
      if (!changed && next.length === sec.parts.length) return sec;
      return { ...sec, parts: next };
    });
    if (secs.every((x, i) => x === d.sections[i])) return;
    focusHead.current = headText;
    setD({ ...d, sections: secs });
  };
  // 나눈 뒤 새로 그려진 칸에서 방금 만든 소제목 끝으로 커서를 돌려 놓는다
  useEffect(() => {
    const t = focusHead.current;
    if (t === null) return;
    focusHead.current = null;
    const h = [...(root.current?.querySelectorAll<HTMLElement>(".nedit__text h3") ?? [])].find((e) => (e.textContent ?? "") === t);
    if (!h) return;
    const box = h.closest<HTMLElement>(".nedit__text");
    box?.focus();
    const r = document.createRange();
    r.selectNodeContents(h);
    r.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    h.scrollIntoView({ block: "nearest" });
  }, [d]);

  const save = async () => {
    setBusy(true);
    setErr("");
    const sections: NoteSection[] = d.sections.map((s) => {
      let body = "";
      const media: NoteMedia[] = [];
      for (const p of s.parts) {
        if (p.t === "text") {
          const md = mdOf(p).trim();
          if (md) body = body ? `${body}\n\n${md}` : md;
        } else for (const m of p.items) media.push({ ...m, at: body ? body.length + 2 : 0 });
      }
      for (const m of media) m.at = Math.min(m.at ?? 0, body.length);
      const head = s.head ? `## [${mmss(s.startSec)} ~ ${mmss(s.endSec)}] ${s.title.trim()}\n\n` : "";
      const slides = media.flatMap((m) => (m.kind === "slide" ? [{ page: m.page, startSec: m.startSec, endSec: m.endSec, imageUrl: m.url }] : []));
      return {
        ord: s.ord,
        title: s.title.trim() || "제목 없음",
        startSec: s.startSec,
        endSec: s.endSec,
        markdown: head + body,
        figureUrl: media.find((m) => m.kind === "figure")?.url ?? null,
        slides,
        media,
      };
    });
    const sum = mdOf({ key: "summary", md: d.summary.md });
    const out: Note = { summaryMd: d.summary.head + sum, figureMode: note.figureMode, sections };
    const e = await onSave(out);
    setBusy(false);
    if (e) setErr(e);
    else setDirty(false);
  };

  return (
    <div className="nedit-split">
    <div className="npaper nedit" ref={root}>
      <div className="nedit__bar">
        <Tools onBlock={resplit} />
        <div className="nedit__acts">
          <button type="button" className="btn btn--line" onClick={onCancel} disabled={busy}>
            취소
          </button>
          <button type="button" className="btn btn--main nedit__save" onClick={save} disabled={busy || !dirty}>
            {busy ? "저장하는 중…" : "저장"}
          </button>
        </div>
      </div>
      <p className="nedit__hint">
        글을 눌러 바로 고치세요. 슬라이드·그림은 끌어서 글 사이 원하는 자리나 다른 섹션에 놓을 수 있고, 눌러서 고른 뒤 Ctrl+C, 넣을 글 줄을 누르고 Ctrl+V 하면 같은 슬라이드를 하나 더 넣어요. 컴퓨터의 사진을 끌어다 놓으면 그 자리에 들어가요.
      </p>
      {tip && (
        <p className="nedit__tip" role="status">
          {tip}
        </p>
      )}
      {err && (
        <p className="nview__err" role="alert">
          {err}
        </p>
      )}

      {(note.summaryMd || d.summary.md) && (
        <section id="n-summary" className="nsec nsec--summary">
          <h2>요약</h2>
          <Rich md={d.summary.md} label="요약 고치기" onInput={(h) => setHtml("summary", h)} />
        </section>
      )}

      {d.sections.map((s, k) => (
        <section key={s.key} id={`n-${s.ord}`} className="nsec">
          <header className="nsec__head">
            <p className="nsec__time">
              {clock(s.startSec)} – {clock(s.endSec)}
            </p>
            <input
              className="nedit__title"
              value={s.title}
              aria-label={`${clock(s.startSec)} 섹션 제목`}
              onChange={(e) => setSec(k, { title: e.target.value })}
            />
          </header>
          {blocksOf(s.parts).map((b) => (
            <div key={b.key} className={b.head ? "nedit__block" : "nedit__lead"}>
              {b.parts.map(([p, j]) =>
                p.t === "text" ? (
                  <div key={p.key} className="nedit__textwrap" onDragOver={overText(k, j)} onDragLeave={leave} onDrop={dropAt(k, j)}>
                    <Rich
                      md={p.md}
                      label={`${s.title} 본문 고치기`}
                      onInput={(h) => setHtml(p.key, h)}
                      onPasteMedia={(text, at) => pasteMedia(k, j, at, text)}
                    />
                    {spot?.k === k && spot.j === j && <div className="nedit__line" style={{ top: spot.y ?? 0 }} aria-hidden="true" />}
                  </div>
                ) : (
                  <div
                    key={p.key}
                    className={`nedit__media${spot?.k === k && spot.j === j ? " is-over" : ""}${p.items.length ? "" : " is-empty"}${
                      p.items.length > 1 ? " is-gallery" : ""
                    }`}
                    data-count={p.items.length}
                    onDragOver={overGroup(k, j, -1, p.items.length)}
                    onDragLeave={leave}
                    onDrop={dropAt(k, j)}
                  >
                    {p.items.map((m, i) => (
                      <div
                        key={`${m.url.slice(-40)}-${i}`}
                        className={`nedit__tile${spot?.k === k && spot.j === j && spot.at === i ? " is-before" : ""}${
                          spot?.k === k && spot.j === j && spot.at === i + 1 && i === p.items.length - 1 ? " is-after" : ""
                        }${picked?.k === k && picked.j === j && picked.i === i ? " is-picked" : ""}`}
                        tabIndex={0}
                        aria-label={`${mediaLabel(m, s.title)} (눌러서 고르고 Ctrl+C 로 복사)`}
                        onClick={(e) => {
                          setPicked({ k, j, i });
                          (e.currentTarget as HTMLElement).focus();
                        }}
                        onBlur={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) setPicked((x) => (x?.k === k && x.j === j && x.i === i ? null : x));
                        }}
                        onKeyDown={(e) => {
                          if (!(e.ctrlKey || e.metaKey)) return;
                          const key = e.key.toLowerCase();
                          if (key === "c") {
                            e.preventDefault();
                            copyMedia(m, mediaLabel(m, s.title));
                          } else if (key === "v" && copied.current) {
                            e.preventDefault();
                            pasteMedia(k, j, i + 1);
                          }
                        }}
                        draggable
                        onDragStart={(e) => {
                          drag.current = { k, j, i };
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", mediaLabel(m, s.title));
                        }}
                        onDragEnd={() => {
                          drag.current = null;
                          setSpot(null);
                        }}
                        onDragOver={overGroup(k, j, i, p.items.length)}
                        onDrop={dropAt(k, j)}
                      >
                        <img src={m.url} alt={mediaLabel(m, s.title)} draggable={false} />
                        <span className="nslide__tag">{m.kind === "slide" ? `${m.page}쪽` : m.kind === "figure" ? "그림" : "사진"}</span>
                        <div className="nedit__tileacts">
                          <button type="button" aria-label={`${mediaLabel(m, s.title)} 앞으로`} disabled={i === 0} onClick={() => nudge(k, j, i, -1)}>
                            {p.items.length > 1 ? "←" : "↑"}
                          </button>
                          <button
                            type="button"
                            aria-label={`${mediaLabel(m, s.title)} 뒤로`}
                            disabled={i === p.items.length - 1}
                            onClick={() => nudge(k, j, i, 1)}
                          >
                            {p.items.length > 1 ? "→" : "↓"}
                          </button>
                          <button
                            type="button"
                            aria-label={`${mediaLabel(m, s.title)} 복사`}
                            title="복사 (Ctrl+C)"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyMedia(m, mediaLabel(m, s.title));
                            }}
                          >
                            <Icon name="copy" />
                          </button>
                          <button type="button" aria-label={`${mediaLabel(m, s.title)} 빼기`} onClick={() => remove(k, j, i)}>
                            <Icon name="close" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {j === 0 && (
                      <button
                        type="button"
                        className="nedit__add"
                        onClick={() => {
                          pickFor.current = k;
                          pick.current?.click();
                        }}
                      >
                        <Icon name="plus" />
                        {p.items.length ? "사진 넣기" : "사진을 끌어다 놓거나 눌러서 넣기"}
                      </button>
                    )}
                  </div>
                ),
              )}
            </div>
          ))}
        </section>
      ))}

      <input
        ref={pick}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          const k = pickFor.current;
          const first = d.sections[k].parts[0];
          if (files.length) void addFiles(k, 0, first.t === "media" ? first.items.length : 0, files);
        }}
      />
    </div>
    <ExtraPdfs
      lectureId={lectureId}
      onDrag={(m) => {
        ext.current = m;
        if (!m) setSpot(null);
      }}
    />
    </div>
  );
}
