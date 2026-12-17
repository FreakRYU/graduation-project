// 노트에 질문: 노트 오른쪽 아래 떠 있는 단추 → 질문 막대 → 보내면 오른쪽 칸이 뒤집히며 대화 상자가 된다.
// 질문과 답은 앱(main)이 "lecture:<id>" 칸에 들고 있어서 다른 화면에 다녀와도 이어진다.
import { useEffect, useMemo, useRef, useState, type MouseEvent, useLayoutEffect, useCallback, type ReactNode } from "react";
import { desktop, type Ask, type AskCite, type Asks } from "./bridge";
import { ModelStack } from "./AiBits";
import { Icon } from "./Home";
import { clock, withRefs } from "./noteParts";

export const askKey = (lectureId: string) => `lecture:${lectureId}`;

/** 이 노트의 대화 (앱이 바뀔 때마다 알려 준다) */
export function useNoteAsks(lectureId: string) {
  const key = askKey(lectureId);
  const [asks, setAsks] = useState<Asks>({ courseId: key, list: [], pending: null });
  useEffect(() => {
    let alive = true;
    void desktop.getAsks(key).then((v) => alive && v && setAsks(v));
    const off = desktop.onAsks((v) => v.courseId === key && setAsks(v));
    return () => {
      alive = false;
      off();
    };
  }, [key]);
  return asks;
}

const IDEAS = ["교수님이 특히 강조한 부분이 뭐야?", "시험에 나올 만한 내용을 정리해 줘", "이 강의 핵심을 세 줄로 요약해 줘"];

