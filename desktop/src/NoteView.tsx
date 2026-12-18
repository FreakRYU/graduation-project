// 다 만든 노트 보기: 왼쪽 목차, 오른쪽 종이(요약 → 시간대별 섹션, 섹션마다 그때 띄운 슬라이드와 그림).
// 받아쓴 글로 바꿔 볼 수 있고, 마크다운으로 저장한다.
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ModelStack } from "./AiBits";
import { desktop, type AskCite, type HeadTimes, type Note, type NoteMedia, type NoteSection } from "./bridge";
import { NoteEditor } from "./NoteEdit";
import { AskDock, ChatSide, SideSwitch, askKey, useNoteAsks } from "./NoteChat";
import { clock, dropHead, dropSlots, html, mediaKey, mediaLabel, mediaOf, moveMedia, piecesOf } from "./noteParts";
import type { Course } from "./courses";
import { duration, type Lecture } from "./lectures";
import { Icon, Modal } from "./Home";
import type { Setup } from "./setup";
import { NotionConnect } from "./steps/Links";

function Prose({ md, piece }: { md: string; piece?: number }) {
  const out = useMemo(() => html(md), [md]);
  // 노트 안 링크는 앱 안에서 열지 않고 브라우저로
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") || "";
    if (/^https?:\/\//.test(href)) desktop.openUrl(href);
  };
  return <div className="prose" data-piece={piece} onClick={onClick} dangerouslySetInnerHTML={{ __html: out }} />;
}

/** "12:34" · "1:02:03" · "754" → 초. 못 읽으면 null */
function parseClock(t: string): number | null {
  const p = t.trim().split(":").map((x) => x.trim());
  if (!p.length || p.some((x) => !/^\d+$/.test(x)) || p.length > 3) return null;
  return p.reduce((a, x) => a * 60 + Number(x), 0);
}

/** 소제목 시각 고르기: 직접 쓰거나 지금 듣는 곳으로 */
function HeadTimePicker({
  head,
  sec,
  auto,
  at,
  min,
  max,
  playSec,
  filled,
  onSave,
  onReset,
  onClose,
}: {
  head: string;
  sec: number;
  auto: boolean;
  at: { x: number; y: number };
  min: number;
  max: number;
  playSec: number | null;
  /** 오른쪽 받아쓴 글에서 누른 시각. 누를 때마다 n 이 바뀐다 */
  filled: { sec: number; n: number } | null;
  onSave: (sec: number) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [t, setT] = useState(clock(sec));
  useEffect(() => {
    if (filled) setT(clock(filled.sec));
  }, [filled?.n]);
  // 바깥을 누르면 닫는다. 받아쓴 글 칸은 예외: 거기서 누른 시각이 칸에 들어간다
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    document.body.classList.add("is-htpick");
    const down = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest(".htpick, .nside")) return;
      close.current();
    };
    document.addEventListener("pointerdown", down, true);
    return () => {
      document.body.classList.remove("is-htpick");
      document.removeEventListener("pointerdown", down, true);
    };
  }, []);
  const v = parseClock(t);
  const bad = v === null;
  const left = Math.min(at.x, window.innerWidth - 340);
  return createPortal(
    <>
      <div
        className="htpick"
        role="dialog"
        aria-label="소제목 시각 고르기"
        style={{ left, top: Math.min(at.y, window.innerHeight - 230) }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <p className="htpick__head">{head}</p>
        <p className="htpick__sub">
          이 소제목을 누르면 여기서부터 들어요. 구간은 {clock(min)} – {clock(max)}
          {auto ? " · 지금은 자동으로 짐작한 시각이에요" : ""}
        </p>
        {document.querySelector(".nside") && <p className="htpick__sub">오른쪽 받아쓴 글에서 시각을 누르면 그 시각이 들어가요.</p>}
        <div className="htpick__row">
          <input
            autoFocus
            value={t}
            aria-label="시각 (분:초)"
            placeholder="12:34"
            onChange={(e) => setT(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !bad && onSave(v!)}
          />
          {playSec !== null && (
            <button type="button" className="btn btn--line" onClick={() => setT(clock(playSec))}>
              지금 듣는 곳 ({clock(playSec)})
            </button>
          )}
        </div>
        {bad && <p className="htpick__err">분:초 모양으로 써 주세요. 예: 12:34</p>}
        <div className="htpick__acts">
          {!auto && (
            <button type="button" className="btn--text" onClick={onReset}>
              자동으로 되돌리기
            </button>
          )}
          <button type="button" className="btn btn--line" onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn" disabled={bad} onClick={() => onSave(v!)}>
            저장
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

/** 슬라이드·그림·사진. 한 장씩 노트 폭에 꽉 차게 */
function Media({
  items,
  title,
  onZoom,
  onDrag,
}: {
  items: NoteMedia[];
  title: string;
  onZoom: (src: string, alt: string) => void;
  /** 있으면 끌어서 글 사이로 옮길 수 있다 */
  onDrag?: (key: string | null) => void;
}) {
  const drag = (m: NoteMedia) =>
    onDrag
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/x-dasi-media", mediaKey(m));
            onDrag(mediaKey(m));
          },
          onDragEnd: () => onDrag(null),
          title: "끌어서 글 사이로 옮길 수 있어요",
        }
      : {};
  // 한 자리에 여러 장이면 한 장씩 넘겨 본다 (슬라이드와 내 필기를 같은 자리에 두고 바꿔 보기)
  if (items.length > 1) return <Gallery items={items} title={title} onZoom={onZoom} drag={drag} />;
  const runs: NoteMedia[][] = [];
  for (const m of items) {
    const last = runs.at(-1);
    if (m.kind === "slide" && last?.[0].kind === "slide") last.push(m);
    else runs.push([m]);
  }
  return (
    <>
      {runs.map((run, i) =>
        run[0].kind === "slide" ? (
          <div key={i} className="nslides">
            {run.map((x) =>
              x.kind === "slide" ? (
                <button
                  key={`${x.page}-${x.startSec}`}
                  type="button"
                  className="nslide"
                  {...drag(x)}
                  onClick={() => onZoom(x.url, `${x.page}쪽`)}
                  aria-label={`${x.page}쪽 슬라이드 크게 보기`}
                >
                  <img src={x.url} alt={`${x.page}쪽 슬라이드`} loading="lazy" draggable={false} />
                  <span className="nslide__tag">
                    {x.page}쪽 · {clock(x.startSec)}
                  </span>
                </button>
              ) : null,
            )}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            className="nfig"
            {...drag(run[0])}
            onClick={() => onZoom(run[0].url, mediaLabel(run[0], title))}
            aria-label={`${mediaLabel(run[0], title)} 크게 보기`}
          >
            <img src={run[0].url} alt={mediaLabel(run[0], title)} loading="lazy" draggable={false} />
          </button>
        ),
      )}
    </>
  );
}

/** 한 자리의 여러 그림: 한 장씩 보이고 오른쪽 아래 ‹ › 로 넘긴다 */
function Gallery({
  items,
  title,
  onZoom,
  drag,
}: {
  items: NoteMedia[];
  title: string;
  onZoom: (src: string, alt: string) => void;
  drag: (m: NoteMedia) => object;
}) {
  const [i, setI] = useState(0);
  const n = items.length;
  const at = Math.min(i, n - 1);
  const m = items[at];
  const label = m.kind === "slide" ? `${m.page}쪽` : mediaLabel(m, title);
  const go = (by: number) => setI((at + by + n) % n);
  return (
    <div
      className="ngal"
      role="group"
      aria-roledescription="넘겨 보기"
      aria-label={`${title} 그림 ${n}장`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") (e.preventDefault(), go(-1));
        if (e.key === "ArrowRight") (e.preventDefault(), go(1));
      }}
    >
      <button
        type="button"
        className={m.kind === "slide" ? "nslide" : "nfig"}
        {...drag(m)}
        onClick={() => onZoom(m.url, label)}
        aria-label={`${label} 크게 보기`}
      >
        <img src={m.url} alt={label} draggable={false} />
        <span className="nslide__tag">{m.kind === "slide" ? `${m.page}쪽 · ${clock(m.startSec)}` : label}</span>
      </button>
      <div className="ngal__nav">
        <button type="button" aria-label="앞 그림" onClick={() => go(-1)}>
          ‹
        </button>
        <span aria-live="polite">
          {at + 1} / {n}
        </span>
        <button type="button" aria-label="다음 그림" onClick={() => go(1)}>
          ›
        </button>
      </div>
    </div>
  );
}

