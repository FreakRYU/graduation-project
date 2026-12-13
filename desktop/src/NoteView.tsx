// 다 만든 노트 보기: 왼쪽 목차, 오른쪽 종이(요약 → 시간대별 섹션, 섹션마다 그때 띄운 슬라이드와 그림).
// 받아쓴 글로 바꿔 볼 수 있고, 마크다운으로 저장한다.
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ModelStack } from "./AiBits";
import { desktop, type AskCite, type Note, type NoteMedia, type NoteSection } from "./bridge";
import { NoteEditor } from "./NoteEdit";
import { clock, dropHead, html, mediaLabel, mediaOf } from "./noteParts";
import type { Course } from "./courses";
import { duration, type Lecture } from "./lectures";
import { Icon } from "./Home";

function Prose({ md }: { md: string }) {
  const out = useMemo(() => html(md), [md]);
  // 노트 안 링크는 앱 안에서 열지 않고 브라우저로
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute("href") || "";
    if (/^https?:\/\//.test(href)) desktop.openUrl(href);
  };
  return <div className="prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: out }} />;
}

/** 이어진 슬라이드는 격자로, 그림·사진은 한 장씩 크게 */
function Media({ s, onZoom }: { s: NoteSection; onZoom: (src: string, alt: string) => void }) {
  const items = mediaOf(s);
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
          <div key={i} className={`nslides${run.length === 1 ? " is-one" : ""}`}>
            {run.map((x) =>
              x.kind === "slide" ? (
                <button
                  key={`${x.page}-${x.startSec}`}
                  type="button"
                  className="nslide"
                  onClick={() => onZoom(x.url, `${x.page}쪽`)}
                  aria-label={`${x.page}쪽 슬라이드 크게 보기`}
                >
                  <img src={x.url} alt={`${x.page}쪽 슬라이드`} loading="lazy" />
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
            onClick={() => onZoom(run[0].url, mediaLabel(run[0], s.title))}
            aria-label={`${mediaLabel(run[0], s.title)} 크게 보기`}
          >
            <img src={run[0].url} alt={mediaLabel(run[0], s.title)} loading="lazy" />
          </button>
        ),
      )}
    </>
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

function Transcript({ id }: { id: string }) {
  const [lines, setLines] = useState<{ lineNo: number; startSec: number; text: string }[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    desktop.getTranscript(id).then((r) => {
      if (Array.isArray(r)) setLines(r);
      else setErr(r?.error || "받아쓴 글을 불러오지 못했어요.");
    });
  }, [id]);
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

export function NoteView({
  lecture,
  course,
  jump,
  backTo,
  onBack,
}: {
  lecture: Lecture;
  course?: Course;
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
  const [current, setCurrent] = useState("summary");
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false);
  const onDirty = useCallback((v: boolean) => void (dirty.current = v), []);
  const leave = (msg = "고친 내용을 저장하지 않고 나갈까요?") => !editing || !dirty.current || window.confirm(msg);
  const paper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    desktop.getNote(lecture.id).then((r) => {
      if (!alive) return;
      if (r && "sections" in r) setNote(r);
      else setErr(r?.error || "노트를 불러오지 못했어요.");
    });
    return () => {
      alive = false;
    };
  }, [lecture.id]);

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

  const go = (key: string) => {
    setCurrent(key);
    document.getElementById(`n-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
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
          <h1 tabIndex={-1}>{lecture.title}</h1>
          {lecture.models?.length ? (
            <div className="nview__by">
              <span>정리한 AI</span>
              <ModelStack models={lecture.models} />
            </div>
          ) : null}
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
              <button
                type="button"
                className="btn btn--line"
                onClick={() => (setTab("note"), setEditing(true))}
                disabled={!note}
              >
                고치기
              </button>
              <button type="button" className="btn btn--line" onClick={save} disabled={!note}>
                <Icon name="file" /> 마크다운으로 저장
              </button>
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

      {err ? (
        <p className="nview__err">{err}</p>
      ) : !note ? (
        <p className="nview__wait">노트를 불러오는 중…</p>
      ) : tab === "transcript" ? (
        <div className="npaper npaper--plain">
          <Transcript id={lecture.id} />
        </div>
      ) : (
        <div className="nlayout">
          <nav className="ntoc" aria-label="노트 목차">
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
              <NoteEditor note={note} onDirty={onDirty} onSave={saveEdit} onCancel={() => leave("고친 내용을 버릴까요?") && setEditing(false)} />
            </div>
          ) : (
          <div className="npaper" ref={paper}>
            {note.summaryMd && (
              <section id="n-summary" className="nsec nsec--summary">
                <h2>요약</h2>
                <Prose md={dropHead(note.summaryMd)} />
              </section>
            )}
            {note.sections.map((s) => (
              <section key={s.ord} id={`n-${s.ord}`} className="nsec">
                <p className="nsec__time">
                  {clock(s.startSec)} – {clock(s.endSec)}
                </p>
                <h2>{s.title}</h2>
                <Media s={s} onZoom={(src, alt) => setZoom({ src, alt })} />
                <Prose md={dropHead(s.markdown)} />
              </section>
            ))}
          </div>
          )}
        </div>
      )}
      {zoom && <Zoom src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
    </div>
  );
}
