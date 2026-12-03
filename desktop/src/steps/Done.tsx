import { recommendStt, type Setup } from "../setup";

const aiName: Record<string, string> = { gemini: "Gemini", groq: "Groq", openrouter: "OpenRouter", openai: "OpenAI", anthropic: "Anthropic" };
const sttName = { gpu: "이 PC의 그래픽카드", cpu: "이 PC의 CPU", api: "외부 받아쓰기 (Groq)" };

export function Done({ s, go }: { s: Setup; go: (step: number) => void }) {
  const free = Object.entries(s.ai.free).filter(([, v]) => v).map(([k]) => aiName[k]);
  const ai =
    s.ai.mode === "free"
      ? `무료 · 앱에 든 freellmapi${free.length ? ` + ${free.join(", ")}` : " (키 없이)"}`
      : s.ai.mode === "paid"
        ? `유료 키 · ${aiName[s.ai.paid?.provider ?? ""] ?? ""}`
        : `직접 띄운 freellmapi · ${s.ai.existing?.base ?? ""}`;
  const stt = sttName[s.stt.mode ?? recommendStt(s.hw)];
  const rows = [
    { step: 2, label: "AI 연결", value: ai, ok: true },
    { step: 3, label: "받아쓰기", value: `${stt} · 검색은 ${s.stt.search === "local" ? "이 PC에서" : "외부 서비스로"}`, ok: true },
    {
      step: 4,
      label: "학교 LMS",
      value: s.lms ? `${s.lms.base.replace(/^https?:\/\//, "")} · 과목 ${s.lms.picked.length}개` : "나중에 하기",
      ok: !!s.lms,
    },
    { step: 5, label: "노션", value: s.notion ? `${s.notion.title} 페이지` : "나중에 하기", ok: !!s.notion },
  ];
  return (
    <>
      <ul className="summary">
        {rows.map((r) => (
          <li key={r.label} className={r.ok ? undefined : "is-later"}>
            <span className="summary__label">{r.label}</span>
            <b>{r.value}</b>
            <button type="button" className="btn btn--ghost btn--tiny" onClick={() => go(r.step)}>
              바꾸기
            </button>
          </li>
        ))}
      </ul>
      {s.stt.mode !== "api" && (
        <div className="note">
          <b>받아쓰기 모델(1.6GB)은 따로 내려받아요</b>
          <p>받는 동안에도 과목을 만들고 강의자료를 가져올 수 있어요. 건너뛴 설정은 설정 메뉴에서 이어서 할 수 있어요.</p>
        </div>
      )}
    </>
  );
}
