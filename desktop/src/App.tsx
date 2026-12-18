import { useEffect, useRef, useState, type ReactNode } from "react";
import { desktop, isPreview } from "./bridge";
import { aiReady, blank, stepColors, steps, type Setup } from "./setup";
import { Ai } from "./steps/Ai";
import { PcCheck, Welcome } from "./steps/Basics";
import { Done } from "./steps/Done";
import { Lms, Notion } from "./steps/Links";
import { Stt } from "./steps/Stt";
import { Ext, Shell } from "./ui";
import Workspace, { finish } from "./Workspace";

const heads: { title: string; lede: ReactNode }[] = [
  {
    title: "강의 녹음을 시간대별 노트로 만들 준비를 해요",
    lede: "꼭 정해야 하는 건 AI 연결과 받아쓰기 방식 두 가지예요. 나머지는 건너뛰고 나중에 해도 돼요.",
  },
  {
    title: "이 PC로 무엇을 할 수 있는지 볼게요",
    lede: "받아쓰기를 이 PC에서 할 수 있는지 사양으로 판단해요.",
  },
  {
    title: "노트를 정리할 AI를 연결해요",
    lede: "받아쓴 글과 강의자료를 시간대별로 나누고 정리하는 데 써요.",
  },
  {
    title: "녹음을 어디서 받아쓸지 골라요",
    lede: "PC 사양을 보고 하나를 골라 두었어요. 그대로 다음을 눌러도 돼요.",
  },
  {
    title: "학교 LMS에서 강의자료를 가져와요",
    lede: "Canvas를 연결하면 주차학습·공지·게시판의 PDF와 PPT를 앱에서 바로 고를 수 있어요.",
  },
  {
    title: "노트를 내보낼 곳을 정해요",
    lede: "다 만든 노트를 노션 페이지로 보낼 수 있어요. velog와 마크다운은 설정 없이 돼요.",
  },
  {
    title: "준비가 끝났어요",
    lede: "아래 내용으로 시작해요. 언제든 설정에서 바꿀 수 있어요.",
  },
];

export default function App() {
  const [s, setS] = useState<Setup | null>(null);
  const [fresh, setFresh] = useState(false);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    desktop
      .getSetup()
      .then((saved) => setS({ ...blank, ...(saved as Partial<Setup>) }));
  }, []);

  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    main.current
      ?.querySelector<HTMLElement>("h1")
      ?.focus({ preventScroll: true });
  }, [s?.step]);

  if (!s) return <div className="boot" />;

  const update = (patch: Partial<Setup>) =>
    setS((cur) => {
      const next = { ...(cur ?? blank), ...patch };
      desktop.saveSetup(next as unknown as Record<string, unknown>);
      return next;
    });

  const step = s.step;
  const last = steps.length - 1;
  const optional = steps[step].need === "선택";
  const canNext =
    step === 1
      ? !!s.hw
      : step === 2
        ? aiReady(s)
        : step === 3
          ? !!s.stt.mode
          : true;
  const filled = (k: number) =>
    k === 4 ? !!s.lms : k === 5 ? !!s.notion : true;

  const go = (to: number) => update({ step: to });
  const next = (skip = false) =>
    update({
      step: Math.min(step + 1, last),
      marks: { ...s.marks, [step]: skip ? "skipped" : "done" },
    });

  if (s.finished)
    return (
      <Workspace
        s={s}
        update={update}
        fresh={fresh}
        reopen={(to = last) => {
          setFresh(false);
          update({ finished: false, step: to });
        }}
      />
    );
  // 이 PC에서 받아쓰거나 검색하면 설정을 마친 뒤 모델을 받는다
  const local =
    s.stt.mode === "gpu" || s.stt.mode === "cpu" || s.stt.search === "local";

  return (
    <Shell>
      <nav className="rail" aria-label="설정 단계">
        <ol>
          {steps.map((x, k) => {
            const state =
              k === step
                ? "is-now"
                : s.marks[k] === "skipped" && !filled(k)
                  ? "is-skip"
                  : s.marks[k]
                    ? "is-done"
                    : "";
            const reach = k <= step || !!s.marks[k] || !!s.marks[k - 1];
            return (
              <li
                key={x.title}
                className={state}
                style={{ "--c": stepColors[k] } as React.CSSProperties}
              >
                <button
                  type="button"
                  disabled={!reach}
                  aria-current={k === step ? "step" : undefined}
                  onClick={() => go(k)}
                >
                  <span className="rail__num" aria-hidden="true">
                    {state === "is-done" ? "✓" : state === "is-skip" ? "–" : k}
                  </span>
                  <span className="rail__title">{x.title}</span>
                  {x.need && (
                    <span
                      className={`rail__need${x.need === "필수" ? " is-must" : ""}`}
                    >
                      {x.need}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        <p className="rail__foot">
          중간에 꺼도 여기서 이어서 시작해요.
          <span className="rail__lic">
            AGPL-3.0 · <Ext href="https://github.com/FreakRYU/graduation-project/blob/main/THIRD_PARTY_NOTICES.md">오픈소스 라이선스</Ext>
          </span>
          {isPreview && (
            <span className="preview">
              화면 미리보기 · 실제로 연결하지 않아요
            </span>
          )}
        </p>
      </nav>

      <main
        className="main"
        ref={main}
        style={{ "--c": stepColors[step] } as React.CSSProperties}
      >
        <div className="page" key={step}>
          <p className="eyebrow">
            {step > 0 && step < last
              ? `${step} / ${last - 1}`
              : "다시노트 설정"}
            {steps[step].need && steps[step].need !== "자동" && (
              <em
                className={steps[step].need === "필수" ? "is-must" : undefined}
              >
                {steps[step].need}
              </em>
            )}
          </p>
          <h1 tabIndex={-1}>{heads[step].title}</h1>
          <p className="lede">{heads[step].lede}</p>
          <div className="body">
            {step === 0 && <Welcome />}
            {step === 1 && <PcCheck s={s} set={update} />}
            {step === 2 && <Ai s={s} set={update} />}
            {step === 3 && <Stt s={s} set={update} />}
            {step === 4 && <Lms s={s} set={update} />}
            {step === 5 && <Notion s={s} set={update} />}
            {step === 6 && <Done s={s} go={go} />}
          </div>
        </div>

        <footer className="bar">
          {step > 0 && (
            <button
              type="button"
              className="btn btn--line"
              onClick={() => go(step - 1)}
            >
              이전
            </button>
          )}
          <span className="bar__gap" />
          {step === 2 && !canNext && (
            <span className="bar__hint">
              키를 한 곳 이상 연결하면 다음으로 갈 수 있어요
            </span>
          )}
          {step < last ? (
            optional && !filled(step) ? (
              <button
                type="button"
                className="btn btn--main"
                onClick={() => next(true)}
              >
                나중에 하기
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--main"
                disabled={!canNext}
                onClick={() => next()}
              >
                {step === 0 ? "시작하기" : "다음"}
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn btn--main"
              onClick={() =>
                finish(s).then(() => {
                  setFresh(local);
                  update({ finished: true });
                })
              }
            >
              {local ? "필요한 모델 받으러 가기" : "첫 강의 올리러 가기"}
            </button>
          )}
        </footer>
      </main>
    </Shell>
  );
}
