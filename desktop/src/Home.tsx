import { canAsk } from "./AskPage";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  colorOf,
  courseColors,
  currentSemester,
  newId,
  nextColor,
  semesterLabel,
  semesters,
  type Course,
  type Semester,
} from "./courses";
import { duration, stageLabel, type Lecture } from "./lectures";
import type { Setup } from "./setup";
import { AiUsage, ModelStack, useEta } from "./AiBits";

/* ---------- 공통 ---------- */

export function Icon({
  name,
}: {
  name:
    | "plus"
    | "arrow"
    | "lms"
    | "more"
    | "back"
    | "file"
    | "close"
    | "ask"
    | "audio"
    | "trash"
    | "play"
    | "pause"
    | "copy"
    | "expand"
    | "shrink";
}) {
  const d = {
    plus: "M10 4v12M4 10h12",
    arrow: "M5 10h10M11 6l4 4-4 4",
    lms: "M3 6.5 10 3l7 3.5-7 3.5Zm3 2v4c0 1.2 1.8 2.5 4 2.5s4-1.3 4-2.5v-4",
    more: "M5 10h.01M10 10h.01M15 10h.01",
    back: "M15 10H5M9 6l-4 4 4 4",
    file: "M6 3h5l4 4v10H6Zm5 0v4h4",
    close: "M5 5l10 10M15 5 5 15",
    ask: "M4 5h12v8H9l-4 3v-3H4Z",
    audio: "M4 9v2M7 6v8M10 3v14M13 6v8M16 8v4",
    trash: "M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10",
    play: "M7 4.5v11l8.5-5.5Z",
    pause: "M7.5 5v10M12.5 5v10",
    copy: "M7 7h9v9H7ZM4 13V4h9",
    expand: "M12 4h4v4M16 4l-5 5M8 16H4v-4M4 16l5-5",
    shrink: "M15 9h-4V5M11 9l5-5M5 11h4v4M9 11l-5 5",
  }[name];
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Modal({
  title,
  sub,
  onClose,
  children,
}: {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="modal__in">
        <header className="modal__head">
          <div>
            <h2 id="modal-title">{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="닫기"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/* ---------- 과목 만들기·고치기 ---------- */

export function CourseForm({
  course,
  semester,
  all,
  onSave,
  onClose,
}: {
  course?: Course;
  semester: Semester;
  all: Course[];
  onSave: (c: Course) => void;
  onClose: () => void;
}) {
  const [color, setColor] = useState(
    course?.color ?? nextColor(all.filter((c) => c.semester === semester)),
  );
  const terms = semesters(all);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    if (!name) return;
    onSave({
      id: course?.id ?? newId(),
      name,
      subject: String(f.get("subject") ?? "").trim(),
      color,
      semester: (String(f.get("semester")) as Semester) || semester,
      source: course?.source ?? "manual",
      lmsId: course?.lmsId,
      createdAt: course?.createdAt ?? new Date().toISOString(),
    });
  }
  return (
    <Modal
      title={course ? "과목 고치기" : "과목 추가"}
      sub={course ? undefined : "강의 녹음과 노트를 묶어 둘 과목을 만들어요."}
      onClose={onClose}
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>과목 이름</span>
          <input
            name="name"
            defaultValue={course?.name}
            placeholder="예: 운영체제"
            required
            autoFocus
            maxLength={60}
          />
        </label>
        <label className="field">
          <span>
            분류 <small>선택</small>
          </span>
          <input
            name="subject"
            defaultValue={course?.subject}
            placeholder="예: 전공필수, 컴퓨터공학"
            maxLength={40}
          />
        </label>
        <label className="field">
          <span>학기</span>
          <select name="semester" defaultValue={course?.semester ?? semester}>
            {terms.map((t) => (
              <option key={t} value={t}>
                {semesterLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="swatches">
          <legend>색</legend>
          {courseColors.map((x) => (
            <label
              key={x.id}
              style={{ "--c": x.c, "--c2": x.c2 } as React.CSSProperties}
            >
              <input
                type="radio"
                name="color"
                value={x.id}
                checked={color === x.id}
                onChange={() => setColor(x.id)}
              />
              <span className="sr">{x.name}</span>
            </label>
          ))}
        </fieldset>
        <div className="form__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn btn--main">
            {course ? "저장" : "과목 만들기"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- LMS 과목 가져오기 ---------- */

export function LmsImport({
  lms,
  all,
  semester,
  onAdd,
  onClose,
}: {
  lms: NonNullable<Setup["lms"]>;
  all: Course[];
  semester: Semester;
  onAdd: (list: Course[]) => void;
  onClose: () => void;
}) {
  const have = new Set(all.map((c) => c.lmsId).filter(Boolean));
  const left = lms.courses.filter((c) => !have.has(c.id));
  const [pick, setPick] = useState<string[]>(left.map((c) => c.id));
  function add() {
    const made: Course[] = [];
    let pool = all.filter((c) => c.semester === semester);
    for (const c of left.filter((x) => pick.includes(x.id))) {
      const course: Course = {
        id: newId(),
        name: c.name,
        subject: "",
        color: nextColor(pool),
        semester,
        source: "lms",
        lmsId: c.id,
        createdAt: new Date().toISOString(),
      };
      made.push(course);
      pool = [...pool, course];
    }
    onAdd(made);
  }
  return (
    <Modal
      title="LMS 과목 가져오기"
      sub={`${lms.base.replace(/^https?:\/\//, "")}에서 찾은 수강 과목이에요. ${semesterLabel(semester)}에 넣어요.`}
      onClose={onClose}
    >
      {left.length ? (
        <>
          <ul className="checks checks--modal">
            {left.map((c) => {
              const on = pick.includes(c.id);
              return (
                <li key={c.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setPick(
                          on ? pick.filter((x) => x !== c.id) : [...pick, c.id],
                        )
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="form__actions">
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              취소
            </button>
            <button
              type="button"
              className="btn btn--main"
              disabled={!pick.length}
              onClick={add}
            >
              {pick.length}개 가져오기
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="modal__empty">
            LMS에서 찾은 과목은 이미 모두 가져왔어요.
          </p>
          <div className="form__actions">
            <button type="button" className="btn btn--main" onClick={onClose}>
              닫기
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ---------- 과목 카드 ---------- */

function CourseCard({
  course,
  lectures,
  onOpen,
  onEdit,
  onDelete,
}: {
  course: Course;
  lectures: Lecture[];
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const col = colorOf(course.color);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", off);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  return (
    <div
      className="ccard"
      style={{ "--c": col.c, "--c2": col.c2 } as React.CSSProperties}
      ref={box}
    >
      <button type="button" className="ccard__open" onClick={onOpen}>
        <span className="ccard__band" aria-hidden="true" />
        <span className="ccard__meta">
          {course.subject ||
            (course.source === "lms" ? "LMS에서 가져옴" : "직접 만든 과목")}
          {course.source === "lms" && course.subject && (
            <span className="tag">LMS</span>
          )}
        </span>
        <strong className="ccard__name">{course.name}</strong>
        <span className="ccard__foot">
          <span>회차 {lectures.length}개</span>
          <span>{cardState(lectures)}</span>
          <Icon name="arrow" />
        </span>
      </button>
      <button
        type="button"
        className="ccard__more icon-btn"
        aria-label={`${course.name} 메뉴`}
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
      >
        <Icon name="more" />
      </button>
      {menu && (
        <div className="menu" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => (setMenu(false), onEdit())}
          >
            이름·색 고치기
          </button>
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => (setMenu(false), onDelete())}
          >
            과목 지우기
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- 내 과목 ---------- */

export function Dashboard({
  name,
  semester,
  courses,
  hasAny,
  lms,
  lectures,
  onAdd,
  onImport,
  onOpen,
  onOpenNote,
  onEdit,
  onDelete,
}: {
  name: string;
  semester: Semester;
  courses: Course[];
  hasAny: boolean;
  lms: boolean;
  lectures: Lecture[];
  onAdd: () => void;
  onImport: () => void;
  onOpen: (c: Course) => void;
  onOpenNote: (l: Lecture) => void;
  onEdit: (c: Course) => void;
  onDelete: (c: Course) => void;
}) {
  const isNow = semester === currentSemester();
  return (
    <div className="home">
      <header className="home__head">
        <div>
          <p className="eyebrow">{semesterLabel(semester)}</p>
          <h1 tabIndex={-1}>{name ? `${name} 님의 과목` : "내 과목"}</h1>
          <p className="lede">
            과목을 고르면 그 과목의 강의 회차와 노트가 나와요.
          </p>
        </div>
        <div className="home__actions">
          {lms && (
            <button type="button" className="btn btn--line" onClick={onImport}>
              <Icon name="lms" /> LMS 과목 가져오기
            </button>
          )}
          <button type="button" className="btn btn--main" onClick={onAdd}>
            <Icon name="plus" /> 과목 추가
          </button>
        </div>
      </header>

      <h2 className="home__title">
        과목 <span>{courses.length}</span>
      </h2>
      {courses.length ? (
        <div className="cgrid">
          {courses.map((c) => (
            <CourseCard
              key={c.id}
              course={c}
              lectures={lectures.filter((l) => l.courseId === c.id)}
              onOpen={() => onOpen(c)}
              onEdit={() => onEdit(c)}
              onDelete={() => onDelete(c)}
            />
          ))}
          <button type="button" className="cadd" onClick={onAdd}>
            <Icon name="plus" />
            과목 추가
          </button>
        </div>
      ) : (
        <div className="empty">
          <div className="empty__art" aria-hidden="true">
            {[0.4, 0.75, 0.55, 1, 0.65, 0.85, 0.45, 0.7, 0.5].map((h, i) => (
              <i
                key={i}
                style={{ "--h": h, "--i": i } as React.CSSProperties}
              />
            ))}
          </div>
          <b>
            {hasAny
              ? `${semesterLabel(semester)}에는 아직 과목이 없어요`
              : isNow
                ? "첫 과목을 만들어 보세요"
                : "이 학기에는 과목이 없어요"}
          </b>
          <p>과목을 만든 뒤 강의 녹음을 올리면 시간대별 노트로 정리해요.</p>
          <div className="empty__actions">
            <button type="button" className="btn btn--main" onClick={onAdd}>
              <Icon name="plus" /> 과목 추가
            </button>
            {lms && (
              <button
                type="button"
                className="btn btn--line"
                onClick={onImport}
              >
                <Icon name="lms" /> LMS 과목 가져오기
              </button>
            )}
          </div>
        </div>
      )}

      <h2 className="home__title">최근 올린 강의</h2>
      {lectures.length > 0 && <AiUsage lists={lectures.map((l) => l.models)} scope="모든 과목" />}
      {lectures.length ? (
        <ul className="lrows">
          {[...lectures]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 4)
            .map((l) => {
              const c = courses.find((x) => x.id === l.courseId);
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    className="lrow lrow--link"
                    onClick={() => (l.status === "done" ? onOpenNote(l) : c && onOpen(c))}
                    title={l.status === "done" ? "노트 열기" : undefined}
                    style={
                      {
                        "--c": colorOf(c?.color ?? "violet").c,
                      } as React.CSSProperties
                    }
                  >
                    <span className="lrow__no">{l.sessionNo}</span>
                    <span className="lrow__main">
                      <b>{l.title}</b>
                      <span>
                        {c?.name ?? "다른 학기 과목"} ·{" "}
                        {l.date.replace(/-/g, ".")}
                      </span>
                      {l.status === "running" && <Progress l={l} />}
                    </span>
                    <ModelStack models={l.models} live={l.status === "running"} />
                    <span className={`chip chip--${l.status}`}>
                      {l.status === "running" ? `${Math.floor(l.progress ?? 0)}%` : statusLabel[l.status]}
                    </span>
                  </button>
                </li>
              );
            })}
        </ul>
      ) : (
        <div className="recent">
          <Icon name="file" />
          <p>
            아직 올린 강의가 없어요. 과목에서 <b>강의 올리기</b>를 누르면 처리
            상황과 완성된 노트가 여기에 모여요.
          </p>
        </div>
      )}
    </div>
  );
}

/** 과목 카드 아랫줄: 만드는 중·실패가 있으면 그것을, 아니면 완성된 노트 수 */
function cardState(list: Lecture[]) {
  const n = (st: Lecture["status"]) => list.filter((l) => l.status === st).length;
  const busy = n("running") + n("queued");
  const failed = n("failed");
  const done = n("done");
  const parts = [busy && `만드는 중 ${busy}개`, failed && `실패 ${failed}개`].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  return done ? `노트 ${done}개 완성` : "아직 노트 없음";
}

/* ---------- 과목 한 개 ---------- */

export const statusLabel: Record<Lecture["status"], string> = {
  queued: "처리 대기",
  running: "정리 중",
  done: "노트 완성",
  failed: "멈춤",
};

/** 회차 줄 아래에 붙는 진행 상황: 단계·진행 막대, 멈췄으면 이유와 다시 하기 */
function Progress({ l, onRetry }: { l: Lecture; onRetry?: (l: Lecture) => void }) {
  const eta = useEta(l.id, l.progress, l.status === "running");
  if (l.status === "running" || l.status === "queued") {
    const pct = Math.max(2, Math.min(100, l.progress ?? 0));
    return (
      <span className="lprog">
        <span className="lprog__text">
          {l.status === "queued" ? l.message || "노트 엔진이 켜지면 시작해요" : stageLabel(l.stage)}
          {l.status === "running" && (
            <em>
              {Math.floor(l.progress ?? 0)}%{eta ? ` · 약 ${eta}분 남음` : ""}
            </em>
          )}
        </span>
        <span
          className="lprog__bar"
          role="progressbar"
          aria-label={`${l.sessionNo}회차 진행`}
          aria-valuenow={Math.floor(l.progress ?? 0)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${l.status === "queued" ? 0 : pct}%` }} />
        </span>
        {l.status === "running" && l.message && <span className="lprog__note">{l.message}</span>}
      </span>
    );
  }
  if (l.status === "failed")
    return (
      <span className="lprog lprog--failed">
        <span className="lprog__note">{l.message || "처리하다가 멈췄어요."}</span>
        {onRetry && (
          <button type="button" className="btn btn--ghost btn--tiny" onClick={() => onRetry(l)}>
            다시 하기
          </button>
        )}
      </span>
    );
  return l.message ? <span className="lprog__note">{l.message}</span> : null;
}

export function CoursePage({
  course,
  lectures,
  onBack,
  onUpload,
  onRemove,
  onRetry,
  onOpenNote,
  onAsk,
  engine,
}: {
  course: Course;
  lectures: Lecture[];
  onBack: () => void;
  onUpload: () => void;
  onRemove: (l: Lecture) => void;
  onRetry: (l: Lecture) => void;
  onOpenNote: (l: Lecture) => void;
  onAsk: () => void;
  engine?: React.ReactNode;
}) {
  const col = colorOf(course.color);
  return (
    <div
      className="home"
      style={{ "--c": col.c, "--c2": col.c2 } as React.CSSProperties}
    >
      <button type="button" className="back" onClick={onBack}>
        <Icon name="back" /> 내 과목
      </button>
      <header className="home__head">
        <div>
          <p className="eyebrow eyebrow--course">
            <span className="dot" aria-hidden="true" />
            {course.subject || semesterLabel(course.semester)}
          </p>
          <h1 tabIndex={-1}>{course.name}</h1>
          <p className="lede">
            회차 {lectures.length}개 ·{" "}
            {course.source === "lms" ? "LMS 과목" : "직접 만든 과목"}
          </p>
        </div>
        <div className="home__actions">
          <button
            type="button"
            className="btn btn--line"
            disabled={!lectures.some(canAsk)}
            title={
              lectures.some(canAsk)
                ? undefined
                : lectures.some((l) => l.sample)
                  ? "샘플 노트에는 질문할 수 없어요. 강의를 올려 노트를 만들면 쓸 수 있어요"
                  : lectures.some((l) => l.status === "done")
                    ? "외부 AI를 끄고 올린 강의에는 질문할 수 없어요"
                    : "노트가 생기면 쓸 수 있어요"
            }
            onClick={onAsk}
          >
            <Icon name="ask" /> 과목 전체에 질문
          </button>
          <button type="button" className="btn btn--main" onClick={onUpload}>
            <Icon name="plus" /> 강의 올리기
          </button>
        </div>
      </header>
      <h2 className="home__title">
        강의 회차 <span>{lectures.length}</span>
      </h2>
      {lectures.length > 0 && engine}
      {lectures.length > 0 && <AiUsage lists={lectures.map((l) => l.models)} scope="이 과목" />}
      {lectures.length > 0 && (
        <ul className="lrows">
          {[...lectures]
            .sort((a, b) => a.sessionNo - b.sessionNo)
            .map((l) => (
              <li
                key={l.id}
                className={`lrow${l.status === "done" ? " lrow--done" : ""}`}
                onClick={(e) => {
                  // 줄 아무 데나 누르면 노트로. 지우기 같은 단추는 제 일만 한다
                  if (l.status !== "done" || (e.target as Element).closest("button, a, input")) return;
                  onOpenNote(l);
                }}
              >
                <span className="lrow__no">{l.sessionNo}</span>
                <span className="lrow__main">
                  {l.status === "done" ? (
                    <button type="button" className="lrow__open" onClick={() => onOpenNote(l)}>
                      {l.title}
                      <Icon name="arrow" />
                    </button>
                  ) : (
                    <b>{l.title}</b>
                  )}
                  <span>
                    {l.date.replace(/-/g, ".")}
                    {l.audio.seconds
                      ? ` · ${duration(l.audio.seconds)} 녹음`
                      : ""}
                    {l.material ? ` · ${l.material.name}` : " · 강의자료 없음"}
                  </span>
                  <Progress l={l} onRetry={onRetry} />
                </span>
                <ModelStack models={l.models} live={l.status === "running"} />
                <span className={`chip chip--${l.status}`}>
                  {statusLabel[l.status]}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`${l.sessionNo}회차 지우기`}
                  onClick={() => onRemove(l)}
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
        </ul>
      )}
      {lectures.length > 0 ? null : (
        <div className="empty">
          <div className="empty__art" aria-hidden="true">
            {[0.4, 0.75, 0.55, 1, 0.65, 0.85, 0.45, 0.7, 0.5].map((h, i) => (
              <i
                key={i}
                style={{ "--h": h, "--i": i } as React.CSSProperties}
              />
            ))}
          </div>
          <b>아직 올린 강의가 없어요</b>
          <p>강의 녹음과 그날 강의자료를 올리면 시간대별 노트로 정리해요.</p>
          <div className="empty__actions">
            <button type="button" className="btn btn--main" onClick={onUpload}>
              <Icon name="plus" /> 강의 올리기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ConfirmDelete({
  course,
  count,
  onYes,
  onClose,
}: {
  course: Course;
  count: number;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title={`'${course.name}' 과목을 지울까요?`}
      sub={
        count
          ? `올린 강의 ${count}개와 앱에 옮겨 둔 녹음·자료도 함께 지워져요. 되돌릴 수 없어요.`
          : "과목만 목록에서 빠져요. 아직 이 과목에 올린 강의는 없어요."
      }
      onClose={onClose}
    >
      <div className="form__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn btn--danger" onClick={onYes}>
          지우기
        </button>
      </div>
    </Modal>
  );
}

export function ConfirmLecture({
  lecture,
  onYes,
  onClose,
}: {
  lecture: Lecture;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title={`${lecture.sessionNo}회차를 지울까요?`}
      sub={`'${lecture.title}'와 앱에 옮겨 둔 녹음·자료를 지워요. 원래 파일은 그대로 남아요.`}
      onClose={onClose}
    >
      <div className="form__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          취소
        </button>
        <button type="button" className="btn btn--danger" onClick={onYes}>
          지우기
        </button>
      </div>
    </Modal>
  );
}
