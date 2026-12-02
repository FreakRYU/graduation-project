"use client";

import { useEffect, useState } from "react";
import { sectionColors, ts } from "@/lib/lecture";
import { realDuration, realSections } from "@/lib/realNote";

const N = realSections.length;
const STEP = 360 / N;
const TURN_MS = 3600;

// 녹음 파형 막대. 같은 값이 서버와 브라우저에서 똑같이 나오도록 고정된 식으로 만든다
const BARS = 150;
const bars = Array.from({ length: BARS }, (_, i) => {
  const at = ((i + 0.5) / BARS) * realDuration;
  const seg = realSections.findIndex((s) => at >= s.start && at < s.end);
  const voice =
    0.5 * Math.abs(Math.sin(i * 0.61 + 0.3)) + 0.3 * Math.abs(Math.sin(i * 1.73 + 1.1)) + 0.2 * Math.abs(Math.sin(i * 0.17));
  return { seg: seg < 0 ? N - 1 : seg, h: 0.18 + 0.82 * voice };
});

/** 실제 노트의 시간대 카드가 천천히 돌아간다. 앞에 온 카드의 구간이 아래 녹음 막대에서 밝아지고 재생 막대가 지나간다 */
export default function HeroWave() {
  const [turn, setTurn] = useState(0); // 계속 커지기만 해서 언제나 같은 방향으로 돈다
  const [paused, setPaused] = useState(false);
  const [hold, setHold] = useState(false);
  const active = ((turn % N) + N) % N;
  const cur = realSections[active];

  useEffect(() => {
    if (paused || hold) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setTurn((t) => t + 1);
    }, TURN_MS);
    return () => window.clearInterval(id);
  }, [paused, hold]);

  const go = (k: number) => {
    // 가장 짧은 방향으로 돌려 k 번째 카드를 앞으로
    let d = k - active;
    if (d > N / 2) d -= N;
    if (d < -N / 2) d += N;
    setTurn((t) => t + d);
  };

  return (
    <div className="notes">
      <div
        className="ring"
        onMouseEnter={() => setHold(true)}
        onMouseLeave={() => setHold(false)}
        onFocus={() => setHold(true)}
        onBlur={() => setHold(false)}
      >
        <div className="ring__spin" style={{ transform: `translateZ(calc(var(--rz) * -1)) rotateY(${-turn * STEP}deg)` }}>
          {realSections.map((s, k) => (
            <article
              key={s.start}
              className={`ncard${k === active ? " is-front" : ""}`}
              aria-hidden={k !== active}
              style={
                {
                  transform: `rotateY(${k * STEP}deg) translateZ(var(--rz))`,
                  "--c": sectionColors[k][0],
                  "--c2": sectionColors[k][1],
                } as React.CSSProperties
              }
            >
              <header>
                <span>소프트웨어 보안 · 6주차</span>
                <time>
                  {ts(s.start, true)} ~ {ts(s.end, true)}
                </time>
              </header>
              <h3>{s.title}</h3>
              <ul>
                {s.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>

      <div className="wave">
        <ol className="wave__marks">
          {realSections.map((s, i) => (
            <li
              key={s.start}
              className={i === active ? "is-on" : undefined}
              style={{ "--at": s.start / realDuration, "--c": sectionColors[i][0] } as React.CSSProperties}
            >
              <button type="button" onClick={() => go(i)} aria-label={`${ts(s.start)} ${s.title} 카드 보기`}>
                <time>{ts(s.start)}</time>
                <span>{s.short}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="tl" role="img" aria-label={`53분 47초 녹음을 주제마다 나눈 구간. 지금은 ${cur.title}`}>
          {bars.map((b, i) => (
            <span
              key={i}
              className={b.seg === active ? "is-on" : undefined}
              style={
                {
                  "--h": b.h,
                  "--c": sectionColors[b.seg][0],
                  "--d": `${(i % 9) * -0.13}s`,
                } as React.CSSProperties
              }
            />
          ))}
          <i
            key={turn}
            className={`tl__head${paused ? " is-still" : ""}`}
            style={
              {
                "--a": cur.start / realDuration,
                "--b": cur.end / realDuration,
                "--t": `${TURN_MS}ms`,
                "--c": sectionColors[active][0],
              } as React.CSSProperties
            }
          />
        </div>
        <button
          type="button"
          className="wave__toggle"
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? "카드 다시 돌리기" : "카드 멈추기"}
        </button>
      </div>
    </div>
  );
}
