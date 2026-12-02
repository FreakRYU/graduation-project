"use client";

import { useState } from "react";

const options = [
  {
    id: "gpu",
    name: "이 PC의 그래픽카드",
    tag: "추천",
    time: "가장 빨라요. 녹음 파일이 PC 밖으로 나가지 않아요.",
    note: "처음 한 번 받아쓰기 모델(1.6GB)을 내려받아요.",
  },
  {
    id: "cpu",
    name: "이 PC의 CPU",
    tag: "",
    time: "그래픽카드가 없어도 돼요. 대신 시간이 더 걸려요.",
    note: "긴 강의는 자기 전에 걸어 두면 편해요.",
  },
  {
    id: "api",
    name: "외부 받아쓰기 (Groq)",
    tag: "",
    time: "PC 사양과 상관없이 빨라요.",
    note: "녹음 파일이 외부 서비스로 보내져요. 무료 사용량이 정해져 있어요.",
  },
];

/** 첫 실행 설정 3단계: 받아쓰기 방식 고르기 */
export default function SetupDemo() {
  const [pick, setPick] = useState("gpu");
  return (
    <div className="setup">
      <div className="setup__head">
        <span className="setup__step">설정 3 / 6</span>
        <b>받아쓰기 방식</b>
        <span className="setup__pc">NVIDIA 그래픽카드를 찾았어요</span>
      </div>
      <div className="setup__list" role="radiogroup" aria-label="받아쓰기 방식">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={pick === o.id}
            className={`setup__opt${pick === o.id ? " is-on" : ""}`}
            onClick={() => setPick(o.id)}
          >
            <span className="setup__dot" aria-hidden="true" />
            <span className="setup__name">
              {o.name}
              {o.tag && <em>{o.tag}</em>}
            </span>
            <span className="setup__time">{o.time}</span>
            <span className="setup__note">{o.note}</span>
          </button>
        ))}
      </div>
      <div className="setup__foot">
        <span>회차마다 바꿀 수 있어요</span>
        <span className="setup__next">다음</span>
      </div>
    </div>
  );
}
