/** 수업 자료·녹음이 받아쓰기와 노트 정리를 거쳐 내보내기와 질문까지 한 앱 안에서 이어지는 흐름.
 *  넓은 화면은 가로 그림, 좁은 화면은 같은 내용을 세로로 쌓은 그림을 쓴다 */

type Node = { id: string; x: number; y: number; w: number; h: number; title: string; sub: string; kind?: "hub" | "out" };
type Wire = { d: string; color: string; begin: number };
type Layout = { w: number; h: number; frame: [number, number, number, number]; label: [number, number]; nodes: Node[]; wires: Wire[] };

const C = { rasp: "#e5195e", tang: "#f7931e", sun: "#ffc20e", lime: "#8cc63f", cobalt: "#1f5bd8", violet: "#a78bfa" };

const text = {
  doc: ["수업 자료", "PDF·PPT, LMS에서 가져오기"],
  rec: ["수업 녹음", "강의실에서 녹음한 파일"],
  stt: ["받아쓰기", "Whisper · 줄마다 시각"],
  note: ["수업 노트 정리", "주제가 바뀌는 시각마다"],
  pub: ["노션 · velog", "페이지와 글로 내보내기"],
  bot: ["수업 AI 챗봇", "노트에서 찾아 출처와 함께"],
} as const;

const n = (id: keyof typeof text, x: number, y: number, w: number, h: number, kind?: Node["kind"]): Node => ({
  id,
  x,
  y,
  w,
  h,
  title: text[id][0],
  sub: text[id][1],
  kind,
});

const wide: Layout = {
  w: 1200,
  h: 420,
  frame: [8, 30, 1184, 382],
  label: [32, 60],
  nodes: [
    n("doc", 40, 92, 200, 72),
    n("rec", 40, 272, 200, 72),
    n("stt", 300, 272, 200, 72),
    n("note", 560, 160, 230, 116, "hub"),
    n("pub", 940, 112, 220, 72, "out"),
    n("bot", 940, 252, 220, 72, "out"),
  ],
  wires: [
    { d: "M240 308 H300", color: C.rasp, begin: 0 },
    { d: "M500 308 C 540 308, 520 248, 560 248", color: C.tang, begin: 0.7 },
    { d: "M240 128 C 420 128, 400 188, 560 188", color: C.sun, begin: 0.7 },
    { d: "M790 200 C 870 200, 860 148, 940 148", color: C.lime, begin: 1.5 },
    { d: "M790 236 C 870 236, 860 288, 940 288", color: C.cobalt, begin: 1.5 },
  ],
};

const tall: Layout = {
  w: 360,
  h: 640,
  frame: [4, 4, 352, 632],
  label: [20, 34],
  nodes: [
    n("doc", 14, 60, 162, 76),
    n("rec", 184, 60, 162, 76),
    n("stt", 184, 196, 162, 76),
    n("note", 60, 334, 240, 92, "hub"),
    n("pub", 14, 520, 162, 76, "out"),
    n("bot", 184, 520, 162, 76, "out"),
  ],
  wires: [
    { d: "M265 136 V196", color: C.rasp, begin: 0 },
    { d: "M265 272 C 265 304, 230 304, 230 334", color: C.tang, begin: 0.7 },
    { d: "M95 136 C 95 240, 130 240, 130 334", color: C.sun, begin: 0.7 },
    { d: "M130 426 C 130 472, 95 472, 95 520", color: C.lime, begin: 1.5 },
    { d: "M230 426 C 230 472, 265 472, 265 520", color: C.cobalt, begin: 1.5 },
  ],
};

function Diagram({ l, className }: { l: Layout; className: string }) {
  const [fx, fy, fw, fh] = l.frame;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${l.w} ${l.h}`}
      role="img"
      aria-label="수업 자료와 녹음이 받아쓰기와 노트 정리를 거쳐 노션·velog 내보내기와 수업 AI 챗봇까지 한 앱 안에서 이어지는 흐름"
    >
      <rect className="flow__frame" x={fx} y={fy} width={fw} height={fh} rx="22" />
      <text className="flow__label" x={l.label[0]} y={l.label[1]}>
        다시노트 앱 하나로
      </text>
      {l.wires.map((w) => (
        <path key={w.d} className="gate__line flow__wire" d={w.d} />
      ))}
      {l.wires.map((w) => (
        <circle key={`p${w.d}`} className="gate__pulse" r="6" style={{ fill: w.color }}>
          <animateMotion dur="2.4s" begin={`${w.begin - 2.4}s`} repeatCount="indefinite" path={w.d} />
        </circle>
      ))}
      {l.nodes.map((d) => (
        <g key={d.id} className={`gate__node flow__node${d.kind ? ` flow__node--${d.kind}` : ""}`}>
          <rect x={d.x} y={d.y} width={d.w} height={d.h} rx="12" />
          <text x={d.x + d.w / 2} y={d.y + d.h / 2 - 4}>
            {d.title}
          </text>
          <text x={d.x + d.w / 2} y={d.y + d.h / 2 + 18} className="gate__sub">
            {d.sub}
          </text>
        </g>
      ))}
    </svg>
  );
}

export default function Flow() {
  return (
    <div className="gate flow">
      <Diagram l={wide} className="flow__wide" />
      <Diagram l={tall} className="flow__tall" />
    </div>
  );
}
