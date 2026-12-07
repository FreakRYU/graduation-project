// 노트 고치기: 제목·글은 그 자리에서 바로 고치고, 슬라이드·그림·사진은 끌어다 옮긴다.
// 글은 화면에 보이는 모양 그대로 고치고(contentEditable), 저장할 때 고친 칸만 마크다운으로 바꾼다.
// 손대지 않은 칸은 원래 마크다운을 그대로 둬서 저장만 해도 글이 바뀌는 일이 없게 한다.
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type MouseEvent } from "react";
import type { Note, NoteMedia, NoteSection } from "./bridge";
import { Icon } from "./Home";
import { clock, dropHead, html, mediaLabel, mediaOf } from "./noteParts";

const td = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced", emDelimiter: "*" });
td.use(gfm);
const toMd = (h: string) => td.turndown(h).replace(/\n{3,}/g, "\n\n").trim();

const PHOTO_MAX = 1600; // 넣은 사진은 긴 변을 이만큼으로 줄여 노트 파일이 너무 커지지 않게 한다
const PHOTO_MB = 20;

type Draft = {
  key: string;
  ord: number;
  title: string;
  startSec: number;
  endSec: number;
  head: string; // 원래 본문 맨 앞 머리줄(있으면)
  body: string; // 원래 본문(머리줄 뺀 마크다운)
  media: NoteMedia[];
};

const headOf = (md: string) => md.match(/^\s*#{1,3} [^\n]*\n+/)?.[0] ?? "";

function draftOf(n: Note): { summary: Draft; sections: Draft[] } {
  const d = (s: NoteSection): Draft => ({
    key: `s${s.ord}`,
    ord: s.ord,
    title: s.title,
    startSec: s.startSec,
    endSec: s.endSec,
    head: headOf(s.markdown),
    body: dropHead(s.markdown),
    media: mediaOf(s),
  });
  return {
    summary: { key: "summary", ord: -1, title: "요약", startSec: 0, endSec: 0, head: headOf(n.summaryMd), body: dropHead(n.summaryMd), media: [] },
    sections: n.sections.map(d),
  };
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
function Rich({ md, label, onInput }: { md: string; label: string; onInput: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = html(md);
    // 처음 한 번만 채운다
  }, []);
  // 웹·워드에서 붙여 넣은 글꼴·색은 버리고 글자만
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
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
      onInput={() => onInput(ref.current?.innerHTML ?? "")}
      onPaste={onPaste}
      onDrop={(e) => e.preventDefault()}
    />
  );
}

/** 글 꾸미기 단추. 누를 때 글 칸의 선택이 풀리지 않게 mousedown 에서 처리한다 */
function Tools() {
  const run = (cmd: string, arg?: string) => (e: MouseEvent) => {
    e.preventDefault();
    document.execCommand(cmd, false, arg);
    // execCommand 는 input 이벤트를 내므로 바뀐 내용은 Rich 가 알아서 알린다
  };
  return (
    <div className="nedit__tools" role="toolbar" aria-label="글 꾸미기">
      <button type="button" onMouseDown={run("bold")} title="굵게 (Ctrl+B)">
        <b>굵게</b>
      </button>
      <button type="button" onMouseDown={run("formatBlock", "h3")}>소제목</button>
      <button type="button" onMouseDown={run("formatBlock", "p")}>본문</button>
      <button type="button" onMouseDown={run("insertUnorderedList")}>• 목록</button>
      <button type="button" onMouseDown={run("insertOrderedList")}>1. 번호</button>
      <button type="button" onMouseDown={run("undo")} title="되돌리기 (Ctrl+Z)">되돌리기</button>
    </div>
  );
}

type Drag = { from: number; i: number } | null;
type Spot = { sec: number; at: number } | null;

