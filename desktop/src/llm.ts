// 노트를 쓴 LLM 과 무료 AI 한도를 화면에 보이기 위한 도우미.
// 모델 id 에서 "만든 회사"를 알아내는 규칙은 freellmapi 클라이언트(lib/model-maker.ts, MIT)를 줄여 옮겼다.

export type UsedModel = { provider: string; model: string; calls: number };

export type QuotaProvider = {
  platform: string;
  name: string;
  status: "healthy" | "rate_limited" | "invalid" | "unknown";
  remainingPct: number | null;
  remaining: number | null;
  limit: number | null;
  low: boolean;
  resetAt: string | null;
  resetGuessed: boolean;
};
export type Quota = {
  at: string;
  total: number;
  usable: number;
  limited: number;
  nextFree: string | null;
  providers: QuotaProvider[];
};

export type Maker = { id: string; name: string; color: string };

const MAKERS: Record<string, [string, string]> = {
  google: ["Google", "#4f86f7"],
  meta: ["Meta", "#0467df"],
  qwen: ["Qwen", "#615ced"],
  deepseek: ["DeepSeek", "#4d6bfe"],
  mistral: ["Mistral AI", "#fa520f"],
  anthropic: ["Anthropic", "#d97757"],
  openai: ["OpenAI", "#10a37f"],
  nvidia: ["NVIDIA", "#76b900"],
  moonshot: ["Moonshot AI", "#3b82f6"],
  zhipu: ["Zhipu AI", "#3859ff"],
  minimax: ["MiniMax", "#e73562"],
  cohere: ["Cohere", "#39594d"],
  microsoft: ["Microsoft", "#00a4ef"],
  xai: ["xAI", "#888888"],
  ibm: ["IBM", "#0f62fe"],
  ollama: ["Ollama (내 컴퓨터)", "#888888"],
};

const FAMILIES: [RegExp, string][] = [
  [/\bnemotron\b/, "nvidia"],
  [/\bdeepseek\b/, "deepseek"],
  [/\b(qwen|qwq|qvq)\b/, "qwen"],
  [/\b(mistral|mixtral|codestral|magistral|devstral|ministral|pixtral)\b/, "mistral"],
  // 공개 커뮤니티 모델(AI Horde 등에 많다)은 바탕 모델의 회사로 본다: Mistral Nemo·Small 계열
  [/\b(nemo|magnum|rocinante|cydonia|unslop ?nemo|nemomix)\b/, "mistral"],
  [/\b(gemini|gemma|learnlm)\b/, "google"],
  [/\b(llama|codellama|stheno|euryale|lumimaid)\b/, "meta"],
  [/\bclaude\b/, "anthropic"],
  [/\b(gpt|chatgpt)\b|\bo [134]\b/, "openai"],
  [/\b(kimi|moonshot)\b/, "moonshot"],
  [/\b(glm|chatglm)\b/, "zhipu"],
  [/\b(minimax|abab)\b/, "minimax"],
  [/\b(command|aya|c4ai)\b/, "cohere"],
  [/\bphi\b/, "microsoft"],
  [/\bgrok\b/, "xai"],
  [/\bgranite\b/, "ibm"],
];

const ORGS: [RegExp, string][] = [
  [/^(google|gemini)$/, "google"],
  [/^(meta|meta-llama)$/, "meta"],
  [/^qwen$/, "qwen"],
  [/^deepseek(-ai)?$/, "deepseek"],
  [/^mistralai$/, "mistral"],
  [/^openai$/, "openai"],
  [/^nvidia$/, "nvidia"],
  [/^moonshotai$/, "moonshot"],
  [/^(zai-org|thudm|zhipuai)$/, "zhipu"],
  [/^minimaxai$/, "minimax"],
  [/^(x-ai|xai)$/, "xai"],
];

/** 모델을 만든 회사. 못 알아내면 null */
export function makerOf(modelId: string, provider = ""): Maker | null {
  const lower = (modelId || "").trim().toLowerCase();
  const slash = lower.indexOf("/");
  const org = slash > 0 ? lower.slice(0, slash) : "";
  const name = (slash > 0 ? lower.slice(slash + 1) : lower).replace(/:.*$/, "");
  const words = name
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/[-_./]/g, " ");
  let id = FAMILIES.find(([re]) => re.test(words))?.[1];
  if (!id && org) id = ORGS.find(([re]) => re.test(org))?.[1];
  if (!id && provider === "ollama") id = "ollama";
  if (!id || !MAKERS[id]) return null;
  return { id, name: MAKERS[id][0], color: MAKERS[id][1] };
}

const PROVIDERS: Record<string, string> = {
  google: "Google AI Studio",
  gemini: "Google AI Studio",
  groq: "Groq",
  openrouter: "OpenRouter",
  cerebras: "Cerebras",
  mistral: "Mistral",
  cloudflare: "Cloudflare",
  github: "GitHub Models",
  nvidia: "NVIDIA NIM",
  cohere: "Cohere",
  ollama: "내 컴퓨터(Ollama)",
  kilo: "Kilo Gateway",
  ovh: "OVH AI Endpoints",
  aihorde: "AI Horde",
  llm7: "LLM7",
  freellmapi: "무료 AI 라우터",
};
export const providerName = (p: string) => PROVIDERS[p] || p;

/** "gemini-2.5-flash" → "Gemini 2.5 Flash" 처럼 읽기 쉬운 이름 */
export function modelName(id: string) {
  const base = id.replace(/^[^/]+\//, "").replace(/:free$/, "");
  return base
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => (/^\d/.test(w) || /^[a-z]\d/i.test(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/\bGpt\b/, "GPT")
    .replace(/\bGlm\b/, "GLM")
    .replace(/\bOss\b/, "OSS");
}

/** 같은 회사 모델은 하나로 묶는다(아이콘 줄에 같은 마크가 여러 번 나오지 않게) */
export function groupByMaker(list: UsedModel[]) {
  const out: { key: string; maker: Maker | null; calls: number; models: UsedModel[] }[] = [];
  for (const m of list) {
    const maker = makerOf(m.model, m.provider);
    const key = maker?.id ?? `?${m.model}`;
    const g = out.find((x) => x.key === key);
    if (g) {
      g.calls += m.calls;
      g.models.push(m);
    } else out.push({ key, maker, calls: m.calls, models: [m] });
  }
  return out.sort((a, b) => b.calls - a.calls);
}

/** 초기화까지 남은 시간: "23분 뒤", "3시간 10분 뒤", "내일 오전 9:00" */
export function untilText(iso: string, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const min = Math.max(1, Math.round((t - now) / 60_000));
  if (min < 60) return `${min}분 뒤`;
  if (min < 6 * 60) {
    const h = Math.floor(min / 60);
    return `${h}시간${min % 60 ? ` ${min % 60}분` : ""} 뒤`;
  }
  const d = new Date(t);
  const today = new Date(now);
  const tomorrow = new Date(now + 86_400_000);
  const day =
    d.toDateString() === today.toDateString()
      ? "오늘"
      : d.toDateString() === tomorrow.toDateString()
        ? "내일"
        : `${d.getMonth() + 1}/${d.getDate()}`;
  const h = d.getHours();
  return `${day} ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
}
