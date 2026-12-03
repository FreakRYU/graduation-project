import { useEffect, useState } from "react";
import { desktop, type DlId, type DlItem, type DlStatus, type WorkerStatus } from "./bridge";
import { Msg } from "./ui";

const names: Record<DlId, { name: string; model: string; color: string }> = {
  whisper: {
    name: "받아쓰기 모델",
    model: "Whisper large-v3-turbo",
    color: "#ffc20e",
  },
  cuda: {
    name: "GPU 가속 라이브러리",
    model: "NVIDIA cuBLAS · cuDNN",
    color: "#8cc63f",
  },
  embed: { name: "검색 모델", model: "BGE-M3", color: "#1f5bd8" },
  rerank: {
    name: "다시 고르기 모델",
    model: "bge-reranker-v2-m3",
    color: "#e5195e",
  },
};

export function size(n: number) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  return n <= 0 ? "0 MB" : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
}
function time(sec: number) {
  if (!isFinite(sec) || sec <= 0) return "";
  if (sec < 60) return "1분 안에";
  const m = Math.round(sec / 60);
  return m < 60
    ? `약 ${m}분 남음`
    : `약 ${Math.floor(m / 60)}시간 ${m % 60}분 남음`;
}

/** 내려받기 상태를 구독한다. 화면 어디서든 같은 값을 본다 */
export function useDownloads() {
  const [st, setSt] = useState<DlStatus | null>(null);
  useEffect(() => {
    let live = true;
    desktop.dlStatus().then((s) => live && setSt(s));
    const off = desktop.onDl((s) => live && setSt(s));
    return () => {
      live = false;
      off();
    };
  }, []);
  return st;
}

/** AI 워커(받아쓰기·정리·검색을 하는 프로그램) 상태 */
export function useWorker() {
  const [st, setSt] = useState<WorkerStatus | null>(null);
  useEffect(() => {
    let live = true;
    desktop.workerStatus().then((s) => live && setSt(s));
    const off = desktop.onWorker((s) => live && setSt(s));
    return () => {
      live = false;
      off();
    };
  }, []);
  return st;
}

export function Engine() {
  const w = useWorker();
  if (!w) return null;
  const h = w.worker.health;
  const step =
    w.llm.state !== "ready" ? "무료 AI 연결" : w.pg.state !== "ready" ? "노트 저장소" : w.server.state !== "ready" ? "노트 서버" : "AI 워커";
  const text = {
    off: "꺼져 있어요",
    starting: `켜는 중이에요 · ${step} 준비 중`,
    ready: h?.stt === "api" ? "준비됐어요 · 받아쓰기는 API로 해요" : "준비됐어요 · 받은 모델로 이 PC에서 받아써요",
    failed: "켜지 못했어요",
  }[w.state];
  const error = w.llm.error || w.pg.error || w.server.error || w.worker.error;
  return (
    <div className={`engine is-${w.state}`} role="status">
      <span className="engine__dot" aria-hidden="true" />
      <div>
        <p>
          <b>노트 엔진</b> {text}
        </p>
        {error && <p className="engine__err">{error}</p>}
      </div>
      {(w.state === "failed" || w.state === "off") && (
        <button type="button" className="btn btn--ghost btn--tiny" onClick={() => desktop.workerRestart()}>
          다시 켜기
        </button>
      )}
    </div>
  );
}

/** 꼭 받아야 할 것(선택 항목 중 끈 것은 뺌) */
export const todoOf = (st: DlStatus) =>
  st.items.filter((x) => !x.optional || x.on);
export function percent(st: DlStatus) {
  const list = todoOf(st);
  const all = list.reduce((n, x) => n + x.size, 0);
  return all
    ? Math.floor((list.reduce((n, x) => n + x.got, 0) / all) * 100)
    : 100;
}

