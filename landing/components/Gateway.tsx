/** 노트 정리 요청 하나가 freellmapi 를 거쳐 무료 공급자 중 한 곳으로 간다. 한도가 찬 곳은 건너뛴다 */
const lanes = [
  { name: "Gemini", state: "한도 초과", y: 50, off: true },
  { name: "Groq", state: "응답", y: 130, off: false },
  { name: "OpenRouter", state: "대기", y: 210, off: false },
  { name: "로컬 모델", state: "선택", y: 290, off: false },
];

export default function Gateway() {
  return (
    <div className="gate">
      <svg viewBox="0 0 640 340" role="img" aria-label="노트 정리 요청이 freellmapi를 거쳐 무료 AI 공급자로 가는 흐름">
        <path className="gate__line" d="M150 170 H250" />
        {lanes.map((l, i) => (
          <path
            key={l.name}
            className={`gate__line${l.off ? " is-off" : ""}`}
            d={`M370 170 C 420 170, 420 ${l.y}, 470 ${l.y}`}
            id={`lane-${i}`}
          />
        ))}
        <circle className="gate__pulse" r="5">
          <animateMotion dur="3s" repeatCount="indefinite" path="M150 170 H250" />
        </circle>
        <circle className="gate__pulse gate__pulse--b" r="5">
          <animateMotion dur="3s" begin="-2.1s" repeatCount="indefinite" path="M370 170 C 420 170, 420 130, 470 130" />
        </circle>

        <g className="gate__node">
          <rect x="10" y="140" width="140" height="60" rx="10" />
          <text x="80" y="166">노트 정리</text>
          <text x="80" y="186" className="gate__sub">시간대별 정리 요청</text>
        </g>
        <g className="gate__node gate__node--hub">
          <rect x="250" y="130" width="120" height="80" rx="12" />
          <text x="310" y="166">freellmapi</text>
          <text x="310" y="186" className="gate__sub">내 PC</text>
        </g>
        {lanes.map((l) => (
          <g key={l.name} className={`gate__node${l.off ? " is-off" : ""}`}>
            <rect x="470" y={l.y - 26} width="160" height="52" rx="10" />
            <text x="550" y={l.y - 3}>{l.name}</text>
            <text x="550" y={l.y + 15} className="gate__sub">
              {l.state}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
