// 섹션마다 다른 배경 움직임. 섹션 안에 붙어서 글과 함께 스크롤되고,
// 위아래 끝은 투명하게 흐려서 앞뒤 섹션 배경과 자연스럽게 이어진다 (.sbg 의 mask).

const W = 1440;
/** 1440 단위마다 같은 모양이 되풀이되는 물결 (두 주기를 이어 그려 1440 만큼 옮겨도 끊기지 않는다) */
function wave(y: number, amp: number, periods: number, phase: number, h?: number) {
  const pts: string[] = [];
  for (let x = 0; x <= W * 2; x += 24) {
    const t = (x / W) * periods * Math.PI * 2 + phase;
    pts.push(`${x},${(y + Math.sin(t) * amp + Math.sin(t * 2 + phase * 1.7) * amp * 0.28).toFixed(1)}`);
  }
  return h === undefined ? `M${pts.join(" L")}` : `M0,${h} L${pts.join(" L")} L${W * 2},${h} Z`;
}

export type SecBgKind = "silk" | "aurora" | "sweep" | "eq" | "rings" | "tide" | "ribbon" | "grid" | "bubbles" | "glow";

/** 물방울(돌)이 떨어지는 자리: 위치, 크기 배율, 시작 시각(초, 음수면 이미 진행 중) */
const drops = [
  { x: "14%", y: "30%", s: 1, t: 0 },
  { x: "72%", y: "22%", s: 1.25, t: -2.4 },
  { x: "46%", y: "70%", s: 0.9, t: -4.6 },
  { x: "88%", y: "74%", s: 0.8, t: -1.2 },
  { x: "28%", y: "86%", s: 1.1, t: -6.1 },
  { x: "58%", y: "38%", s: 0.7, t: -3.5 },
];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** 매번 같은 값이 나오는 흩뿌리기 (서버와 브라우저 그림이 같아야 해서 Math.random 을 쓰지 않는다) */
const hash = (i: number, s = 1) => {
  const x = Math.sin(i * 12.9898 * s + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export default function SecBg({ kind }: { kind: SecBgKind }) {
  return (
    <div className={`sbg sbg--${kind}`} aria-hidden="true">
      {kind === "silk" && (
        <svg viewBox="0 0 1440 600" preserveAspectRatio="xMidYMid slice">
          {range(9).map((i) => (
            <path key={i} className="sbg__silk" d={wave(200 + i * 18, 70 - i * 4, 1, i * 0.3)} style={{ animationDelay: `${-i * 2.1}s` }} />
          ))}
        </svg>
      )}
      {kind === "aurora" && range(3).map((i) => <i key={i} className={`sbg__blob sbg__blob--${i}`} />)}
      {kind === "sweep" && <i className="sbg__beam" />}
      {kind === "eq" && (
        <div className="sbg__eq">
          {range(64).map((i) => (
            <i key={i} style={{ animationDelay: `${(-hash(i) * 2.4).toFixed(2)}s`, animationDuration: `${(1.6 + hash(i, 2) * 1.6).toFixed(2)}s` }} />
          ))}
        </div>
      )}
      {kind === "rings" &&
        drops.map((d, i) => (
          <span key={i} className="sbg__drop" style={{ left: d.x, top: d.y, ["--s" as string]: d.s, animationDelay: `${d.t}s` }}>
            {range(3).map((k) => (
              <i key={k} className="sbg__ripple" style={{ animationDelay: `${d.t + k * 0.55}s` }} />
            ))}
            <i className="sbg__splash" style={{ animationDelay: `${d.t}s` }} />
          </span>
        ))}
      {kind === "tide" && (
        <svg viewBox="0 0 1440 600" preserveAspectRatio="xMidYMax slice">
          <path className="sbg__tide sbg__tide--1" d={wave(420, 34, 1, 0, 600)} />
          <path className="sbg__tide sbg__tide--2" d={wave(455, 26, 2, 1.4, 600)} />
          <path className="sbg__tide sbg__tide--3" d={wave(500, 20, 1, 2.6, 600)} />
        </svg>
      )}
      {kind === "ribbon" && range(2).map((i) => <i key={i} className={`sbg__ribbon sbg__ribbon--${i}`} />)}
      {kind === "grid" && <i className="sbg__shine" />}
      {kind === "bubbles" &&
        range(14).map((i) => (
          <i
            key={i}
            className="sbg__bubble"
            style={{
              left: `${(hash(i, 3) * 96).toFixed(1)}%`,
              width: `${Math.round(10 + hash(i, 4) * 46)}px`,
              animationDuration: `${(14 + hash(i, 5) * 14).toFixed(1)}s`,
              animationDelay: `${(-hash(i, 6) * 24).toFixed(1)}s`,
            }}
          />
        ))}
      {kind === "glow" && <i className="sbg__halo" />}
    </div>
  );
}