function Row({
  x,
  busy,
  onToggle,
}: {
  x: DlItem;
  busy: boolean;
  onToggle: (on: boolean) => void;
}) {
  const n = names[x.id];
  const off = x.optional && !x.on;
  const pct = Math.floor((x.got / x.size) * 100);
  const state =
    x.state === "done"
      ? "받았어요"
      : x.state === "unpack"
        ? "압축 푸는 중"
        : x.state === "run"
          ? [
              `${pct}%`,
              x.speed ? `${size(x.speed)}/초` : "",
              time((x.size - x.got) / x.speed),
            ]
              .filter(Boolean)
              .join(" · ")
          : x.state === "error"
            ? "받지 못했어요"
            : x.state === "paused"
              ? `${pct}%에서 멈춤`
              : off
                ? "받지 않음"
                : "기다리는 중";
  return (
    <li
      className={`dl__row is-${off ? "off" : x.state}`}
      style={{ "--c": n.color } as React.CSSProperties}
    >
      <span className="dl__mark" aria-hidden="true">
        {x.state === "done" ? "✓" : ""}
      </span>
      <div className="dl__text">
        <p className="dl__name">
          {n.name} <span>{n.model}</span>
          {x.optional && <em>선택</em>}
        </p>
        <p className="dl__why">{x.why}</p>
        {!off && x.state !== "done" && (
          <div
            className="dl__bar"
            role="progressbar"
            aria-label={`${n.name} 받은 양`}
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
        {x.state === "error" && x.error && <p className="dl__err">{x.error}</p>}
      </div>
      <div className="dl__side">
        <b>{size(x.size)}</b>
        <span aria-live={x.state === "run" ? "off" : "polite"}>{state}</span>
        {x.optional && x.state !== "done" && (
          <label className="dl__toggle">
            <input
              type="checkbox"
              checked={!!x.on}
              disabled={busy}
              onChange={(e) => onToggle(e.target.checked)}
            />
            같이 받기
          </label>
        )}
      </div>
    </li>
  );
}

export function Downloads({
  st,
  onBrowse,
  onChangeStt,
}: {
  st: DlStatus | null;
  onBrowse: () => void;
  onChangeStt: () => void;
}) {
  const [moving, setMoving] = useState(false);
  if (!st)
    return (
      <div className="page">
        <div className="panel panel--busy">
          <span className="spin spin--big" aria-label="확인 중" />
        </div>
      </div>
    );

  const list = todoOf(st);
  const all = list.reduce((n, x) => n + x.size, 0);
  const got = list.reduce((n, x) => n + x.got, 0);
  const short = st.free != null && !st.allDone && st.free < st.need;
  const started = list.some((x) => x.got > 0 && x.state !== "done");
  const failed = list.some((x) => x.state === "error");
  const speed = list.find((x) => x.state === "run")?.speed ?? 0;

  const pick = async () => {
    setMoving(true);
    await desktop.dlPickDir().finally(() => setMoving(false));
  };

  if (!st.items.length)
    return (
      <div className="page">
        <header>
          <p className="eyebrow">준비 마무리</p>
          <h1 tabIndex={-1}>따로 받을 게 없어요</h1>
          <p className="lede">
            받아쓰기와 검색을 모두 API로 하기로 해서 이 PC에 모델을 받지 않아요.
          </p>
        </header>
        <div className="body">
          <Engine />
          <div className="row">
            <button type="button" className="btn btn--main" onClick={onBrowse}>
              과목 보러 가기
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <>
      <div className="page">
        <header>
          <p className="eyebrow">
            준비 마무리 <em>{st.allDone ? "끝" : `${percent(st)}%`}</em>
          </p>
          <h1 tabIndex={-1}>
            {st.allDone
              ? "필요한 걸 다 받았어요"
              : "이 PC에서 쓸 모델을 받아요"}
          </h1>
          <p className="lede">
            {st.allDone
              ? "이제 강의 녹음을 올리면 이 PC에서 받아쓰고 정리해요."
              : "고른 설정에 필요한 것만 받아요. 받는 동안에도 과목을 만들고 둘러볼 수 있어요."}
          </p>
        </header>

        <div className="body">
          {st.allDone && <Engine />}
          <section
            className="panel"
            style={{ "--c": "#a78bfa" } as React.CSSProperties}
            aria-labelledby="dl-list"
          >
            <div className="panel__head">
              <h2 className="panel__title" id="dl-list">
                받을 것
              </h2>
              <span className="count">
                {size(got)} / {size(all)}
              </span>
            </div>
            <ul className="dl">
              {st.items.map((x) => (
                <Row
                  key={x.id}
                  x={x}
                  busy={st.running}
                  onToggle={(on) => desktop.dlOption({ rerank: on })}
                />
              ))}
            </ul>
            <p className="panel__fine">
              끊겨도 받은 곳부터 이어 받고, 다 받으면 원본과 같은지 확인해요.
              앱을 꺼도 다음에 이어서 받아요.
            </p>
          </section>

          <section
            className={`panel panel--slim dl__where${short ? " is-short" : ""}`}
            aria-labelledby="dl-where"
          >
            <div className="inline">
              <div>
                <h2 className="dl__label" id="dl-where">
                  저장 위치
                </h2>
                <p className="dl__path">{st.dir}</p>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--tiny"
                disabled={st.running || moving}
                onClick={pick}
              >
                {moving ? (
                  <span className="spin" aria-label="고르는 중" />
                ) : (
                  "위치 바꾸기"
                )}
              </button>
            </div>
            {st.free != null && !st.allDone && (
              <div className="dl__space">
                <div className="dl__meter" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.min(100, (st.need / Math.max(st.free, 1)) * 100)}%`,
                    }}
                  />
                </div>
                <p>
                  남은 공간 <b>{size(st.free)}</b> · 필요한 공간{" "}
                  <b>{size(st.need)}</b>
                  <span> (작업 여유 2 GB 포함)</span>
                </p>
              </div>
            )}
            {short && (
              <div className="dl__fix">
                <Msg ok={false}>
                  공간이 {size(st.need - (st.free ?? 0))} 모자라요. 다른
                  드라이브를 고르거나, 받아쓰기를 API로 바꾸면 받을 양이 줄어요.
                </Msg>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn--dark btn--tiny"
                    onClick={pick}
                    disabled={moving}
                  >
                    다른 드라이브 고르기
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--tiny"
                    onClick={onChangeStt}
                  >
                    받아쓰기 방식 바꾸기
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <footer className="bar">
        <button type="button" className="btn btn--line" onClick={onBrowse}>
          {st.running
            ? "받는 동안 과목 보기"
            : st.allDone
              ? "과목 보러 가기"
              : "나중에 받기"}
        </button>
        <span className="bar__gap" />
        {st.running && (
          <span className="bar__hint">
            {time((all - got) / speed) || "속도 재는 중"}
          </span>
        )}
        {st.allDone ? (
          <button type="button" className="btn btn--main" onClick={onBrowse}>
            첫 강의 올리러 가기
          </button>
        ) : st.running ? (
          <button
            type="button"
            className="btn btn--main"
            onClick={() => desktop.dlPause()}
          >
            멈추기
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--main"
            disabled={short}
            onClick={() => desktop.dlStart()}
          >
            {failed
              ? "다시 받기"
              : started
                ? "이어 받기"
                : `받기 시작 · ${size(all - got)}`}
          </button>
        )}
      </footer>
    </>
  );
}