/** 오른쪽 칸 머리의 스위치: 받아쓴 글 ⇄ 챗봇. 두 면 모두에 같은 모양으로 있어 뒤집혀도 자리가 같다 */
export function SideSwitch({ chat, onChange }: { chat: boolean; onChange: (chat: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={chat}
      aria-label="챗봇으로 보기"
      className={`nswitch${chat ? " is-on" : ""}`}
      onClick={() => onChange(!chat)}
    >
      <span className="nswitch__opt">받아쓴 글</span>
      <span className="nswitch__opt">챗봇</span>
      <span className="nswitch__knob" aria-hidden="true" />
    </button>
  );
}

/** 노트 오른쪽 아래에 떠 있는 질문 단추와, 누르면 열리는 질문 막대.
 *  물방울처럼: 단추가 납작해지며 가운데로 미끄러져 가서 좌우로 퍼져 막대가 되고, 닫으면 거꾸로 돌아온다.
 *  움직이는 동안 레이아웃은 그대로 두고 transform 과 opacity 만 바꾼다(합성기에서 돌아 끊기지 않는다).
 *  모양은 왼쪽 원 · 가운데 직사각형 · 오른쪽 원 세 조각으로 만들어 어떤 길이에서도 양끝이 둥글다. */
const D = 58;
type Blob = { w: number; h: number; cx: number };
type Geo = { dw: number; W: number; left: number; home: number; mid: number };

function geo(dock: HTMLElement): Geo {
  const dw = dock.clientWidth;
  const W = Math.min(760, dw);
  return { dw, W, left: (dw - W) / 2, home: dw + 10 - D / 2, mid: dw / 2 };
}
/** 조각마다 주어진 물방울 모양일 때의 transform */
function pieceTransforms(b: Blob, g: Geo) {
  const h = b.h;
  const w = Math.max(b.w, h);
  const x0 = b.cx - w / 2;
  const y = (D - h) / 2;
  const k = h / D;
  return {
    l: `translate(${x0}px, ${y}px) scale(${k})`,
    r: `translate(${x0 + w - h}px, ${y}px) scale(${k})`,
    m: `translate(${x0 + h / 2}px, ${y}px) scale(${Math.max(0.0001, (w - h) / g.W)}, ${k})`,
    i: `translate(${x0 + h / 2 - D / 2}px, 0) scale(${Math.min(1, 0.55 + k * 0.45)})`,
  };
}
const closedBlob = (g: Geo): Blob => ({ w: D, h: D, cx: g.home });
const openBlob = (g: Geo): Blob => ({ w: g.W, h: D, cx: g.mid });
/** 여는 길: [모양, 시점, 다음 칸까지의 easing] */
function openPath(g: Geo): [Blob, number, string][] {
  return [
    [closedBlob(g), 0, "cubic-bezier(.3,0,.6,1)"],
    [{ w: D * 1.3, h: D * 0.68, cx: g.home - 6 }, 0.16, "cubic-bezier(.45,0,.25,1)"],
    [{ w: D * 1.55, h: D * 0.62, cx: g.mid }, 0.48, "cubic-bezier(.2,.9,.25,1)"],
    [{ w: g.W * 1.035, h: D * 0.86, cx: g.mid }, 0.8, "ease-in-out"],
    [{ w: g.W * 0.99, h: D * 1.02, cx: g.mid }, 0.9, "ease-out"],
    [openBlob(g), 1, "linear"],
  ];
}

export function AskDock({ open, onOpen, onClose, onSend, busy }: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSend: (q: string) => void;
  busy: boolean;
}) {
  const [q, setQ] = useState("");
  // 닫는 몸짓이 끝날 때까지는 막대 속 글을 살려 둔다(접근성 트리는 끝에 한 번만 바뀌게)
  const [shown, setShown] = useState(open);
  const input = useRef<HTMLInputElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const parts = useRef<Record<"l" | "r" | "m" | "i", HTMLElement | null>>({ l: null, r: null, m: null, i: null });
  const ring = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const openNow = useRef(open);
  const anims = useRef<Animation[]>([]);

  // 정지 상태 모양을 그린다(처음, 창 크기가 바뀔 때)
  const place = useCallback((isOpen: boolean) => {
    const d = dock.current;
    if (!d) return;
    const g = geo(d);
    const t = pieceTransforms(isOpen ? openBlob(g) : closedBlob(g), g);
    for (const k of ["l", "r", "m", "i"] as const) {
      const el = parts.current[k];
      if (el) el.style.transform = t[k];
    }
    for (const el of [parts.current.m, ring.current, body.current]) {
      if (el) el.style.width = `${g.W}px`;
    }
    for (const el of [ring.current, body.current]) {
      if (el) el.style.left = `${g.left}px`;
    }
  }, []);

  useLayoutEffect(() => {
    const d = dock.current;
    if (!d) return;
    place(openNow.current);
    const ro = new ResizeObserver(() => {
      if (!anims.current.length) place(openNow.current);
    });
    ro.observe(d);
    return () => ro.disconnect();
  }, [place]);

  useLayoutEffect(() => {
    if (openNow.current === open) return;
    openNow.current = open;
    const d = dock.current;
    if (!d) return;
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
    if (open) {
      setShown(true);
      input.current?.focus({ preventScroll: true });
    }
    place(open);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (!open) setShown(false);
      return;
    }
    const g = geo(d);
    let path = openPath(g);
    if (!open) path = [...path].reverse().map(([b, o], i, all) => [b, 1 - o, all[i + 1]?.[2] ?? "linear"] as [Blob, number, string]);
    const steps = path.map(([b, o, e]) => ({ t: pieceTransforms(b, g), o, e }));
    const opts = { duration: open ? 820 : 620 };
    for (const k of ["l", "r", "m", "i"] as const) {
      const el = parts.current[k];
      if (!el) continue;
      anims.current.push(el.animate(steps.map((s) => ({ transform: s.t[k], offset: s.o, easing: s.e })), opts));
    }
    const last = anims.current[0];
    if (last) {
      last.onfinish = () => {
        anims.current = [];
        if (!openNow.current) setShown(false);
      };
    }
  }, [open, place]);

  const send = () => {
    const t = q.trim();
    if (!t || busy) return;
    onSend(t);
    setQ("");
  };
  const set = (k: "l" | "r" | "m" | "i") => (el: HTMLElement | null) => {
    parts.current[k] = el;
  };
  return (
    <div className="nask-dock" ref={dock}>
      <form
        className={`nask${open ? " is-open" : ""}`}
        role="search"
        aria-label="이 노트에 질문"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <span className="nask__shape" aria-hidden="true">
          <span className="nask__piece nask__piece--m" ref={set("m")} />
          <span className="nask__piece nask__piece--cap" ref={set("l")} />
          <span className="nask__piece nask__piece--cap" ref={set("r")} />
        </span>
        <div className="nask__ring" ref={ring} aria-hidden="true" />
        <div className="nask__body" ref={body} inert={!shown || undefined}>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && onClose()}
            placeholder={busy ? "앞 질문의 답을 찾는 중이에요…" : "이 노트에 대해 물어보세요. 예: 데드락 4가지 조건을 정리해 줘"}
            aria-label="질문"
            maxLength={2000}
          />
          <button type="submit" className="nask__send" disabled={!q.trim() || busy} aria-label="질문 보내기">
            <Icon name="arrow" />
          </button>
          <button type="button" className="nask__close" onClick={onClose} aria-label="질문 막대 닫기">
            <Icon name="close" />
          </button>
        </div>
        <button
          type="button"
          ref={set("i")}
          className="nask__icon"
          onClick={open ? () => input.current?.focus() : onOpen}
          aria-label={open ? "질문 칸으로" : "이 노트에 질문하기"}
          title={open ? undefined : "이 노트에 질문하기"}
          tabIndex={open ? -1 : 0}
        >
          <Icon name="ask" />
        </button>
      </form>
    </div>
  );
}

