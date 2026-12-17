/** 받아쓴 글이 시간대별 노트가 되기까지.
 *  받아쓰기 → LLM 이 주제가 바뀌는 곳에서 나눔 → 구간마다 정리(받아쓰기 + PDF 쪽)
 *  → 슬라이드 찾아 붙이기 + 전체 요약 → 완성된 노트.
 *  내용은 예시로 지어낸 자료구조 수업이다 (실제 강의 녹음을 쓰지 않는다). */

const C = { rasp: "#e5195e", tang: "#f7931e", sun: "#ffc20e", lime: "#8cc63f", cobalt: "#1f5bd8", violet: "#7c3aed" };

const said = [
  { t: "03:05", text: "오늘은 해시 테이블부터 시작할게요", c: C.rasp },
  { t: "07:48", text: "두 키가 같은 칸에 오면 충돌이에요", c: C.tang },
  { t: "41:12", text: "이진 탐색 트리는 왼쪽이 더 작아요", c: C.lime },
  { t: "46:30", text: "한쪽으로 기울면 회전해서 맞춰요", c: C.cobalt },
];

const parts = [
  {
    range: "03:05 ~ 12:40",
    topic: "해시 테이블·충돌",
    chips: ["03:05 해시 테이블", "07:48 충돌 처리"],
    title: "해시 테이블과 충돌 처리",
    points: ["해시 함수로 들어갈 칸을 정해요", "충돌은 체이닝으로 이어 붙여요"],
    slide: { head: "Hash Table", rows: ["h(k) = k mod m", "Collision → Chaining", "Load factor α = n / m"] },
    note: "충돌은 체이닝으로 해결",
  },
  {
    range: "41:12 ~ 52:05",
    topic: "탐색 트리·균형",
    chips: ["41:12 이진 탐색 트리", "46:30 회전"],
    title: "이진 탐색 트리와 균형",
    points: ["왼쪽은 작고 오른쪽은 커요", "기울면 회전으로 높이를 맞춰요"],
    slide: { head: "Binary Search Tree", rows: ["left < root < right", "Search O(h)", "Rotation keeps balance"] },
    note: "기울면 회전, 탐색은 O(h)",
  },
];

/** 글 상자: SVG 안에서 줄바꿈이 되도록 HTML 로 쓴다 */
function Box({ x, y, w, h, className, children }: { x: number; y: number; w: number; h: number; className?: string; children: React.ReactNode }) {
  return (
    <foreignObject x={x} y={y} width={w} height={h}>
      <div className={`pipe__box ${className ?? ""}`}>{children}</div>
    </foreignObject>
  );
}

const W = 1440;
const H = 600;
const cardY = [62, 176, 290, 404];
const partY = [40, 316]; // 구간 묶음 위쪽
const mid = (i: number) => partY[i] + 122;

const wires: { d: string; c: string; b: number }[] = [
  ...cardY.map((y, i) => ({ d: `M210 ${y + 46} C 236 ${y + 46}, 230 300, 256 300`, c: said[i].c, b: i * 0.25 })),
  { d: `M374 300 C 396 300, 392 ${mid(0)}, 414 ${mid(0)}`, c: C.violet, b: 1 },
  { d: `M374 300 C 396 300, 392 ${mid(1)}, 414 ${mid(1)}`, c: C.violet, b: 1 },
  { d: `M594 ${mid(0)} H630`, c: C.violet, b: 1.6 },
  { d: `M594 ${mid(1)} H630`, c: C.violet, b: 1.6 },
  { d: `M754 ${mid(0)} H790`, c: C.violet, b: 2 },
  { d: `M754 ${mid(1)} H790`, c: C.violet, b: 2 },
  { d: `M990 ${mid(0)} C 1012 ${mid(0)}, 1006 300, 1028 300`, c: C.sun, b: 2.5 },
  { d: `M990 ${mid(1)} C 1012 ${mid(1)}, 1006 300, 1028 300`, c: C.sun, b: 2.5 },
  { d: `M1150 300 H1180`, c: C.sun, b: 3 },
];

function Slide({ x, y, s }: { x: number; y: number; s: (typeof parts)[number]["slide"] }) {
  return (
    <g className="pipe__slide">
      <rect x={x} y={y} width="236" height="86" rx="4" className="pipe__slide-bg" />
      <rect x={x} y={y} width="236" height="22" rx="4" className="pipe__slide-head" />
      <text x={x + 10} y={y + 15} className="pipe__slide-title">
        {s.head}
      </text>
      {s.rows.map((r, i) => (
        <g key={r}>
          <circle cx={x + 14} cy={y + 37 + i * 17} r="2.5" className="pipe__slide-dot" />
          <text x={x + 22} y={y + 41 + i * 17} className="pipe__slide-row">
            {r}
          </text>
        </g>
      ))}
    </g>
  );
}