function Zoom({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="nzoom"
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={onClose}
      aria-label={alt}
    >
      <img src={src} alt={alt} />
      <button type="button" className="icon-btn nzoom__close" aria-label="닫기" onClick={onClose}>
        <Icon name="close" />
      </button>
    </dialog>
  );
}

type Line = { lineNo: number; startSec: number; text: string };

/** 앱을 켠 직후 엔진이 켜지기 전에 연 노트는 받아쓴 글·슬라이드를 못 읽는다.
 *  엔진이 막 준비되면 값이 1씩 늘어서, 이 값을 쓰는 곳이 다시 읽는다 */
function useEngineEpoch() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let was: boolean | null = null;
    desktop.workerStatus().then((s) => {
      if (was === null) was = s.state === "ready";
    });
    return desktop.onWorker((s) => {
      const ready = s.state === "ready";
      if (ready && was === false) setN((x) => x + 1);
      was = ready;
    });
  }, []);
  return n;
}

/** 받아쓴 글. 샘플 노트에는 없다 */
function useTranscript(id: string, skip: boolean, epoch: number) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (skip) return;
    let alive = true;
    setErr("");
    desktop.getTranscript(id).then(async (r) => {
      if (!alive) return;
      if (Array.isArray(r)) return setLines(r);
      const st = await desktop.workerStatus().catch(() => null);
      if (!alive) return;
      setErr(st && st.state !== "ready" ? "노트 엔진을 켜는 중이에요. 켜지면 바로 보여 드려요." : r?.error || "받아쓴 글을 불러오지 못했어요.");
    });
    return () => {
      alive = false;
    };
  }, [id, skip, epoch]);
  return { lines, err };
}

