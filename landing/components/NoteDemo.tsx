"use client";

import { useState } from "react";
import { duration, sections, sectionColors, slideTitles, ts } from "@/lib/lecture";

function Slide({ page, at, color }: { page: number; at: number; color: string }) {
  return (
    <figure className="slide" style={{ "--c": color } as React.CSSProperties}>
      <div className="slide__page">
        <b>{slideTitles[page]}</b>
        <i />
        <i />
        <i />
      </div>
      <figcaption>
        {page}쪽 · {ts(at)}
      </figcaption>
    </figure>
  );
}

/** 앱의 노트 화면. 목차나 아래 재생 막대에서 구간을 고르면 그 구간의 노트와 슬라이드로 바뀐다 */
export default function NoteDemo() {
  const [cur, setCur] = useState(2);
  const s = sections[cur];
  const [c1, c2] = sectionColors[cur];
  return (
    <div className="app" style={{ "--c": c1, "--c2": c2 } as React.CSSProperties}>
      <div className="app__bar">
        <span className="app__title">운영체제 · 7회차 I/O 시스템과 DMA</span>
        <span className="app__win" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="app__body">
        <nav className="app__toc" aria-label="예시 노트 목차">
          {sections.map((x, i) => (
            <button
              key={x.start}
              type="button"
              className={i === cur ? "is-on" : undefined}
              aria-current={i === cur ? "true" : undefined}
              style={{ "--c": sectionColors[i][0] } as React.CSSProperties}
              onClick={() => setCur(i)}
            >
              <time>{ts(x.start, true)}</time>
              <span>{x.title}</span>
            </button>
          ))}
        </nav>
        <article className="app__note" key={cur}>
          <h3>
            <span className="app__range">
              {ts(s.start, true)} ~ {ts(s.end, true)}
            </span>
            {s.title}
          </h3>
          {s.slides.length > 0 ? (
            <div className="app__slides">
              {s.slides.map((x) => (
                <Slide key={x.page} page={x.page} at={x.at} color={c1} />
              ))}
            </div>
          ) : (
            <p className="app__noslide">이 부분에서는 띄운 슬라이드가 없어요</p>
          )}
          <p>{s.body}</p>
          <ul>
            {s.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </article>
      </div>
      <div className="app__player">
        <span className="app__play" aria-hidden="true" />
        <div className="app__track" role="group" aria-label="녹음 구간">
          {sections.map((x, i) => (
            <button
              key={x.start}
              type="button"
              aria-label={`${ts(x.start)} ${x.title}`}
              className={i === cur ? "is-on" : undefined}
              style={
                {
                  flexGrow: x.end - x.start,
                  "--c": sectionColors[i][0],
                } as React.CSSProperties
              }
              onClick={() => setCur(i)}
            />
          ))}
        </div>
        <span className="app__time">
          {ts(s.start, true)} / {ts(duration, true)}
        </span>
      </div>
    </div>
  );
}
