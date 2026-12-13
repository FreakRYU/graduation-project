// 과목 전체에 질문: 위는 물은 것과 답, 아래는 질문 칸. 답에 붙은 번호를 누르면 그 시각의 노트로 간다.
// 물은 것과 답은 앱(main)이 들고 있어서, 답을 기다리는 동안 다른 화면에 다녀와도 이어진다.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { desktop, type Ask, type AskCite, type Asks } from "./bridge";
import { colorOf, type Course } from "./courses";
import { Icon } from "./Home";
import type { Lecture } from "./lectures";
import { html } from "./noteParts";

/** 답의 [1] 을 누를 수 있는 번호로 바꾼다. 코드 안의 a[1] 같은 글자는 건드리지 않는다 */
function withRefs(md: string, cites: AskCite[]) {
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

function Answer({ a, lectures, onCite }: { a: Ask; lectures: Lecture[]; onCite: (c: AskCite) => void }) {
  // 긴 섹션은 여러 조각으로 나눠 찾기 때문에 같은 시각의 근거가 여러 번 나온다. 아래 목록에서는 하나로 묶는다
  const groups: AskCite[][] = [];
  for (const c of a.citations) {
    const same = groups.find((g) => g[0].lectureId === c.lectureId && g[0].kind === c.kind && g[0].label === c.label);
    if (same) same.push(c);
    else groups.push([c]);
  }
  const out = useMemo(() => (a.abstained ? "" : withRefs(a.answer, a.citations)), [a]);
  if (a.abstained)
    return (
      <div className="qa__a qa__a--held">
        <p>노트와 강의자료에서 답을 찾지 못했어요. 수업에서 쓴 말로 바꿔서 다시 물어보세요.</p>
      </div>
    );
  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    const ref = el.closest<HTMLElement>("[data-ref]")?.dataset.ref;
    if (ref) {
      const c = a.citations.find((x) => x.ref === Number(ref));
      if (c && lectures.some((l) => l.id === c.lectureId)) onCite(c);
      return;
    }
    const link = el.closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href") || "";
    if (/^https?:\/\//.test(href)) desktop.openUrl(href);
  };
  return (
    <div className="qa__a">
      <div className="prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: out }} />
      <ul className="qa__cites" aria-label="근거">
        {groups.map((g) => {
          const c = g[0];
          const l = lectures.find((x) => x.id === c.lectureId);
          return (
            <li key={c.ref}>
              <button type="button" disabled={!l} onClick={() => onCite(c)} title={l ? `${l.title} 노트 열기` : "지운 강의예요"}>
                <b>{g.map((x) => x.ref).join(" · ")}</b>
                {c.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AskPage({
  course,
  lectures,
  onBack,
  onCite,
}: {
  course: Course;
  lectures: Lecture[];
  onBack: () => void;
  onCite: (c: AskCite) => void;
}) {
  const [asks, setAsks] = useState<Asks | null>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const col = colorOf(course.color);
  const usable = lectures.filter(canAsk);
  const closed = lectures.filter((l) => l.status === "done" && !l.sample && l.options.allowExternalLlm === false).length;

  useEffect(() => {
    let alive = true;
    desktop.getAsks(course.id).then((v) => alive && setAsks(v));
    const off = desktop.onAsks((v) => v.courseId === course.id && setAsks(v));
    return () => {
      alive = false;
      off();
    };
  }, [course.id]);

  const count = (asks?.list.length ?? 0) + (asks?.pending || asks?.failed ? 1 : 0);
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: "end" });
  }, [count, asks?.pending, asks?.failed]);

  // 질문 칸은 쓴 만큼 늘어난다
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.style.height = "auto";
    b.style.height = `${Math.min(b.scrollHeight + 2, 160)}px`;
  }, [q]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || asks?.pending) return;
    setErr("");
    if (t === q.trim()) setQ("");
    const r = await desktop.ask(course.id, t);
    if (r.error) {
      setErr(r.error);
      setQ((cur) => cur || t); // 다시 물을 수 있게 적은 질문을 돌려놓는다
    }
  };

  return (
    <div className="home qa" style={{ "--c": col.c, "--c2": col.c2 } as React.CSSProperties}>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="back" /> {course.name}
      </button>
      <header className="home__head">
        <div>
          <h1 tabIndex={-1}>과목 전체에 질문</h1>
          <p className="lede">
            노트 {usable.length}개와 강의자료에서 답을 찾아요.
            {closed > 0 && ` 외부 AI를 끄고 올린 강의 ${closed}개는 빼고 찾아요.`}
          </p>
        </div>
        {count > 0 && !asks?.pending && (
          <div className="home__actions">
            <button
              type="button"
              className="btn btn--line"
              onClick={() => window.confirm("이 과목의 질문과 답을 모두 지울까요?") && desktop.clearAsks(course.id)}
            >
              <Icon name="trash" /> 기록 지우기
            </button>
          </div>
        )}
      </header>

      <div className="qa__list">
        {asks && !count && (
          <div className="qa__empty">
            <p>이렇게 물어볼 수 있어요</p>
            {usable.slice(-3).map((l) => (
              <button key={l.id} type="button" onClick={() => send(`${l.title}에서 가장 중요한 내용은 뭐야?`)}>
                {l.title}에서 가장 중요한 내용은 뭐야?
              </button>
            ))}
          </div>
        )}
        {asks?.list.map((a) => (
          <article key={a.id} className="qa__item">
            <p className="qa__q">{a.q}</p>
            <Answer a={a} lectures={lectures} onCite={onCite} />
          </article>
        ))}
        {asks?.pending && (
          <article className="qa__item">
            <p className="qa__q">{asks.pending.q}</p>
            <div className="qa__a qa__a--wait" role="status">
              <i />
              <i />
              <i />
              <span>노트에서 답을 찾는 중…</span>
            </div>
          </article>
        )}
        {asks?.failed && !asks.pending && (
          <article className="qa__item">
            <p className="qa__q">{asks.failed.q}</p>
            <div className="qa__a qa__a--held" role="alert">
              <p>{asks.failed.error}</p>
              <button type="button" className="btn btn--ghost btn--tiny" onClick={() => send(asks.failed!.q)}>
                다시 묻기
              </button>
            </div>
          </article>
        )}
        <div ref={end} className="qa__end" />
      </div>

      <form
        className="qa__form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(q);
        }}
      >
        {err && (
          <p className="qa__err" role="alert">
            {err}
          </p>
        )}
        <div className="qa__box">
          <textarea
            ref={box}
            rows={1}
            value={q}
            maxLength={2000}
            placeholder="수업 내용을 물어보세요"
            aria-label="질문"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              // 한글을 조합하는 중의 Enter 는 글자를 확정하는 것이라 보내지 않는다
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(q);
              }
            }}
          />
          <button type="submit" className="btn btn--main" disabled={!q.trim() || !!asks?.pending}>
            질문하기
          </button>
        </div>
        <small>질문과 관련된 노트 글은 연결해 둔 AI 서비스로 보내져요. 답이 틀릴 수 있으니 근거를 확인하세요.</small>
      </form>
    </div>
  );
}

/** 질문에 쓸 수 있는 강의: 다 만들었고, 샘플이 아니고, 외부 AI 를 켜고 올린 것 */
export const canAsk = (l: Lecture) => l.status === "done" && !l.sample && l.options.allowExternalLlm !== false;