function Transcript({ lines, err }: { lines: Line[] | null; err: string }) {
  if (err) return <p className="nview__err">{err}</p>;
  if (!lines) return <p className="nview__wait">받아쓴 글을 불러오는 중…</p>;
  return (
    <ol className="tlines">
      {lines.map((l) => (
        <li key={l.lineNo}>
          <time>{clock(l.startSec)}</time>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * 넓은 화면에서 노트 오른쪽에 붙는 받아쓴 글. 읽고 있는 섹션의 말을 표시하고 그 자리로 따라간다.
 * 시각을 누르면 노트에서 그 시각의 섹션으로 간다.
 */
function TranscriptSide({
  lines,
  err,
  range,
  onPick,
  onHide,
  playSec,
  switcher,
}: {
  lines: Line[] | null;
  err: string;
  range: [number, number] | null;
  onPick: (sec: number) => void;
  onHide: () => void;
  /** 녹음을 듣는 중이면 지금 시각. 그 말을 표시하고 따라간다 */
  playSec: number | null;
  /** 넓은 화면: 닫기 대신 받아쓴 글 ⇄ 챗봇 스위치 */
  switcher?: ReactNode;
}) {
  const [q, setQ] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const hover = useRef(false);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return !lines ? [] : k ? lines.filter((l) => l.text.toLowerCase().includes(k)) : lines;
  }, [lines, q]);
  const inRange = (l: Line) => !!range && l.startSec >= range[0] - 0.5 && l.startSec < range[1];
  const saying = useMemo(() => {
    if (playSec === null || !lines?.length) return -1;
    let k = -1;
    for (const l of lines) if (l.startSec <= playSec + 0.2) k = l.lineNo;
    return k;
  }, [playSec, lines]);
  useEffect(() => {
    if (saying < 0 || hover.current || q.trim()) return;
    const box = list.current;
    const el = box?.querySelector<HTMLElement>("li.is-say");
    if (box && el) box.scrollTo({ top: el.offsetTop - box.offsetTop - box.clientHeight / 3, behavior: "smooth" });
  }, [saying, q]);

  // 노트를 읽는 대로 따라간다. 사용자가 패널을 보고 있거나 찾는 중이면 그대로 둔다
  useEffect(() => {
    if (!range || hover.current || q.trim() || playSec !== null) return;
    const box = list.current;
    const first = box?.querySelector<HTMLElement>("li.is-now");
    if (box && first) box.scrollTo({ top: first.offsetTop - box.offsetTop - 8, behavior: "smooth" });
  }, [range?.[0], q, !!lines]);

  return (
    <aside className="nside" aria-label="받아쓴 글" onMouseEnter={() => (hover.current = true)} onMouseLeave={() => (hover.current = false)}>
      <header className="nside__head">
        <h2>받아쓴 글</h2>
        {switcher ?? (
          <button type="button" className="icon-btn" aria-label="받아쓴 글 닫기" title="닫기" onClick={onHide}>
            <Icon name="close" />
          </button>
        )}
      </header>
      <p className="nside__hint">시각을 누르면 노트의 그 부분으로 가요.</p>
      {lines && (
        <input className="nside__find" type="search" value={q} placeholder="받아쓴 글에서 찾기" onChange={(e) => setQ(e.target.value)} />
      )}
      {err ? (
        <p className="nside__msg">{err}</p>
      ) : !lines ? (
        <p className="nside__msg">불러오는 중…</p>
      ) : !shown.length ? (
        <p className="nside__msg">{q.trim() ? "찾는 말이 없어요." : "받아쓴 글이 비어 있어요."}</p>
      ) : (
        <ol className="nside__list" ref={list}>
          {shown.map((l) => (
            <li key={l.lineNo} className={[inRange(l) ? "is-now" : "", l.lineNo === saying ? "is-say" : ""].join(" ").trim() || undefined}>
              <button type="button" onClick={() => onPick(l.startSec)}>
                <time>{clock(l.startSec)}</time>
                <span>{l.text}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

const RATES = [1, 1.25, 1.5, 1.75, 2, 0.75];

/** 녹음 듣기. 노트 아래에 붙어 있고, 섹션 시각이나 받아쓴 글을 누르면 그 자리부터 들려준다 */
function Player({
  id,
  audio,
  total,
  onTime,
  docked,
}: {
  id: string;
  audio: React.RefObject<HTMLAudioElement | null>;
  total?: number;
  onTime: (sec: number | null) => void;
  /** 오른쪽 칸에 붙여 둔 작은 모양 */
  docked?: boolean;
}) {
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(total ?? 0);
  const [on, setOn] = useState(false);
  const [rate, setRate] = useState(() => Number(localStorage.getItem("dasi-rate")) || 1);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
    localStorage.setItem("dasi-rate", String(rate));
  }, [rate, audio]);
  useEffect(() => () => onTime(null), [onTime]);
  const a = () => audio.current;
  const toggle = () => {
    const el = a();
    if (!el) return;
    if (el.paused) void el.play().catch(() => setBad(true));
    else el.pause();
  };
  const skip = (by: number) => {
    const el = a();
    if (el) el.currentTime = Math.max(0, Math.min(dur || el.duration || 0, el.currentTime + by));
  };
  // 스페이스로 재생·멈춤 (글을 고치거나 입력하는 중이 아닐 때)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== "Space" || el.closest("input, textarea, [contenteditable=true], button, select")) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className={`nplay${docked ? " nplay--side" : ""}`} role="region" aria-label="녹음 듣기">
      <audio
        ref={audio}
        src={`dasi-audio://lecture/${encodeURIComponent(id)}`}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDur(d);
          e.currentTarget.playbackRate = rate;
        }}
        onTimeUpdate={(e) => {
          setT(e.currentTarget.currentTime);
          if (!e.currentTarget.paused) onTime(e.currentTarget.currentTime);
        }}
        onPlay={(e) => (setOn(true), onTime(e.currentTarget.currentTime))}
        onPause={() => setOn(false)}
        onError={() => setBad(true)}
      />
      {bad ? (
        <p className="nplay__bad">이 강의의 녹음을 찾지 못해 들을 수 없어요.</p>
      ) : (
        <>
          <button type="button" className="nplay__main" onClick={toggle} aria-label={on ? "멈추기" : "재생"} title={on ? "멈추기 (Space)" : "재생 (Space)"}>
            <Icon name={on ? "pause" : "play"} />
          </button>
          <button type="button" className="nplay__skip" onClick={() => skip(-5)} aria-label="5초 뒤로">
            −5초
          </button>
          <button type="button" className="nplay__skip" onClick={() => skip(5)} aria-label="5초 앞으로">
            +5초
          </button>
          <time className="nplay__t">{clock(t)}</time>
          <input
            className="nplay__bar"
            type="range"
            min={0}
            max={Math.max(1, Math.round(dur))}
            step={1}
            value={Math.round(t)}
            aria-label="재생 위치"
            aria-valuetext={clock(t)}
            style={{ ["--p" as string]: `${dur ? (t / dur) * 100 : 0}%` }}
            onChange={(e) => {
              const el = a();
              const v = Number(e.target.value);
              setT(v);
              if (el) el.currentTime = v;
            }}
          />
          <time className="nplay__t">{clock(dur)}</time>
          <button
            type="button"
            className="nplay__rate"
            onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1)}
            aria-label={`재생 속도 ${rate}배`}
            title="재생 속도"
          >
            {rate}×
          </button>
        </>
      )}
    </div>
  );
}

const SIDE_KEY = "dasi-note-side";

export function NoteView({
  lecture,
  course,
  setup,
  update,
  jump,
  backTo,
  onBack,
}: {
  lecture: Lecture;
  course?: Course;
  setup: Setup;
  update: (patch: Partial<Setup>) => void;
  /** 질문의 근거로 열었으면 그 시각(또는 슬라이드 쪽)의 섹션으로 바로 간다 */
  jump?: AskCite | null;
  backTo?: string;
  onBack: () => void;
}) {
  const [note, setNote] = useState<Note | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"note" | "transcript">("note");
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const [saved, setSaved] = useState<{ path?: string; error?: string } | null>(null);
  const [notion, setNotion] = useState<{ state: "connect" | "again" | "busy" | "done" | "error"; url?: string; error?: string } | null>(null);
  const [current, setCurrent] = useState("summary");
  const [sumOpen, setSumOpen] = useState(false);
  const hasAudio = !lecture.sample && !!lecture.server?.lectureId;
  const audio = useRef<HTMLAudioElement>(null);
  const [playSec, setPlaySec] = useState<number | null>(null);
  // 소제목 시각: 사용자가 고른 것(headTimes) 또는 글 위치로 짐작한 것. 소제목·시각 칩을 누르면 그 시각부터 듣는다
  const [headTimes, setHeadTimesState] = useState<HeadTimes>({});
  const [pickFill, setPickFill] = useState<{ sec: number; n: number } | null>(null);
  const [pickHead, setPickHead] = useState<{ ord: number; head: string; sec: number; auto: boolean; x: number; y: number } | null>(null);
  useEffect(() => {
    if (lecture.sample) return;
    void Promise.resolve(desktop.getHeadTimes?.(lecture.id)).then((t) => setHeadTimesState(t || {})).catch(() => undefined);
  }, [lecture.id, lecture.sample]);
  const saveHeadTimes = (next: HeadTimes) => {
    setHeadTimesState(next);
    void desktop.setHeadTimes?.(lecture.id, next);
  };
  const play = (sec: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, sec);
    void a.play().catch(() => {});
  };
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false);
  const onDirty = useCallback((v: boolean) => void (dirty.current = v), []);
  const leave = (msg = "고친 내용을 저장하지 않고 나갈까요?") => !editing || !dirty.current || window.confirm(msg);
  const paper = useRef<HTMLDivElement>(null);
  // 시간대 대제목은 되도록 한 줄에: 넘치면 글씨를 21px 에서 16px 까지 줄이고, 그래도 넘치면 줄바꿈한다
  useEffect(() => {
    const box = paper.current;
    if (!box) return;
    const fit = () => {
      for (const h of box.querySelectorAll<HTMLElement>(".nsec__head h2")) {
        h.style.fontSize = "";
        h.style.whiteSpace = "nowrap";
        const room = h.parentElement!.getBoundingClientRect().right - 20 - h.getBoundingClientRect().left;
        const need = h.scrollWidth;
        const base = parseFloat(getComputedStyle(h).fontSize);
        if (need > room && room > 0) {
          const size = Math.max(16, Math.floor((base * room) / need));
          h.style.fontSize = `${size}px`;
          if (size === 16 && h.scrollWidth > room) h.style.whiteSpace = "";
        } else h.style.whiteSpace = "";
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [note, editing, tab]);

  // 왼쪽 목차: 스크롤하면 창 전체의 세로 가운데에 붙는다
  const [toc, setToc] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const nav = toc;
    const page = nav?.closest<HTMLElement>(".page");
    if (!nav || !page) return;
    const place = () => {
      const pageTop = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop || "0"); // 위 막대 + 여백
      const top = (window.innerHeight - nav.offsetHeight) / 2 - pageTop;
      nav.style.setProperty("--toc-top", `${Math.max(0, Math.round(top))}px`);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    ro.observe(page);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [toc]);

  // 소제목마다 시각 칩을 붙인다 (Prose 의 HTML 은 React 가 다시 그리지 않으므로 직접 붙였다 뗀다)
  useEffect(() => {
    const box = paper.current;
    if (!box || !note || editing) return;
    box.querySelectorAll(".nh3time").forEach((x) => x.remove());
    if (!hasAudio) return;
    for (const s of note.sections) {
      const sec = box.querySelector<HTMLElement>(`#n-${s.ord}`);
      const proses = sec ? [...sec.querySelectorAll<HTMLElement>(".prose")] : [];
      if (!proses.length) continue;
      const span = document.createRange();
      span.setStartBefore(proses[0]);
      span.setEndAfter(proses.at(-1)!);
      const total = Math.max(1, span.toString().length);
      for (const h of sec!.querySelectorAll<HTMLElement>(".prose h3")) {
        const head = (h.textContent ?? "").trim();
        if (!head) continue;
        const before = document.createRange();
        before.setStartBefore(proses[0]);
        before.setEndBefore(h);
        const guess = Math.round(s.startSec + (before.toString().length / total) * (s.endSec - s.startSec));
        const mine = headTimes[String(s.ord)]?.[head];
        const t = mine ?? guess;
        const chip = document.createElement("span");
        chip.className = `nh3time${mine === undefined ? " is-auto" : ""}`;
        chip.contentEditable = "false";
        chip.dataset.ord = String(s.ord);
        chip.dataset.head = head;
        chip.dataset.sec = String(t);
        chip.dataset.auto = mine === undefined ? "1" : "";
        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "nh3time__play";
        playBtn.title = mine === undefined ? "이 소제목부터 듣기 (글 위치로 짐작한 시각)" : "이 소제목부터 듣기";
        playBtn.textContent = `▶ ${mine === undefined ? "약 " : ""}${clock(t)}`;
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "nh3time__edit";
        edit.title = "이 소제목의 시각 바꾸기";
        edit.setAttribute("aria-label", `${head} 시각 바꾸기`);
        edit.textContent = "시각 바꾸기";
        chip.append(playBtn, edit);
        h.appendChild(chip);
      }
    }
  }, [note, headTimes, editing, tab, hasAudio, sumOpen]);
  const onPaperClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    const h = el.closest(".prose h3");
    const chip = h?.querySelector<HTMLElement>(".nh3time");
    if (!h || !chip) return;
    if (el.closest(".nh3time__edit")) {
      const r = el.getBoundingClientRect();
      const d = chip.dataset;
      setPickFill(null);
      setPickHead({ ord: Number(d.ord), head: d.head ?? "", sec: Number(d.sec), auto: !!d.auto, x: r.left - 120, y: r.bottom + 8 });
      return;
    }
    play(Number(chip.dataset.sec));
  };
  // 머리의 단추가 화면 위로 사라졌나 (그러면 노트 위에 따라 나오는 단추를 보인다)
  const headActs = useRef<HTMLSpanElement>(null);
  const [headGone, setHeadGone] = useState(false);
  useEffect(() => {
    const el = headActs.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setHeadGone(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  });
  const [side, setSide] = useState(() => localStorage.getItem(SIDE_KEY) !== "off");
  // 넓은 화면이면 오른쪽 칸(받아쓴 글·대화·재생 막대)을 쓴다
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1200px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1200px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // 노트에 질문: 떠 있는 단추 → 질문 막대 → 보내면 오른쪽 칸이 뒤집혀 대화가 된다 (좁은 화면은 떠 있는 대화 상자)
  const asks = useNoteAsks(lecture.id);
  const [askOpen, setAskOpen] = useState(false);
  const [chat, setChat] = useState(false);
  // 챗봇 전체 화면 (과목 전체에 질문 화면처럼)
  const [chatFull, setChatFull] = useState(false);
  useEffect(() => {
    if (!chatFull) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setChatFull(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [chatFull]);
  const [askErr, setAskErr] = useState("");
  const sendAsk = (q: string) => {
    setAskErr("");
    setAskOpen(false);
    if (wide) setSide(true);
    setChat(true);
    void desktop.askNote(lecture.id, q).then((r) => r?.error && setAskErr(r.error));
  };
  const showSide = (v: boolean) => {
    setSide(v);
    localStorage.setItem(SIDE_KEY, v ? "on" : "off");
  };
  const epoch = useEngineEpoch();
  const script = useTranscript(lecture.id, !!lecture.sample, epoch);

  // 엔진이 켜지면 다시 읽어 슬라이드 주소를 채운다 (고치는 중에는 건드리지 않는다)
  useEffect(() => {
    if (epoch && editing) return;
    let alive = true;
    desktop.getNote(lecture.id).then((r) => {
      if (!alive) return;
      if (r && "sections" in r) {
        setNote(r);
        setErr("");
      } else if (!epoch) setErr(r?.error || "노트를 불러오지 못했어요.");
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lecture.id, epoch]);

  // 지금 읽는 섹션을 목차에 표시
  useEffect(() => {
    const root = paper.current?.closest(".page");
    if (!note || tab !== "note" || !paper.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.id.replace(/^n-/, ""));
      },
      { root, rootMargin: "-10% 0px -70% 0px" },
    );
    paper.current.querySelectorAll("[id^='n-']").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [note, tab, editing]);

  useEffect(() => {
    if (!note || !jump) return;
    const at = jump.startSec;
    const s =
      at !== null
        ? note.sections.find((x) => at >= x.startSec - 0.5 && at < x.endSec)
        : note.sections.find((x) => mediaOf(x).some((m) => m.kind === "slide" && m.page === jump.pageNo));
    if (s) document.getElementById(`n-${s.ord}`)?.scrollIntoView({ block: "start" });
    // 노트를 처음 펼칠 때 한 번만. 고치고 저장할 때마다 다시 튀지 않게 한다
  }, [!!note, jump]);

  const now = note?.sections.find((s) => String(s.ord) === current);
  const goTime = (sec: number) => {
    const s = note?.sections.find((x) => sec >= x.startSec - 0.5 && sec < x.endSec) ?? note?.sections.at(-1);
    if (s) go(String(s.ord));
  };
  const go = (key: string) => {
    if (key === "summary") setSumOpen(true);
    setCurrent(key);
    document.getElementById(`n-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /* 노트 보기에서 슬라이드·그림을 끌어 글 사이(문단·목록 줄 사이)로 옮긴다. 놓으면 바로 고친 노트로 저장 */
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [moveErr, setMoveErr] = useState("");
  // 끄는 동안 화면 위·아래 가장자리에 가까이 가면 그쪽으로 저절로 넘긴다 (끄는 중엔 휠이 잘 안 먹는다)
  useEffect(() => {
    if (!dragKey) return;
    let el: HTMLElement | null = paper.current?.parentElement ?? null;
    while (el && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement;
    const box = () => (el ? el.getBoundingClientRect() : { top: 0, bottom: window.innerHeight });
    let y = -1;
    const over = (e: globalThis.DragEvent) => {
      y = e.clientY;
    };
    const tick = () => {
      const { top, bottom } = box();
      const zone = 120;
      const d = y < 0 ? 0 : y < top + zone ? y - (top + zone) : y > bottom - zone ? y - (bottom - zone) : 0;
      if (d) {
        const step = Math.sign(d) * Math.min(20, 3 + Math.abs(d) * 0.16);
        if (el) el.scrollBy(0, step);
        else window.scrollBy(0, step);
      }
    };
    document.addEventListener("dragover", over);
    const timer = window.setInterval(tick, 16);
    return () => {
      document.removeEventListener("dragover", over);
      window.clearInterval(timer);
    };
  }, [dragKey]);
  const [dropLine, setDropLine] = useState<{ ord: number; at: number; y: number; x: number; w: number } | null>(null);
  const canDrag = !!note && !lecture.sample && !editing;
  const spotOf = (e: DragEvent<HTMLElement>, s: NoteSection) => {
    const sec = e.currentTarget;
    const body = dropHead(s.markdown);
    const cands: { y: number; at: number }[] = [];
    const h2 = sec.querySelector("h2");
    if (h2) cands.push({ y: h2.getBoundingClientRect().bottom + 6, at: 0 });
    const pieces = piecesOf(body, mediaOf(s));
    sec.querySelectorAll<HTMLElement>(".prose[data-piece]").forEach((div) => {
      const p = pieces[Number(div.dataset.piece)];
      if (!p || p.kind !== "text") return;
      const slots = dropSlots(p.src, p.md);
      const deep = [...div.querySelectorAll<HTMLElement>(":scope > *, li")].filter(
        (el) => el.tagName !== "UL" && el.tagName !== "OL" && !(el.tagName === "LI" && el.closest("blockquote, table")),
      );
      const top = [...div.children] as HTMLElement[];
      const [els, offs] = deep.length === slots.deep.length ? [deep, slots.deep] : [top, slots.top];
      if (els.length === offs.length)
        els.forEach((el, i) => {
          const o = offs[i];
          if (o !== null) cands.push({ y: el.getBoundingClientRect().top - 2, at: p.from + o });
        });
      const r = div.getBoundingClientRect();
      cands.push({ y: r.bottom + 4, at: p.from + p.src.length });
    });
    if (!cands.length) return null;
    const best = cands.reduce((a, b) => (Math.abs(b.y - e.clientY) < Math.abs(a.y - e.clientY) ? b : a));
    const r = sec.getBoundingClientRect();
    return { ord: s.ord, at: Math.min(best.at, body.length), y: best.y, x: r.left, w: r.width };
  };
  const dragOver = (e: DragEvent<HTMLElement>, s: NoteSection) => {
    if (!dragKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const spot = spotOf(e, s);
    setDropLine((old) => (old && spot && old.ord === spot.ord && old.at === spot.at && old.y === spot.y ? old : spot));
  };
  const drop = async (e: DragEvent<HTMLElement>, s: NoteSection) => {
    const key = dragKey;
    const spot = spotOf(e, s);
    setDragKey(null);
    setDropLine(null);
    if (!note || !key || !spot) return;
    e.preventDefault();
    const n = moveMedia(note, key, spot.ord, spot.at);
    if (n === note) return;
    const before = note;
    setNote({ ...n, edited: true });
    setMoveErr("");
    const res = await desktop.saveNoteEdit(lecture.id, n);
    if (res.error) {
      setNote(before);
      setMoveErr(`옮긴 자리를 저장하지 못했어요: ${res.error}`);
    }
  };

  const saveEdit = async (n: Note) => {
    const r = await desktop.saveNoteEdit(lecture.id, n);
    if (r.error) return `저장하지 못했어요: ${r.error}`;
    setNote({ ...n, edited: true });
    setEditing(false);
    return null;
  };

  const reset = async () => {
    if (!window.confirm("고친 내용을 모두 버리고 AI가 처음 만든 노트로 되돌릴까요?")) return;
    const r = await desktop.resetNoteEdit(lecture.id);
    if (r.error) return setErr(r.error);
    setNote(null);
    const n = await desktop.getNote(lecture.id);
    if (n && "sections" in n) setNote(n);
    else setErr(n?.error || "노트를 불러오지 못했어요.");
  };

  const save = async () => {
    setSaved(null);
    const r = await desktop.saveNoteMd(lecture.id, `${lecture.sessionNo}회차 ${lecture.title}`);
    if (!r.canceled) setSaved(r);
  };

  const sendNotion = async () => {
    setNotion({ state: "busy" });
    const r = await desktop.sendNotion(lecture.id);
    if (r.connect) return setNotion({ state: "connect" });
    setNotion(r.url ? { state: "done", url: r.url } : { state: "error", error: r.error || "노션으로 보내지 못했어요." });
  };
  const askNotion = () => {
    if (!setup.notion?.pageId) setNotion({ state: "connect" });
    else if (lecture.notion) setNotion({ state: "again" });
    else sendNotion();
  };
  const sentUrl = notion?.url ?? lecture.notion?.url;
  const openNotion = sentUrl && (
    <button type="button" className="btn--text" onClick={() => desktop.openUrl(sentUrl)}>
      노션에서 열기
    </button>
  );

  // 고치기·마크다운·노션 단추. 머리에 두고, 스크롤해 머리가 안 보이면 위에 따라 나온다
  // (받아쓴 글을 옆에 펴 두었으면 그 위 칸에 늘 둔다)
  const acts = (
    <>
      <button type="button" className="btn btn--line" onClick={() => (setTab("note"), setEditing(true))} disabled={!note}>
        편집
      </button>
      <button type="button" className="btn btn--line" onClick={save} disabled={!note}>
        <Icon name="file" /> 마크다운으로 저장
      </button>
      {!lecture.sample && (
        <button type="button" className="btn btn--line" onClick={askNotion} disabled={!note || notion?.state === "busy"}>
          노션으로 보내기
        </button>
      )}
    </>
  );

  const canAsk = !lecture.sample && !editing && !!note;
  const playerInSide = wide && side && !lecture.sample && !editing;
  const player = hasAudio && note && !editing ? (
    <Player id={lecture.id} audio={audio} total={lecture.audio.seconds} onTime={setPlaySec} docked={playerInSide} />
  ) : null;
  const switcher = canAsk && playerInSide ? <SideSwitch chat={chat} onChange={setChat} /> : undefined;
  const citeGo = (c: AskCite) => {
    if (c.startSec == null) return;
    goTime(c.startSec);
    if (hasAudio) play(c.startSec);
  };
  const chatFullView =
    canAsk && chatFull
      ? createPortal(
          <div className="nchat-full" role="dialog" aria-modal="true" aria-label="노트에 질문">
            <ChatSide
              full
              onFull={() => setChatFull(false)}
              asks={asks}
              err={askErr}
              onSend={sendAsk}
              onBack={() => setChatFull(false)}
              onClear={() => void desktop.clearAsks(askKey(lecture.id))}
              onCite={(c) => {
                setChatFull(false);
                citeGo(c);
              }}
            />
          </div>,
          document.body,
        )
      : null;
  const chatSide = (
    <ChatSide
      onFull={() => setChatFull(true)}
      switcher={wide ? switcher : undefined}
      asks={asks}
      err={askErr}
      onSend={sendAsk}
      onBack={() => setChat(false)}
      onClear={() => void desktop.clearAsks(askKey(lecture.id))}
      onCite={citeGo}
    />
  );

  return (
    <div className="nview">
      <button type="button" className="back" onClick={() => leave() && onBack()}>
        <Icon name="back" /> {backTo ?? course?.name ?? "과목"}
      </button>
      <header className="nview__head">
        <div>
          <p className="eyebrow">
            {lecture.sessionNo}회차 · {lecture.date.replace(/-/g, ".")}
            {lecture.audio.seconds ? ` · ${duration(lecture.audio.seconds)} 녹음` : ""}
            {lecture.material ? ` · ${lecture.material.name}` : ""}
          </p>
          <div className="nview__titlerow">
            <h1 tabIndex={-1}>{lecture.title}</h1>
            {lecture.models?.length ? (
              <div className="nview__by">
                <span>정리한 AI</span>
                <ModelStack models={lecture.models} />
              </div>
            ) : null}
          </div>
        </div>
        <div className="home__actions">
          {note?.edited && !editing && (
            <span className="nview__edited">
              내가 고친 노트 ·{" "}
              <button type="button" className="btn--text" onClick={reset}>
                처음 노트로
              </button>
            </span>
          )}
          {!lecture.sample && !editing && (
            <div className="nseg" role="tablist" aria-label="보기">
              <button type="button" role="tab" aria-selected={tab === "note"} onClick={() => setTab("note")}>
                노트
              </button>
              <button type="button" role="tab" aria-selected={tab === "transcript"} onClick={() => setTab("transcript")}>
                받아쓴 글
              </button>
            </div>
          )}
          {!editing && (
            <>
              {!lecture.sample && !side && tab === "note" && (
                <button type="button" className="btn btn--line only-wide" onClick={() => showSide(true)}>
                  받아쓴 글 옆에 보기
                </button>
              )}
              <span className="nview__headacts" ref={headActs}>
                {acts}
              </span>
            </>
          )}
        </div>
      </header>
      {saved && (
        <p className={`nview__saved${saved.error ? " is-err" : ""}`} role="status">
          {saved.error ? (
            `저장하지 못했어요: ${saved.error}`
          ) : (
            <>
              저장했어요 · {saved.path}{" "}
              <button type="button" className="btn--text" onClick={() => saved.path && desktop.revealFile(saved.path)}>
                폴더 열기
              </button>
            </>
          )}
        </p>
      )}

      {notion?.state === "busy" ? (
        <p className="nview__saved" role="status">
          노션으로 보내는 중이에요. 슬라이드가 많으면 몇 분 걸려요.
        </p>
      ) : notion?.state === "error" ? (
        <p className="nview__saved is-err" role="alert">
          {notion.error}{" "}
          <button type="button" className="btn--text" onClick={() => setNotion({ state: "connect" })}>
            연결 확인
          </button>
        </p>
      ) : openNotion ? (
        <p className="nview__saved" role="status">
          {notion?.state === "done" ? "노션에 보냈어요" : `${new Date(lecture.notion!.at).toLocaleDateString("ko-KR")}에 노션으로 보냈어요`} · {openNotion}
        </p>
      ) : null}
      {notion?.state === "again" && (
        <Modal title="노션으로 다시 보낼까요?" sub="전에 보낸 페이지는 그대로 두고 새 페이지를 하나 더 만들어요." onClose={() => setNotion(null)}>
          <div className="form__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setNotion(null)}>
              취소
            </button>
            <button type="button" className="btn btn--dark" onClick={sendNotion}>
              새 페이지로 보내기
            </button>
          </div>
        </Modal>
      )}
      {notion?.state === "connect" && (
        <Modal
          title={setup.notion?.pageId ? "노션 연결" : "노션 연결하기"}
          sub={setup.notion?.pageId ? undefined : "한 번만 연결하면 다음부터는 바로 보내요."}
          onClose={() => setNotion(null)}
        >
          {setup.notion?.pageId ? (
            <>
              <p>
                노트를 넣을 페이지: <b>{setup.notion.title}</b>
              </p>
              <div className="form__actions">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={async () => {
                    await desktop.removeSecret("export.notion");
                    update({ notion: undefined });
                  }}
                >
                  연결 끊기
                </button>
                <button type="button" className="btn btn--dark" onClick={sendNotion}>
                  다시 보내기
                </button>
              </div>
            </>
          ) : (
            <NotionConnect
              button="연결하고 보내기"
              onDone={(n) => {
                update({ notion: n });
                sendNotion();
              }}
            />
          )}
        </Modal>
      )}

      {err ? (
        <p className="nview__err">{err}</p>
      ) : !note ? (
        <p className="nview__wait">노트를 불러오는 중…</p>
      ) : tab === "transcript" ? (
        <div className="npaper npaper--plain">
          <Transcript lines={script.lines} err={script.err} />
        </div>
      ) : (
        <div className={`nlayout${!lecture.sample && !editing && side ? " has-side" : ""}`}>
          <nav className="ntoc" aria-label="노트 목차" ref={setToc}>
            <button type="button" className={current === "summary" ? "is-now" : undefined} onClick={() => go("summary")}>
              <span>요약</span>
            </button>
            {note.sections.map((s) => (
              <button
                key={s.ord}
                type="button"
                className={current === String(s.ord) ? "is-now" : undefined}
                onClick={() => go(String(s.ord))}
              >
                <time>{clock(s.startSec)}</time>
                <span>{s.title}</span>
              </button>
            ))}
          </nav>
          {editing ? (
            <div className="nedit-wrap" ref={paper}>
              <NoteEditor note={note} lectureId={lecture.id} onDirty={onDirty} onSave={saveEdit} onCancel={() => leave("고친 내용을 버릴까요?") && setEditing(false)} />
            </div>
          ) : (
          <div className="npaper" ref={paper} onClick={onPaperClick}>
            {tab === "note" && (
              <div className={`nfloat${headGone ? " is-on" : ""}`} aria-hidden={!headGone}>
                <div className="nfloat__acts">{acts}</div>
              </div>
            )}
            {moveErr && <p className="nview__moveerr">{moveErr}</p>}
            {note.summaryMd && (
              <details
                id="n-summary"
                className="nsec nsec--summary"
                open={sumOpen}
                onToggle={(e) => setSumOpen((e.currentTarget as HTMLDetailsElement).open)}
              >
                <summary>
                  <h2>요약</h2>
                  <span className="nsum__hint">{sumOpen ? "접기" : "펼치기"}</span>
                </summary>
                <Prose md={dropHead(note.summaryMd)} />
              </details>
            )}
            {note.sections.map((s) => (
              <section
                key={s.ord}
                id={`n-${s.ord}`}
                className="nsec"
                onDragOver={canDrag ? (e) => dragOver(e, s) : undefined}
                onDrop={canDrag ? (e) => drop(e, s) : undefined}
              >
                <header className="nsec__head">
                  {hasAudio ? (
                    <button type="button" className="nsec__time" onClick={() => play(s.startSec)} title="이 부분부터 녹음 듣기">
                      <Icon name="play" /> {clock(s.startSec)} – {clock(s.endSec)}
                    </button>
                  ) : (
                    <p className="nsec__time">
                      {clock(s.startSec)} – {clock(s.endSec)}
                    </p>
                  )}
                  <h2>{s.title}</h2>
                </header>
                {piecesOf(dropHead(s.markdown), mediaOf(s)).map((p, i) =>
                  p.kind === "media" ? (
                    <Media
                      key={i}
                      items={p.items}
                      title={s.title}
                      onZoom={(src, alt) => setZoom({ src, alt })}
                      onDrag={canDrag ? (k) => (setDragKey(k), k || setDropLine(null)) : undefined}
                    />
                  ) : (
                    <Prose key={i} md={p.md} piece={i} />
                  ),
                )}
              </section>
            ))}
            {canAsk && tab === "note" && (
              <AskDock open={askOpen} busy={!!asks.pending} onOpen={() => setAskOpen(true)} onClose={() => setAskOpen(false)} onSend={sendAsk} />
            )}
            {dropLine &&
              createPortal(
                <div className="ndrop" style={{ top: dropLine.y, left: dropLine.x, width: dropLine.w }} aria-hidden="true" />,
                document.body,
              )}
          </div>
          )}
          {!lecture.sample && !editing && side && (
            <div className="nside-col">
              <div className="nside-col__acts">{acts}</div>
              <div className={`nside-stack${chat ? " is-chat" : ""}`}>
              <div className={`nflip${chat ? " is-flipped" : ""}`}>
                <div className="nflip__face nflip__front" inert={chat || undefined}>
            <TranscriptSide
              lines={script.lines}
              err={script.err}
              range={now ? [now.startSec, now.endSec] : null}
              onPick={(sec) => {
                if (pickHead) {
                  // 시각을 고르는 중: 칸에 넣고, 그 자리부터 들려준다 (노트는 움직이지 않는다)
                  setPickFill({ sec, n: Date.now() });
                  if (hasAudio) play(sec);
                  return;
                }
                goTime(sec);
                if (hasAudio) play(sec);
              }}
              playSec={playSec}
              onHide={() => showSide(false)}
              switcher={switcher}
            />
                </div>
                <div className="nflip__face nflip__back" inert={!chat || undefined}>
                  {wide && chatSide}
                </div>
              </div>
              {playerInSide && player}
              </div>
            </div>
          )}
        </div>
      )}
      {!playerInSide && player}
      {canAsk && chat && !(wide && side) && !chatFull && <div className="nchat-pop">{chatSide}</div>}
      {chatFullView}
      {zoom && <Zoom src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
      {pickHead && note && (() => {
        const s = note.sections.find((x) => x.ord === pickHead.ord);
        const key = String(pickHead.ord);
        return (
          <HeadTimePicker
            head={pickHead.head}
            sec={pickHead.sec}
            auto={pickHead.auto}
            at={{ x: pickHead.x, y: pickHead.y }}
            min={s?.startSec ?? 0}
            max={s?.endSec ?? 0}
            playSec={playSec}
            filled={pickFill}
            onClose={() => setPickHead(null)}
            onSave={(sec) => {
              saveHeadTimes({ ...headTimes, [key]: { ...headTimes[key], [pickHead.head]: sec } });
              setPickHead(null);
            }}
            onReset={() => {
              const rest = { ...headTimes[key] };
              delete rest[pickHead.head];
              saveHeadTimes({ ...headTimes, [key]: rest });
              setPickHead(null);
            }}
          />
        );
      })()}
    </div>
  );
}
