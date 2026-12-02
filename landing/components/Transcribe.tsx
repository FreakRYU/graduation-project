"use client";

import { useEffect, useState } from "react";

/** 녹음이 조각으로 나뉘어 내 PC의 Whisper 로 들어가고, 오른쪽에 시각이 붙은 받아쓰기 줄이 하나씩 생긴다 */
const lines = [
  { t: "00:12", text: "지난주에 하던 GDB 실습 이어서 할게요" },
  { t: "03:40", text: "cmp 다음에 오는 점프 명령을 같이 봐야 돼요" },
  { t: "25:31", text: "이번엔 문자열을 한 바이트씩 비교해 볼게요" },
  { t: "29:52", text: "ptrace가 실패하면 디버거가 붙은 거예요" },
];
const chunkColors = ["#e5195e", "#f7931e", "#1f5bd8"];
const bars = [10, 22, 14, 30, 18, 26, 9, 20, 28, 12, 24, 16, 8, 19];

export default function Transcribe() {
  const [shown, setShown] = useState(lines.length);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShown(0);
    let n = 0;
    const id = setInterval(() => {
      if (document.hidden) return;
      n = n >= lines.length + 2 ? 0 : n + 1; // 다 나온 뒤 잠깐 두었다가 처음부터
      setShown(Math.min(n, lines.length));
    }, 1300);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="gate stt">
      <svg viewBox="0 0 640 340" role="img" aria-label="강의 녹음이 내 PC의 Whisper를 거쳐 시각이 붙은 글로 바뀌는 흐름">
        <path className="gate__line" d="M150 140 H240" />
        <path className="gate__line" d="M360 140 H400" />
        <path className="gate__line is-off" d="M300 180 V250" />
        {chunkColors.map((c, i) => (
          <rect key={c} className="stt__chunk" width="16" height="10" rx="2" x="-8" y="-5" style={{ fill: c }}>
            <animateMotion dur="3.9s" begin={`${i * 1.3 - 3.9}s`} repeatCount="indefinite" path="M150 140 H240" />
          </rect>
        ))}
        <circle className="gate__pulse" r="5">
          <animateMotion dur="1.3s" repeatCount="indefinite" path="M360 140 H400" />
        </circle>

        <g className="gate__node">
          <rect x="10" y="98" width="140" height="84" rx="10" />
          <text x="80" y="124">강의 녹음</text>
          <g className="stt__bars">
            {bars.map((h, i) => (
              <rect key={i} x={27 + i * 7} y={150 - h / 2} width="4" height={h} rx="2" style={{ animationDelay: `${-i * 0.17}s` }} />
            ))}
          </g>
        </g>
        <g className="gate__node gate__node--hub stt__hub">
          <rect x="240" y="100" width="120" height="80" rx="12" />
          <text x="300" y="136">Whisper</text>
          <text x="300" y="156" className="gate__sub">
            내 PC에서 실행
          </text>
        </g>
        <g className="gate__node is-off">
          <rect x="230" y="250" width="140" height="52" rx="10" />
          <text x="300" y="273">Groq 무료 사용량</text>
          <text x="300" y="291" className="gate__sub">
            PC가 버거울 때
          </text>
        </g>

        <g className="gate__node stt__out">
          <rect x="400" y="22" width="236" height="250" rx="10" />
          <text x="416" y="50" className="stt__head">
            받아쓴 글
          </text>
          {lines.map((l, i) => (
            <g key={l.t} className={`stt__line${i < shown ? " is-on" : ""}`}>
              <text x="416" y={90 + i * 48} className="stt__t">
                {l.t}
              </text>
              <foreignObject x="458" y={74 + i * 48} width="172" height="46">
                <p className="stt__text">{l.text}</p>
              </foreignObject>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