export function NoteEditor({
  note,
  onCancel,
  onSave,
  onDirty,
}: {
  note: Note;
  onCancel: () => void;
  onSave: (n: Note) => Promise<string | null>;
  onDirty: (dirty: boolean) => void;
}) {
  const [d, setD] = useState(() => draftOf(note));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const drag = useRef<Drag>(null);
  const [spot, setSpot] = useState<Spot>(null);
  const pick = useRef<HTMLInputElement>(null);
  const pickFor = useRef(0);
  const htmls = useRef<Record<string, string>>({}); // 고친 글 칸의 지금 HTML (칸 key 별)

  useEffect(() => onDirty(dirty), [dirty, onDirty]);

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
  const bodyOf = (x: Draft) => (x.key in htmls.current ? toMd(htmls.current[x.key]) : x.body);

  /** 그림 하나를 (sec, at) 자리로 옮기거나, 새 사진들을 그 자리에 넣는다 */
  const place = (sec: number, at: number, add?: NoteMedia[]) => {
    const moving = drag.current; // 상태 갱신은 나중에 돌므로 지금 값을 잡아 둔다
    setD((x) => {
      const secs = x.sections.map((s) => ({ ...s, media: [...s.media] }));
      if (add) secs[sec].media.splice(at, 0, ...add);
      else if (moving) {
        const { from, i } = moving;
        const [m] = secs[from].media.splice(i, 1);
        if (!m) return x;
        if (from === sec && i < at) at -= 1;
        secs[sec].media.splice(at, 0, m);
      }
      return { ...x, sections: secs };
    });
    touch();
  };

  const addFiles = async (sec: number, at: number, files: File[]) => {
    setErr("");
    const ok: NoteMedia[] = [];
    for (const f of files) {
      try {
        ok.push(await readPhoto(f));
      } catch (e) {
        setErr(String((e as Error).message));
      }
    }
    if (ok.length) place(sec, at, ok);
  };

  const remove = (sec: number, i: number) => {
    setD((x) => ({ ...x, sections: x.sections.map((s, k) => (k === sec ? { ...s, media: s.media.filter((_, j) => j !== i) } : s)) }));
    touch();
  };
  const nudge = (sec: number, i: number, by: -1 | 1) => {
    const j = i + by;
    setD((x) => ({
      ...x,
      sections: x.sections.map((s, k) => {
        if (k !== sec || j < 0 || j >= s.media.length) return s;
        const m = [...s.media];
        [m[i], m[j]] = [m[j], m[i]];
        return { ...s, media: m };
      }),
    }));
    touch();
  };

  // 끌어다 놓기: 그림 위에서는 그 그림 앞/뒤, 빈 곳에서는 맨 뒤
  const over = (sec: number, at: number) => (e: DragEvent) => {
    if (!drag.current && !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = drag.current ? "move" : "copy";
    let pos = at;
    if (at >= 0) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      pos = e.clientX > r.left + r.width / 2 ? at + 1 : at;
    } else pos = d.sections[sec].media.length;
    if (spot?.sec !== sec || spot.at !== pos) setSpot({ sec, at: pos });
  };
  const drop = (sec: number) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const at = spot?.sec === sec ? spot.at : d.sections[sec].media.length;
    setSpot(null);
    if (drag.current) place(sec, at);
    else {
      const files = imageFiles(e);
      if (files.length) void addFiles(sec, at, files);
    }
    drag.current = null;
  };

  const save = async () => {
    setBusy(true);
    setErr("");
    const sections: NoteSection[] = d.sections.map((s) => {
      const body = bodyOf(s);
      const head = s.head ? `## [${mmss(s.startSec)} ~ ${mmss(s.endSec)}] ${s.title.trim()}\n\n` : "";
      const slides = s.media.flatMap((m) => (m.kind === "slide" ? [{ page: m.page, startSec: m.startSec, endSec: m.endSec, imageUrl: m.url }] : []));
      return {
        ord: s.ord,
        title: s.title.trim() || "제목 없음",
        startSec: s.startSec,
        endSec: s.endSec,
        markdown: head + body,
        figureUrl: s.media.find((m) => m.kind === "figure")?.url ?? null,
        slides,
        media: s.media,
      };
    });
    const sum = bodyOf(d.summary);
    const out: Note = { summaryMd: d.summary.head + sum, figureMode: note.figureMode, sections };
    const e = await onSave(out);
    setBusy(false);
    if (e) setErr(e);
    else setDirty(false);
  };

  return (
    <div className="npaper nedit">
      <div className="nedit__bar">
        <Tools />
        <div className="nedit__acts">
          <button type="button" className="btn btn--line" onClick={onCancel} disabled={busy}>
            취소
          </button>
          <button type="button" className="btn" onClick={save} disabled={busy || !dirty}>
            {busy ? "저장하는 중…" : "저장"}
          </button>
        </div>
      </div>
      <p className="nedit__hint">
        글을 눌러 바로 고치세요. 슬라이드·그림은 끌어서 다른 자리나 다른 섹션으로 옮기고, 컴퓨터의 사진을 끌어다 놓으면 그 자리에 들어가요.
      </p>
      {err && (
        <p className="nview__err" role="alert">
          {err}
        </p>
      )}

      {(note.summaryMd || d.summary.body) && (
        <section id="n-summary" className="nsec nsec--summary">
          <h2>요약</h2>
          <Rich md={d.summary.body} label="요약 고치기" onInput={(h) => setHtml("summary", h)} />
        </section>
      )}

      {d.sections.map((s, k) => (
        <section key={s.key} id={`n-${s.ord}`} className="nsec">
          <p className="nsec__time">
            {clock(s.startSec)} – {clock(s.endSec)}
          </p>
          <input
            className="nedit__title"
            value={s.title}
            aria-label={`${clock(s.startSec)} 섹션 제목`}
            onChange={(e) => setSec(k, { title: e.target.value })}
          />
          <div
            className={`nedit__media${spot?.sec === k ? " is-over" : ""}${s.media.length ? "" : " is-empty"}`}
            onDragOver={over(k, -1)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setSpot(null);
            }}
            onDrop={drop(k)}
          >
            {s.media.map((m, i) => (
              <div
                key={`${m.url.slice(-40)}-${i}`}
                className={`nedit__tile${spot?.sec === k && spot.at === i ? " is-before" : ""}${
                  spot?.sec === k && spot.at === i + 1 && i === s.media.length - 1 ? " is-after" : ""
                }`}
                draggable
                onDragStart={(e) => {
                  drag.current = { from: k, i };
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", mediaLabel(m, s.title));
                }}
                onDragEnd={() => {
                  drag.current = null;
                  setSpot(null);
                }}
                onDragOver={over(k, i)}
                onDrop={drop(k)}
              >
                <img src={m.url} alt={mediaLabel(m, s.title)} draggable={false} />
                <span className="nslide__tag">{m.kind === "slide" ? `${m.page}쪽` : m.kind === "figure" ? "그림" : "사진"}</span>
                <div className="nedit__tileacts">
                  <button type="button" aria-label={`${mediaLabel(m, s.title)} 앞으로`} disabled={i === 0} onClick={() => nudge(k, i, -1)}>
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label={`${mediaLabel(m, s.title)} 뒤로`}
                    disabled={i === s.media.length - 1}
                    onClick={() => nudge(k, i, 1)}
                  >
                    ›
                  </button>
                  <button type="button" aria-label={`${mediaLabel(m, s.title)} 빼기`} onClick={() => remove(k, i)}>
                    <Icon name="close" />
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              className="nedit__add"
              onClick={() => {
                pickFor.current = k;
                pick.current?.click();
              }}
            >
              <Icon name="plus" />
              {s.media.length ? "사진 넣기" : "사진을 끌어다 놓거나 눌러서 넣기"}
            </button>
          </div>
          <Rich md={s.body} label={`${s.title} 본문 고치기`} onInput={(h) => setHtml(s.key, h)} />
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
          if (files.length) void addFiles(k, d.sections[k].media.length, files);
        }}
      />
    </div>
  );
}
