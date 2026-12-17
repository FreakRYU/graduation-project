import { useEffect, useRef, useState } from "react";
import { AskPage } from "./AskPage";
import { desktop, isPreview, type AskCite } from "./bridge";
import {
  currentSemester,
  newId,
  nextColor,
  semesterLabel,
  semesters,
  type Course,
  type Semester,
} from "./courses";
import { Downloads, Engine, percent, useDownloads, useWorker } from "./Downloads";
import { UpdatePill } from "./UpdatePill";
import { ThemeToggle } from "./theme";
import {
  ConfirmDelete,
  ConfirmLecture,
  CourseForm,
  CoursePage,
  Dashboard,
  LmsImport,
} from "./Home";
import type { Lecture } from "./lectures";
import { NoteView } from "./NoteView";
import { Upload } from "./Upload";
import type { Setup } from "./setup";
import { Shell } from "./ui";

async function loadCourses(): Promise<Course[]> {
  const list = await desktop.getCourses().catch(() => []);
  return Array.isArray(list) ? (list as Course[]) : [];
}

/** 설정을 마칠 때: LMS 에서 체크한 과목을 이번 학기 과목으로 만든다(이미 있으면 건너뜀) */
export async function finish(s: Setup) {
  if (!s.lms?.picked.length) return;
  const list = await loadCourses();
  const have = new Set(list.map((c) => c.lmsId));
  const semester = currentSemester();
  let pool = list.filter((c) => c.semester === semester);
  const made: Course[] = [];
  for (const c of s.lms.courses.filter(
    (x) => s.lms!.picked.includes(x.id) && !have.has(x.id),
  )) {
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
  if (made.length) await desktop.saveCourses([...list, ...made]);
}

type Overlay =
  | { kind: "add" }
  | { kind: "edit"; course: Course }
  | { kind: "delete"; course: Course }
  | { kind: "lms" }
  | { kind: "lecture"; lecture: Lecture }
  | null;

export default function Workspace({
  s,
  update,
  reopen,
  fresh,
}: {
  s: Setup;
  update: (patch: Partial<Setup>) => void;
  /** 설정 다시 열기. step 을 주면 그 단계로 */
  reopen: (step?: number) => void;
  /** 방금 설정을 마쳤으면 내려받기 화면부터 */
  fresh?: boolean;
}) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [semester, setSemester] = useState<Semester>(currentSemester());
  const [open, setOpen] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [toast, setToast] = useState("");
  const [noteId, setNoteId] = useState<string | null>(null);
  /** 질문의 근거를 눌러 연 노트면 그 근거(노트를 닫으면 질문으로 돌아간다) */
  const [cite, setCite] = useState<AskCite | null>(null);
  const [view, setView] = useState<"home" | "dl" | "upload" | "note" | "ask">(
    fresh ? "dl" : "home",
  );
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const dl = useDownloads();
  const engine = useWorker();
  const timer = useRef(0);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    loadCourses().then(setCourses);
    desktop
      .getLectures()
      .then((l) => setLectures(Array.isArray(l) ? (l as Lecture[]) : []))
      .catch(() => {});
    // 노트 엔진이 진행 상황을 고칠 때마다 목록 전체가 온다
    return desktop.onLectures((l) => Array.isArray(l) && setLectures(l as Lecture[]));
  }, []);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    main.current
      ?.querySelector<HTMLElement>("h1")
      ?.focus({ preventScroll: true });
  }, [open, semester, view, noteId, courses === null]);

  if (!courses) return <div className="boot" />;

  const save = (next: Course[]) => {
    setCourses(next);
    desktop.saveCourses(next);
  };
  const say = (text: string) => {
    setToast(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(""), 3600);
  };

  const course = view === "dl" ? undefined : courses.find((c) => c.id === open);
  const noteLecture = view === "note" ? lectures.find((l) => l.id === noteId) : undefined;
  const openNote = (l: Lecture) => {
    setOpen(l.courseId);
    setNoteId(l.id);
    setCite(null);
    setView("note");
  };
  const openCite = (c: AskCite) => {
    setNoteId(c.lectureId);
    setCite(c);
    setView("note");
  };
  const courseLectures = course
    ? lectures.filter((l) => l.courseId === course.id)
    : [];
  const dlPending = !!dl && dl.items.length > 0 && !dl.allDone;
  const list = courses
    .filter((c) => c.semester === semester)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const bar = (
    <>
      <nav className="crumbs" aria-label="현재 위치">
        <button
          type="button"
          className={course || view === "dl" ? undefined : "is-now"}
          onClick={() => {
            setOpen(null);
            setView("home");
          }}
        >
          내 과목
        </button>
        {view === "dl" && (
          <>
            <span aria-hidden="true">/</span>
            <span className="is-now">모델 받기</span>
          </>
        )}
        {course && (
          <>
            <span aria-hidden="true">/</span>
            {view === "upload" || view === "ask" || noteLecture ? (
              <>
                <button type="button" onClick={() => setView("home")}>
                  {course.name}
                </button>
                <span aria-hidden="true">/</span>
                <span className="is-now">{noteLecture ? `${noteLecture.sessionNo}회차 노트` : view === "ask" ? "질문" : "강의 올리기"}</span>
              </>
            ) : (
              <span className="is-now">{course.name}</span>
            )}
          </>
        )}
      </nav>
      <span className="title__gap" />
      {isPreview && <span className="preview preview--bar">화면 미리보기</span>}
      {dlPending && view !== "dl" && (
        <button
          type="button"
          className={`title__btn dl-pill${dl.running ? " is-run" : ""}`}
          onClick={() => setView("dl")}
        >
          <span
            className="dl-pill__ring"
            style={{ "--p": percent(dl) } as React.CSSProperties}
            aria-hidden="true"
          />
          {dl.running
            ? `모델 받는 중 ${percent(dl)}%`
            : percent(dl) > 0
              ? `모델 받기 멈춤 ${percent(dl)}%`
              : "모델 받기 전"}
        </button>
      )}
      <UpdatePill />
      {!course && view === "home" && (
        <label className="term">
          <span className="sr">학기</span>
          <select
            value={semester}
            onChange={(e) => setSemester(e.target.value as Semester)}
          >
            {semesters(courses).map((t) => (
              <option key={t} value={t}>
                {semesterLabel(t)}
              </option>
            ))}
          </select>
        </label>
      )}
      <ThemeToggle />
      <button type="button" className="title__btn" onClick={() => reopen()}>
        설정
      </button>
    </>
  );

  return (
    <Shell bar={bar} one>
      <main className="main" ref={main}>
        {noteLecture ? (
          <div className="page page--wide" key={noteLecture.id}>
            <NoteView
              lecture={noteLecture}
              course={course}
              setup={s}
              update={update}
              jump={cite}
              backTo={cite ? "질문으로 돌아가기" : undefined}
              onBack={() => setView(cite ? "ask" : "home")}
            />
          </div>
        ) : view === "ask" && course ? (
          <div className="page page--wide page--ask" key={`ask-${course.id}`}>
            <AskPage course={course} lectures={courseLectures} onBack={() => setView("home")} onCite={openCite} />
          </div>
        ) : view === "upload" && course ? (
          <Upload
            key={course.id}
            course={course}
            setup={s}
            lectures={courseLectures}
            onCancel={() => setView("home")}
            onDone={(l) => {
              setLectures((cur) => (cur.some((x) => x.id === l.id) ? cur : [...cur, l]));
              setView("home");
              say(
                engine?.state === "ready"
                  ? `${l.sessionNo}회차를 올렸어요. 지금부터 노트를 만들어요.`
                  : `${l.sessionNo}회차를 올렸어요. 노트 엔진이 켜지면 바로 만들기 시작해요.`,
              );
            }}
          />
        ) : view === "dl" ? (
          <Downloads
            st={dl}
            onBrowse={() => setView("home")}
            onChangeStt={() => reopen(3)}
          />
        ) : (
          <div className="page page--wide" key={course?.id ?? semester}>
            {course ? (
              <CoursePage
                course={course}
                lectures={courseLectures}
                onBack={() => setOpen(null)}
                onUpload={() => setView("upload")}
                onRemove={(l) => setOverlay({ kind: "lecture", lecture: l })}
                onRetry={(l) => desktop.retryLecture(l.id)}
                onOpenNote={openNote}
                onAsk={() => setView("ask")}
                engine={engine && engine.state !== "ready" ? <Engine /> : null}
              />
            ) : (
              <Dashboard
                name={s.lms?.user ?? ""}
                semester={semester}
                courses={list}
                hasAny={courses.length > 0}
                lms={!!s.lms}
                lectures={lectures.filter((l) =>
                  list.some((c) => c.id === l.courseId),
                )}
                onAdd={() => setOverlay({ kind: "add" })}
                onImport={() => setOverlay({ kind: "lms" })}
                onOpen={(c) => setOpen(c.id)}
                onOpenNote={openNote}
                onEdit={(c) => setOverlay({ kind: "edit", course: c })}
                onDelete={(c) => setOverlay({ kind: "delete", course: c })}
              />
            )}
          </div>
        )}
      </main>

      {(overlay?.kind === "add" || overlay?.kind === "edit") && (
        <CourseForm
          course={overlay.kind === "edit" ? overlay.course : undefined}
          semester={semester}
          all={courses}
          onClose={() => setOverlay(null)}
          onSave={(c) => {
            const exists = courses.some((x) => x.id === c.id);
            save(
              exists
                ? courses.map((x) => (x.id === c.id ? c : x))
                : [...courses, c],
            );
            setOverlay(null);
            if (c.semester !== semester) setSemester(c.semester);
            say(exists ? "과목을 고쳤어요." : `'${c.name}' 과목을 만들었어요.`);
          }}
        />
      )}
      {overlay?.kind === "delete" && (
        <ConfirmDelete
          course={overlay.course}
          count={
            lectures.filter((l) => l.courseId === overlay.course.id).length
          }
          onClose={() => setOverlay(null)}
          onYes={() => {
            save(courses.filter((x) => x.id !== overlay.course.id));
            setLectures((cur) =>
              cur.filter((l) => l.courseId !== overlay.course.id),
            );
            desktop.removeCourseLectures(overlay.course.id);
            setOverlay(null);
            if (open === overlay.course.id) setOpen(null);
            say(`'${overlay.course.name}' 과목을 지웠어요.`);
          }}
        />
      )}
      {overlay?.kind === "lecture" && (
        <ConfirmLecture
          lecture={overlay.lecture}
          onClose={() => setOverlay(null)}
          onYes={() => {
            setLectures((cur) =>
              cur.filter((l) => l.id !== overlay.lecture.id),
            );
            desktop.removeLecture(overlay.lecture.id);
            setOverlay(null);
            say(`${overlay.lecture.sessionNo}회차를 지웠어요.`);
          }}
        />
      )}
      {overlay?.kind === "lms" && s.lms && (
        <LmsImport
          lms={s.lms}
          all={courses}
          semester={semester}
          onClose={() => setOverlay(null)}
          onAdd={(made) => {
            save([...courses, ...made]);
            setOverlay(null);
            say(`LMS 과목 ${made.length}개를 가져왔어요.`);
          }}
        />
      )}
      <div
        className={`toast${toast ? " is-on" : ""}`}
        role="status"
        aria-live="polite"
      >
        {toast}
      </div>
    </Shell>
  );
}
