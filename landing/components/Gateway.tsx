import { media } from "./Shot";

/** 노트를 만들 때 AI에게 맡기는 두 가지 일이 freellmapi 를 거쳐 무료 AI 중 한 곳으로 간다.
 *  시간대 나누기는 빠른 모델, 구간 정리·요약은 똑똑한 모델. 사용량을 다 쓴 곳은 건너뛴다.
 *  (worker/llm.yaml 의 tasks: segment=fast, section·summary=smart 와 같다) */

const ai = (f: string) => media(`ai/${f}`);

const asks = [
  { title: "시간대 나누기", sub: "빠른 모델이 금방", y: 102, cls: "" },
  { title: "구간 정리·요약", sub: "똑똑한 모델이 꼼꼼하게", y: 238, cls: " gate__pulse--b" },
];

const lanes = [
  { name: "Google Gemini", state: "오늘 사용량 다 씀", icon: "p-google.png", y: 50, off: true },
  { name: "Groq", state: "지금 답하는 중", icon: "p-groq.png", y: 130, off: false },
  { name: "Cerebras", state: "다음 차례", icon: "p-cerebras.png", y: 210, off: false },
  { name: "OpenRouter", state: "다음 차례", icon: "p-openrouter.png", y: 290, off: false },
];

const services = [
  ["Google AI Studio", "p-google.png"],
  ["Groq", "p-groq.png"],
  ["Cerebras", "p-cerebras.png"],
  ["OpenRouter", "p-openrouter.png"],
  ["Mistral", "p-mistral.png"],
  ["Cloudflare", "p-cloudflare.png"],
  ["Cohere", "p-cohere.png"],
  ["NVIDIA", "p-nvidia.png"],
  ["Z.ai", "p-zhipu.png"],
  ["Hugging Face", "p-huggingface.png"],
  ["OpenCode Zen", "p-opencode.png"],
  ["Ollama · 내 PC", "p-ollama.svg"],
];

const models = [
  ["Gemini", "m-gemini.svg"],
  ["Gemma", "m-gemma.svg"],
  ["Llama", "m-meta.svg"],
  ["Qwen", "m-qwen.svg"],
  ["DeepSeek", "m-deepseek.svg"],
  ["Mistral", "m-mistral.svg"],
  ["GPT-OSS", "m-openai.svg"],
  ["Nemotron", "m-nvidia.svg"],
  ["GLM", "m-zhipu.svg"],
  ["Kimi", "m-kimi.svg"],
  ["MiniMax", "m-minimax.svg"],
  ["Command", "m-cohere.svg"],
];

function Chips({ items }: { items: string[][] }) {
  return (
    <ul className="aichips">
      {items.map(([name, icon]) => (
        <li key={name}>
          <img src={ai(icon)} alt="" width="22" height="22" loading="lazy" />
          {name}
        </li>
      ))}
    </ul>
  );
}

export default function Gateway() {
  return (
    <div className="aiway">
      <div className="gate">
        <svg viewBox="0 0 640 340" role="img" aria-label="시간대 나누기와 구간 정리 요청이 freellmapi를 거쳐 무료 AI 중 한 곳으로 가고, 사용량을 다 쓴 곳은 건너뛰는 흐름">
          {asks.map((a) => (
            <path key={a.title} className="gate__line" d={`M170 ${a.y} C 210 ${a.y}, 210 170, 250 170`} />
          ))}
          {lanes.map((l) => (
            <path key={l.name} className={`gate__line${l.off ? " is-off" : ""}`} d={`M370 170 C 420 170, 420 ${l.y}, 450 ${l.y}`} />
          ))}
          {asks.map((a, i) => (
            <circle key={`p${a.title}`} className={`gate__pulse${a.cls}`} r="5">
              <animateMotion dur="2.4s" begin={`${-i * 1.2}s`} repeatCount="indefinite" path={`M170 ${a.y} C 210 ${a.y}, 210 170, 250 170`} />
            </circle>
          ))}
          <circle className="gate__pulse" r="5">
            <animateMotion dur="2.4s" begin="-0.6s" repeatCount="indefinite" path="M370 170 C 420 170, 420 130, 450 130" />
          </circle>

          {asks.map((a) => (
            <g key={`n${a.title}`} className="gate__node">
              <rect x="10" y={a.y - 32} width="160" height="64" rx="10" />
              <text x="90" y={a.y - 5}>
                {a.title}
              </text>
              <text x="90" y={a.y + 16} className="gate__sub">
                {a.sub}
              </text>
            </g>
          ))}
          <g className="gate__node gate__node--hub">
            <rect x="250" y="130" width="120" height="80" rx="12" />
            <text x="310" y="166">freellmapi</text>
            <text x="310" y="186" className="gate__sub">
              내 PC에서 실행
            </text>
          </g>
          {lanes.map((l) => (
            <g key={`l${l.name}`} className={`gate__node${l.off ? " is-off" : ""}`}>
              <rect x="450" y={l.y - 27} width="184" height="54" rx="10" />
              <image href={ai(l.icon)} x="462" y={l.y - 12} width="24" height="24" opacity={l.off ? 0.45 : 1} />
              <text x="498" y={l.y - 3} className="aiway__name">
                {l.name}
              </text>
              <text x="498" y={l.y + 16} className="gate__sub aiway__state">
                {l.state}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <div className="aiway__lists">
        <div className="aiway__box">
          <h3>freellmapi가 묶어 둔 무료 AI</h3>
          <Chips items={services} />
        </div>
        <div className="aiway__box">
          <h3>그 안에서 골라 쓰는 모델</h3>
          <Chips items={models} />
        </div>
      </div>
    </div>
  );
}