/** LLM 이 쓴 **굵게** 가 괄호·한글 바로 앞뒤에서 깨지지 않게 미리 <strong> 으로 바꾼다 */
const boldFix = (md: string) =>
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

const citeWhere = (c: AskCite) => (c.kind === "speech" ? "교수님 말" : c.head || c.section || c.label);

/** 답 본문의 [1] [2] 를 "▶ 0:02" 같은 시각 칩으로 (누르면 노트의 그 자리로 가서 들려준다) */
function timeChips(md: string, cites: AskCite[]) {
  const box = document.createElement("div");
  box.innerHTML = withRefs(boldFix(md), cites);
  let prev: HTMLElement | null = null;
  for (const b of [...box.querySelectorAll<HTMLElement>(".qa__ref")]) {
    const c = cites.find((x) => x.ref === Number(b.dataset.ref));
    if (!c) continue;
    const t = c.startSec != null ? clock(c.startSec) : "요약";
    b.className = "nchat__ref";
    b.textContent = `${c.kind === "speech" ? "🎙" : "▶"} ${t}`;
    b.title = `${citeWhere(c)} — 누르면 노트의 그 부분으로 가서 들려줘요`;
    b.setAttribute("aria-label", `${citeWhere(c)} ${t}`);
    // 바로 붙은 칩(사이에 공백뿐)이 같은 시각이면 하나만 남긴다
    let n = b.previousSibling;
    while (n && n.nodeType === Node.TEXT_NODE && !(n.textContent ?? "").trim()) n = n.previousSibling;
    if (n && n === prev && prev.textContent === b.textContent) {
      b.remove();
      continue;
    }
    prev = b;
  }
  return box.innerHTML;
}

