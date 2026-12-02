import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { desktop } from "./bridge";
import { colorOf, type Course } from "./courses";
import {
  AUDIO_EXT,
  AUDIO_MAX,
  MATERIAL_EXT,
  MATERIAL_MAX,
  duration,
  estimate,
  extOf,
  fileSize,
  nextSession,
  probeSeconds,
  today,
  type FigureMode,
  type Lecture,
  type NoteMode,
  type Picked,
} from "./lectures";
import type { Setup } from "./setup";
import { Msg } from "./ui";

function Drop({
  accept,
  picked,
  icon,
  title,
  hint,
  onFile,
  onClear,
  busy,
  children,
}: {
  accept: string;
  picked?: Picked;
  icon: "audio" | "file";
  title: string;
  hint: string;
  onFile: (f: File) => void;
  onClear?: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  };
  const glyph =
    icon === "audio"
      ? "M4 9v2M7 6v8M10 3v14M13 6v8M16 8v4"
      : "M6 3h5l4 4v10H6Zm5 0v4h4";
  return (
    <div
      className={`drop${over ? " is-over" : ""}${picked ? " is-picked" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <span className="drop__icon" aria-hidden="true">
        <svg viewBox="0 0 20 20">
          <path d={glyph} />
        </svg>
      </span>
      {picked ? (
        <div className="drop__text">
          <b>{picked.name}</b>
          <span>
            {fileSize(picked.size)}
            {children}
          </span>
        </div>
      ) : (
        <div className="drop__text">
          <b>{title}</b>
          <span>{hint}</span>
        </div>
      )}
      <div className="drop__act">
        {busy ? (
          <span className="spin" aria-label="확인 중" />
        ) : (
          <button
            type="button"
            className="btn btn--ghost btn--tiny"
            onClick={() => input.current?.click()}
          >
            {picked ? "바꾸기" : "파일 고르기"}
          </button>
        )}
        {picked && onClear && (
          <button
            type="button"
            className="btn btn--text btn--tiny"
            onClick={onClear}
          >
            빼기
          </button>
        )}
      </div>
    </div>
  );
}

const figures: { id: FigureMode; name: string; text: string }[] = [
  {
    id: "slides",
    name: "슬라이드",
    text: "그 시간에 띄운 슬라이드를 시간대 제목 아래에 넣어요",
  },
  {
    id: "generated",
    name: "도식 그리기",
    text: "내용에 맞는 도식을 새로 그려요",
  },
  { id: "both", name: "둘 다", text: "슬라이드와 도식을 함께 넣어요" },
  { id: "none", name: "없음", text: "글만 남겨요" },
];

export function Upload({
  course,
  setup,
  lectures,
  onCancel,
  onDone,
}: {
  course: Course;
  setup: Setup;
  lectures: Lecture[];
  onCancel: () => void;
  onDone: (l: Lecture) => void;
}) {
  const col = colorOf(course.color);
  const [audio, setAudio] = useState<Picked>();
  const [material, setMaterial] = useState<Picked>();
  const [probing, setProbing] = useState(false);
  const [sessionNo, setSessionNo] = useState(nextSession(lectures));
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today());
  const [figureMode, setFigureMode] = useState<FigureMode>("slides");
  const [allowExternalLlm, setAllow] = useState(true);
  const [noteMode, setNoteMode] = useState<NoteMode>("pipeline");
  const [err, setErr] = useState<{
    where: "audio" | "material" | "form";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const taken = lectures.some((l) => l.sessionNo === sessionNo);
  const material_kind = material
    ? extOf(material.name) === "pdf"
      ? "pdf"
      : "ppt"
    : undefined;
  // 강의자료가 없으면 슬라이드를 넣을 수 없다
  const effFigure: FigureMode =
    !material && (figureMode === "slides" || figureMode === "both")
      ? figureMode === "both"
        ? "generated"
        : "none"
      : figureMode;
  const est = audio?.seconds ? estimate(audio.seconds, setup.stt.mode) : null;
  const sttLabel =
    setup.stt.mode === "gpu"
      ? "이 PC의 GPU"
      : setup.stt.mode === "cpu"
        ? "이 PC의 CPU"
        : "API";

  async function pickAudio(f: File) {
    const ext = extOf(f.name);
    if (!AUDIO_EXT.includes(ext))
      return setErr({
        where: "audio",
        text: `녹음 파일이 아니에요. ${AUDIO_EXT.slice(0, 6).join(", ").toUpperCase()} 같은 파일을 골라 주세요.`,
      });
    if (f.size > AUDIO_MAX)
      return setErr({
        where: "audio",
        text: "4GB보다 큰 녹음은 올릴 수 없어요. 녹음을 나눠서 올려 주세요.",
      });
    if (f.size === 0) return setErr({ where: "audio", text: "빈 파일이에요." });
    setErr(null);
    setProbing(true);
    const seconds = await probeSeconds(f);
    setProbing(false);
    setAudio({ name: f.name, size: f.size, path: desktop.pathOf(f), seconds });
  }

  function pickMaterial(f: File) {
    const ext = extOf(f.name);
    if (!MATERIAL_EXT.includes(ext))
      return setErr({
        where: "material",
        text: "강의자료는 PDF, PPT, PPTX만 쓸 수 있어요.",
      });
    if (f.size > MATERIAL_MAX)
      return setErr({
        where: "material",
        text: "500MB보다 큰 자료는 쓸 수 없어요.",
      });
    setErr(null);
    setMaterial({ name: f.name, size: f.size, path: desktop.pathOf(f) });
  }

  async function submit() {
    if (!audio)
      return setErr({ where: "audio", text: "녹음 파일을 먼저 골라 주세요." });
    if (!sessionNo || sessionNo < 1)
      return setErr({
        where: "form",
        text: "회차 번호를 1 이상으로 넣어 주세요.",
      });
    if (taken)
      return setErr({
        where: "form",
        text: `${sessionNo}회차는 이미 있어요. 다른 번호를 넣어 주세요.`,
      });
    setBusy(true);
    setErr(null);
    const r = await desktop
      .createLecture({
        courseId: course.id,
        sessionNo,
        title: title.trim() || `${sessionNo}회차`,
        date,
        audio,
        material,
        options: { figureMode: effFigure, allowExternalLlm, noteMode },
      })
      .catch(() => ({
        ok: false as const,
        message: "올리는 중에 문제가 생겼어요. 다시 해 주세요.",
      }));
    setBusy(false);
    if (r.ok) onDone(r.lecture);
    else setErr({ where: "form", text: r.message });
  }

  return (
    <>
      <div
        className="page"
        style={{ "--c": col.c, "--c2": col.c2 } as React.CSSProperties}
      >
        <header>
          <p className="eyebrow eyebrow--course">
            <span className="dot" aria-hidden="true" />
            {course.name}
          </p>
          <h1 tabIndex={-1}>강의 올리기</h1>
          <p className="lede">
            녹음과 그날 강의자료를 고르면 시간대별 노트로 정리해요. 자료가
            있으면 말한 시간에 맞는 슬라이드를 붙여요.
          </p>
        </header>

        <div className="body">
          <section className="panel" aria-labelledby="up-audio">
            <div className="panel__head">
              <h2 className="panel__title" id="up-audio">
                녹음 <em className="must">필수</em>
              </h2>
            </div>
            <Drop
              accept={AUDIO_EXT.map((x) => `.${x}`).join(",") + ",audio/*"}
              picked={audio}
              icon="audio"
              title="녹음 파일을 여기로 끌어 놓거나 골라 주세요"
              hint="MP3 · M4A · WAV · 녹화 영상(MP4)도 돼요 · 4GB까지"
              busy={probing}
              onFile={pickAudio}
            >
              {audio?.seconds ? ` · ${duration(audio.seconds)} 녹음` : ""}
            </Drop>
            {err?.where === "audio" && <Msg ok={false}>{err.text}</Msg>}
            {est && (
              <p className="up__est">
                받아쓰기 <b>약 {est.transcribe}분</b> ({sttLabel}) · 노트까지{" "}
                <b>약 {est.total}분</b>
                <span> · 대략이에요. 무료 AI 한도에 걸리면 더 걸려요</span>
              </p>
            )}
          </section>

          <section
            className="panel"
            aria-labelledby="up-mat"
            style={{ "--c": "#1f5bd8" } as React.CSSProperties}
          >
            <div className="panel__head">
              <h2 className="panel__title" id="up-mat">
                강의자료 <em>선택</em>
              </h2>
            </div>
            <Drop
              accept=".pdf,.ppt,.pptx"
              picked={material}
              icon="file"
              title="그날 강의자료(PDF·PPT)를 끌어 놓거나 골라 주세요"
              hint="슬라이드를 말한 시간에 맞춰 붙이고, 용어를 바로잡는 데 써요"
              onFile={pickMaterial}
              onClear={() => setMaterial(undefined)}
            >
              {material_kind === "ppt" ? " · PDF로 바꿔서 써요" : ""}
            </Drop>
            {err?.where === "material" && <Msg ok={false}>{err.text}</Msg>}
          </section>

          <section
            className="panel"
            aria-labelledby="up-info"
            style={{ "--c": "#8cc63f" } as React.CSSProperties}
          >
            <h2 className="panel__title" id="up-info">
              회차 정보
            </h2>
            <div className="up__grid">
              <label className="field">
                <span>회차</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={sessionNo}
                  onChange={(e) => setSessionNo(Number(e.target.value))}
                  aria-invalid={taken}
                />
              </label>
              <label className="field">
                <span>수업한 날</span>
                <input
                  type="date"
                  value={date}
                  max={today()}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label className="field up__title">
                <span>
                  제목 <i>비우면 '{sessionNo}회차'</i>
                </span>
                <input
                  value={title}
                  maxLength={80}
                  placeholder="예: I/O 시스템과 DMA"
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
            </div>
            {taken && (
              <p className="panel__fine up__warn">
                {sessionNo}회차는 이미 있어요.
              </p>
            )}

            <details className="more">
              <summary>노트 만드는 방식</summary>
              <div className="up__opts">
                <div className="field">
                  <span>시간대 제목 아래 그림</span>
                  <div className="seg" role="radiogroup" aria-label="그림 방식">
                    {figures.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={figureMode === f.id}
                        className={figureMode === f.id ? "is-on" : undefined}
                        onClick={() => setFigureMode(f.id)}
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                  <p className="panel__fine">
                    {figures.find((f) => f.id === figureMode)!.text}
                    {effFigure !== figureMode &&
                      " · 강의자료가 없어서 슬라이드는 빼요"}
                  </p>
                </div>
                <label className="up__check">
                  <input
                    type="checkbox"
                    checked={allowExternalLlm}
                    onChange={(e) => setAllow(e.target.checked)}
                  />
                  <span>
                    <b>외부 AI로 정리해도 돼요</b>
                    <small>
                      끄면 강의 내용을 바깥 AI 서비스로 보내지 않아요. 이 PC에서
                      돌리는 AI가 없으면 노트를 만들 수 없어요.
                    </small>
                  </span>
                </label>
                <div className="field">
                  <span>정리 방식</span>
                  <div className="seg" role="radiogroup" aria-label="정리 방식">
                    {(
                      [
                        ["pipeline", "시간대별로 나눠 정리"],
                        ["single", "한 번에 정리 (실험)"],
                      ] as const
                    ).map(([id, name]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={noteMode === id}
                        className={noteMode === id ? "is-on" : undefined}
                        onClick={() => setNoteMode(id)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </details>
          </section>

          {err?.where === "form" && <Msg ok={false}>{err.text}</Msg>}
        </div>
      </div>

      <footer className="bar">
        <button
          type="button"
          className="btn btn--line"
          onClick={onCancel}
          disabled={busy}
        >
          취소
        </button>
        <span className="bar__gap" />
        {!audio && (
          <span className="bar__hint">녹음 파일을 고르면 올릴 수 있어요</span>
        )}
        <button
          type="button"
          className="btn btn--main"
          disabled={!audio || busy || probing}
          onClick={submit}
        >
          {busy ? (
            <>
              <span className="spin" aria-hidden="true" /> 앱에 옮기는 중
            </>
          ) : (
            `${sessionNo || ""}회차 올리기`
          )}
        </button>
      </footer>
    </>
  );
}