export default function Pipeline() {
  return (
    <div className="gate pipe">
      <div className="pipe__scroll">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="받아쓴 글을 AI가 주제가 바뀌는 곳마다 나누고, 구간마다 정리한 뒤 강의 PDF 슬라이드를 붙이고 전체 요약을 달아 시간대별 노트를 만드는 흐름">
          <rect className="pipe__ground" x="0" y="0" width={W} height={H} rx="22" />

          {/* 단계 이름 */}
          {[
            [110, "Whisper 받아쓰기"],
            [504, "주제별로 나눈 구간"],
            [890, "구간별 노트"],
            [1300, "완성된 노트"],
          ].map(([x, t]) => (
            <text key={t} x={x} y="30" className="pipe__stage">
              {t}
            </text>
          ))}

          {wires.map((w) => (
            <path key={w.d} className="pipe__wire" d={w.d} />
          ))}
          {wires.map((w) => (
            <circle key={`p${w.d}`} className="gate__pulse" r="5" style={{ fill: w.c }}>
              <animateMotion dur="1.6s" begin={`${w.b - 3.2}s`} repeatCount="indefinite" path={w.d} />
            </circle>
          ))}

          {/* 1. 받아쓴 줄 */}
          {said.map((l, i) => (
            <g key={l.t}>
              <Box x={20} y={cardY[i]} w={190} h={92} className="pipe__card">
                <b className="pipe__time">{l.t}</b>
                <span>{l.text}</span>
              </Box>
              <circle cx="210" cy={cardY[i] + 46} r="5" style={{ fill: l.c }} className="pipe__dot" />
            </g>
          ))}

          {/* 2. 시간대 나누기 */}
          <Box x={256} y={160} w={118} h={280} className="pipe__llm">
            <strong>LLM</strong>
            <em>시간대 나누기</em>
            <span>주제가 바뀌는 줄 번호만 골라요</span>
          </Box>

          {parts.map((p, i) => (
            <g key={p.range}>
              {/* 3. 나뉜 구간 */}
              <rect x="414" y={partY[i]} width="180" height="244" rx="14" className="pipe__group" />
              <Box x={414} y={partY[i] + 10} w={180} h={64} className="pipe__head">
                <b className="pipe__time">{p.range}</b>
                <span>{p.topic}</span>
              </Box>
              {p.chips.map((c, k) => (
                <Box key={c} x={430} y={partY[i] + 84 + k * 74} w={148} h={60} className="pipe__chip">
                  {c}
                </Box>
              ))}

              {/* 4. 구간마다 정리 */}
              <Box x={630} y={mid(i) - 70} w={124} h={140} className="pipe__llm">
                <strong>LLM</strong>
                <em>구간별 정리</em>
                <span>받아쓰기 + PDF 쪽</span>
              </Box>

              {/* 5. 구간 노트 */}
              <Box x={790} y={partY[i]} w={200} h={244} className="pipe__note">
                <b className="pipe__time">{p.range}</b>
                <strong>{p.title}</strong>
                <ul>
                  {p.points.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </Box>
            </g>
          ))}
          <circle cx="890" cy="300" r="15" className="pipe__plus-bg" />
          <text x="890" y="306" className="pipe__plus">
            +
          </text>

          {/* 6. 슬라이드 찾기 + 전체 요약 */}
          <rect x="1028" y="48" width="122" height="504" rx="16" className="pipe__group" />
          <Box x={1040} y={62} w={98} h={228} className="pipe__ai">
            <strong>강의 PDF</strong>
            <em>슬라이드 찾기</em>
            <span>그때 띄운 쪽을 뜻으로 찾아요</span>
          </Box>
          <Box x={1040} y={310} w={98} h={228} className="pipe__llm">
            <strong>LLM</strong>
            <em>전체 요약</em>
            <span>형식이 틀린 곳만 고쳐요</span>
          </Box>
          <circle cx="1150" cy="300" r="5" className="pipe__dot" style={{ fill: C.sun }} />

          {/* 7. 완성된 노트 */}
          <rect x="1180" y="40" width="250" height="512" rx="14" className="pipe__final" />
          <Box x={1180} y={46} w={250} h={70} className="pipe__sum">
            <b>전체 요약</b>
            <span>해시와 트리로 빨리 찾는 법</span>
          </Box>
          {parts.map((p, i) => (
            <g key={`f${p.range}`}>
              <text x="1194" y={140 + i * 214} className="pipe__ftime">
                {p.range}
              </text>
              <Slide x={1187} y={152 + i * 214} s={p.slide} />
              <text x="1194" y={262 + i * 214} className="pipe__fnote">
                {p.note}
              </text>
            </g>
          ))}

          {/* 범례 */}
          <rect x="22" y="566" width="14" height="14" rx="3" style={{ fill: C.violet }} />
          <text x="44" y="578" className="pipe__legend">
            LLM이 하는 일
          </text>
          <rect x="172" y="566" width="14" height="14" rx="3" style={{ fill: C.sun }} />
          <text x="194" y="578" className="pipe__legend">
            뜻을 비교하는 AI가 하는 일
          </text>
          <text x="1420" y="578" className="pipe__legend pipe__legend--end">
            예시 강의로 그린 그림이에요
          </text>
        </svg>
      </div>
      <p className="pipe__hint">옆으로 밀어서 끝까지 볼 수 있어요</p>
    </div>
  );
}