function Answer({ a, onCite }: { a: Ask; onCite: (c: AskCite) => void }) {
  const out = useMemo(() => (a.abstained ? "" : timeChips(a.answer, a.citations)), [a]);
  if (a.abstained)
    return <p className="nchat__held">이 노트에서 답을 찾지 못했어요. 수업에서 쓴 말로 바꿔서 다시 물어보세요.</p>;
  // 아래 근거 목록: 같은 자리(소제목·시각)는 한 줄로
  const groups: AskCite[] = [];
  for (const c of a.citations) if (!groups.some((g) => g.startSec === c.startSec && citeWhere(g) === citeWhere(c))) groups.push(c);
  groups.sort((x, y) => (x.startSec ?? -1) - (y.startSec ?? -1));
  const click = (e: MouseEvent) => {
    const ref = (e.target as HTMLElement).closest<HTMLElement>("[data-ref]")?.dataset.ref;
    const c = ref ? a.citations.find((x) => x.ref === Number(ref)) : null;
    if (c) onCite(c);
  };
  return (
    <>
      <div className="prose nchat__answer" onClick={click} dangerouslySetInnerHTML={{ __html: out }} />
      <div className="nchat__src">
        <p className="nchat__srchead">찾아본 곳</p>
        <ul>
          {groups.map((c) => (
            <li key={c.ref}>
              <button type="button" onClick={() => onCite(c)} title="노트의 그 부분으로 가서 들려줘요">
                <span className="nchat__srct">
                  {c.kind === "speech" ? "🎙" : "▶"} {c.startSec != null ? clock(c.startSec) : "요약"}
                </span>
                <span className="nchat__srcw">
                  {c.kind === "speech" ? (
                    <>교수님이 강의에서 한 말</>
                  ) : (
                    <>
                      {c.head && c.section && c.head !== c.section && <span className="nchat__srcsec">{c.section} › </span>}
                      {c.head || c.section || c.label}
                    </>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="nchat__meta">
        {a.models?.length ? (
          <span className="nchat__by">
            답한 AI <ModelStack models={a.models} />
          </span>
        ) : null}
        {a.cached && <span className="nchat__cached" title="뜻이 같은 앞 질문의 답을 다시 썼어요 (AI를 부르지 않음)">저장된 답</span>}
      </div>
    </>
  );
}

/** 오른쪽 칸 뒷면: 이 노트와 나눈 대화 */
export function ChatSide({ asks, err, onSend, onBack, onCite, onClear, switcher, full, onFull }: {
  asks: Asks;
  /** 전체 화면으로 펼친 모양 */
  full?: boolean;
  /** 펼치기 ⇄ 접기 */
  onFull?: () => void;
  switcher?: ReactNode;
  err?: string;
  onSend: (q: string) => void;
  onBack: () => void;
  onCite: (c: AskCite) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const busy = !!asks.pending;
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [asks.list.length, asks.pending?.id, asks.failed?.id]);
  const send = () => {
    const t = q.trim();
    if (!t || busy) return;
    onSend(t);
    setQ("");
  };
  return (
    <aside className={`nchat${full ? " nchat--full" : ""}`} aria-label="노트에 질문">
      <header className="nchat__head">
        {full ? <h1>노트에 질문</h1> : <h2>노트에 질문</h2>}
        <div>
          {asks.list.length > 0 && (
            <button type="button" className="btn--text" onClick={onClear}>
              대화 지우기
            </button>
          )}
          {!full &&
            (switcher ?? (
              <button type="button" className="btn btn--line nchat__back" onClick={onBack} title="받아쓴 글로 뒤집기">
                받아쓴 글
              </button>
            ))}
          {onFull && (
            <button
              type="button"
              className={full ? "btn btn--line nchat__fullbtn" : "icon-btn nchat__fullbtn"}
              onClick={onFull}
              title={full ? "노트 옆으로 접기 (Esc)" : "전체 화면으로 펼치기"}
              aria-label={full ? "노트 옆으로 접기" : "전체 화면으로 펼치기"}
            >
              <Icon name={full ? "shrink" : "expand"} />
              {full && "노트로 돌아가기"}
            </button>
          )}
        </div>
      </header>
      <p className="nside__hint">이 노트 안에서만 찾아 답해요. 시각을 누르면 노트의 그 부분으로 가서 들려줘요.</p>
      <ol className="nchat__list" ref={list}>
        {!asks.list.length && !asks.pending && (
          <li className="nchat__empty">
            <p>이렇게 물어볼 수 있어요</p>
            <div className="nchat__ideas">
              {IDEAS.map((t) => (
                <button key={t} type="button" disabled={busy} onClick={() => onSend(t)}>
                  {t}
                </button>
              ))}
            </div>
          </li>
        )}
        {asks.list.map((a) => (
          <li key={a.id}>
            <p className="nchat__q">{a.q}</p>
            <div className="nchat__a">
              <Answer a={a} onCite={onCite} />
            </div>
          </li>
        ))}
        {asks.pending && (
          <li>
            <p className="nchat__q">{asks.pending.q}</p>
            <div className="nchat__a nchat__a--wait" role="status">
              <span className="nchat__dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              노트에서 답을 찾는 중이에요
            </div>
          </li>
        )}
        {asks.failed && !asks.pending && (
          <li>
            <p className="nchat__q">{asks.failed.q}</p>
            <p className="nchat__held" role="alert">
              답하지 못했어요: {asks.failed.error}
            </p>
          </li>
        )}
      </ol>
      {err && (
        <p className="nchat__held" role="alert">
          {err}
        </p>
      )}
      <form
        className="nchat__form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={busy ? "답을 찾는 중이에요…" : asks.list.length ? "이어서 물어보기" : "이 노트에 대해 물어보세요"} aria-label="이어서 물어보기" maxLength={2000} />
        <button type="submit" className="btn btn--main" disabled={!q.trim() || busy}>
          보내기
        </button>
      </form>
    </aside>
  );
}
