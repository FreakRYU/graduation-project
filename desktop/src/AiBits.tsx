/// <reference types="vite/client" />
// 강의 목록에 붙는 작은 AI 표시들: 노트를 쓴 모델 아이콘 줄, 무료 AI 한도 줄, 남은 시간 어림.
import { useEffect, useState } from "react";
import { desktop } from "./bridge";
import {
  groupByFamily,
  modelName,
  sumModels,
  providerName,
  untilText,
  type Quota,
  type QuotaProvider,
  type UsedModel,
} from "./llm";
import { MARKS } from "./llmMarks";

// LLM 아이콘(LobeHub Icons, MIT). 모델 계열 → 파일
const LOBE = import.meta.glob("./assets/llm/lobe/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const lobe = (file: string) => LOBE[`./assets/llm/lobe/${file}.svg`];
// 실제 컬러 로고(gilbarbara/logos, CC0). 회사 id → 파일
const LOGO_FILES = import.meta.glob("./assets/llm/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const logo = (file: string) => LOGO_FILES[`./assets/llm/${file}.svg`];
const MAKER_LOGO: Record<string, string> = {
  google: "gemini", openai: "openai", anthropic: "anthropic", mistral: "mistral", deepseek: "deepseek",
  meta: "meta", perplexity: "perplexity", cohere: "cohere", ollama: "ollama", xai: "grok",
};
const PROVIDER_LOGO: Record<string, string> = {
  google: "gemini", gemini: "gemini", openrouter: "openrouter", cerebras: "cerebras", mistral: "mistral", cohere: "cohere",
};

/* ---------- 노트를 쓴 모델 ---------- */

function Mark({ icon, id, provider }: { icon?: string; id?: string; provider: string }) {
  const fam = icon ? lobe(icon) : undefined;
  if (fam) return <img src={fam} alt="" />;
  const src = id && MAKER_LOGO[id] ? logo(MAKER_LOGO[id]) : undefined;
  if (src) return <img src={src} alt="" />;
  const m = id ? MARKS[id] : undefined;
  if (m)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={m.path} fill={`#${m.hex}`} />
      </svg>
    );
  // 만든 곳을 모르면 거쳐 온 서비스의 로고, 그것도 없으면 이름 없는 칩 모양
  const via = PROVIDER_LOGO[provider] ? logo(PROVIDER_LOGO[provider]) : undefined;
  if (via) return <img src={via} alt="" />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="mstack__unknown">
      <rect x="6" y="6" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="currentColor" />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** 겹쳐 놓은 동그란 아이콘들. 같은 회사 모델은 하나로 묶고, 많이 쓴 순으로 4개까지 */
export function ModelStack({ models, live }: { models?: UsedModel[]; live?: boolean }) {
  if (!models?.length) return null;
  const groups = groupByFamily(models);
  const shown = groups.slice(0, 4);
  const rest = groups.length - shown.length;
  const total = models.reduce((n, m) => n + m.calls, 0);
  const lines = models.map((m) => `${modelName(m.model)} · ${providerName(m.provider)} · ${m.calls}번`);
  const title = `${live ? "지금까지 노트를 쓴 AI" : "이 노트를 쓴 AI"} (모두 ${total}번 호출)\n${lines.join("\n")}`;
  const lead = shown[0].family?.name ?? modelName(shown[0].models[0].model);
  return (
    <span className="mstack" title={title} aria-label={title}>
      <span className="mstack__icons">
        {shown.map((g) => (
          <span key={g.key} className="mstack__dot">
            <Mark icon={g.family?.icon} provider={g.models[0].provider} />
          </span>
        ))}
        {rest > 0 && <span className="mstack__dot mstack__more">+{rest}</span>}
      </span>
      <span className="mstack__text">
        {lead}
        {groups.length > 1 ? ` 외 ${groups.length - 1}` : ""}
      </span>
    </span>
  );
}

/* ---------- 남은 시간 어림 ---------- */

// 회차마다 처음 본 진행 상황. 앱을 켜 둔 동안만 기억하면 충분하다
const seen = new Map<string, { t: number; p: number }>();

/** 지금 속도로 끝까지 남은 분. 처음 몇 %는 받아쓰기 준비라 어림하지 않는다 */
export function useEta(id: string, progress: number | undefined, running: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const h = window.setInterval(() => tick((n) => n + 1), 15_000);
    return () => window.clearInterval(h);
  }, [running]);
  if (!running) {
    seen.delete(id);
    return null;
  }
  const p = progress ?? 0;
  const now = Date.now();
  const first = seen.get(id);
  if (!first || p < first.p) {
    seen.set(id, { t: now, p });
    return null;
  }
  const dp = p - first.p;
  const dt = now - first.t;
  if (p < 3 || dp < 3 || dt < 20_000) return null;
  return Math.max(1, Math.round(((100 - p) * dt) / dp / 60_000));
}

/* ---------- 무료 AI 한도 ---------- */

function useQuota() {
  const [q, setQ] = useState<Quota | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = async () => {
      const r = await desktop.aiQuota().catch(() => null);
      if (!alive) return;
      if (r && "providers" in r) {
        setQ(r);
        setErr(false);
      } else setErr(!!r);
      timer = window.setTimeout(load, document.hidden ? 180_000 : 60_000);
    };
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);
  return { q, err };
}

/** "오후 5:00" 처럼 시각만 (어림이면 "쯤") */
function resetText(p: QuotaProvider) {
  if (!p.resetAt) return "";
  const t = untilText(p.resetAt);
  return p.resetGuessed ? `${t}쯤` : t;
}

function ProviderChip({ p }: { p: QuotaProvider }) {
  const limited = p.status === "rate_limited";
  const pct = p.remainingPct;
  const reset = resetText(p);
  const src = PROVIDER_LOGO[p.platform] ? logo(PROVIDER_LOGO[p.platform]) : undefined;
  const tone = limited ? "is-out" : p.low ? "is-low" : pct !== null ? "is-ok" : "is-none";
  const detail = limited
    ? `한도 초과${reset ? ` · ${reset} 다시 열림` : ""}`
    : pct !== null
      ? `${pct}% 남음${p.remaining !== null && p.limit ? ` (${p.remaining}/${p.limit})` : ""}`
      : p.status === "invalid"
        ? "연결 확인 필요"
        : "사용 가능";
  const title = [
    p.name,
    detail,
    !limited && reset ? `${reset} 초기화` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={`aq__chip ${tone}`} title={title}>
      {src && <img className="aq__logo" src={src} alt="" />}
      <span className="aq__name">{p.name}</span>
      {pct !== null && !limited && (
        <span className="aq__meter" aria-hidden="true">
          <i style={{ width: `${Math.max(3, pct)}%` }} />
        </span>
      )}
      <span className="aq__val">
        {limited
          ? reset
            ? `${reset} 다시 열림`
            : "한도 초과"
          : p.remaining !== null && p.limit
            ? `${p.remaining.toLocaleString()} / ${p.limit.toLocaleString()}회`
            : pct !== null
              ? `${pct}%`
              : "한도 비공개"}
      </span>
      {!limited && reset && pct !== null && <span className="aq__reset">{reset} 초기화</span>}
    </li>
  );
}

/** 강의 목록 위에 놓는 한 줄: 쓸 수 있는 무료 AI 수, 한도가 보이는 곳의 남은 양과 초기화 시각 */
export function AiQuota() {
  const { q, err } = useQuota();
  const [open, setOpen] = useState(false);
  if (!q) {
    if (!err) return null;
    return (
      <div className="aq aq--muted">
        <span className="aq__label">무료 AI</span>
        <span className="aq__sum">노트 엔진이 켜지면 남은 한도가 보여요.</span>
      </div>
    );
  }
  if (!q.total) return null;
  const known = q.providers.filter((p) => p.status === "rate_limited" || p.remainingPct !== null);
  const quiet = q.providers.filter((p) => !known.includes(p));
  const list = open ? q.providers : known.slice(0, 4);
  const tone = q.usable === 0 ? "is-out" : q.limited || known.some((p) => p.low) ? "is-low" : "is-ok";
  return (
    <div className={`aq ${tone}`}>
      <div className="aq__head">
        <span className="aq__label">무료 AI</span>
        <span className="aq__sum">
          {q.usable === 0 ? (
            <>
              <b>연결한 {q.total}곳 모두 한도 초과</b>
              {q.nextFree ? ` · ${untilText(q.nextFree)} 다시 열림` : ""}
            </>
          ) : (
            <>
              연결 {q.total}곳 · <b>사용 가능 {q.usable}곳</b>
              {q.limited ? ` · 한도 초과 ${q.limited}곳` : ""}
            </>
          )}
        </span>
        {(quiet.length > 0 || known.length > 4) && (
          <button type="button" className="aq__more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "접기" : `${q.total}곳 모두 보기`}
          </button>
        )}
      </div>
      {list.length > 0 && (
        <ul className="aq__list">
          {list.map((p) => (
            <ProviderChip key={p.platform} p={p} />
          ))}
        </ul>
      )}
      {!open && quiet.length > 0 && (
        <p className="aq__foot">
          {known.length ? `나머지 ${quiet.length}곳은` : `${quiet.length}곳 모두`} 한도를 공개하지 않아요. 한 곳이 막히면
          다음 곳으로 넘어가요.
        </p>
      )}
    </div>
  );
}

/* ---------- AI 사용량 ---------- */

/**
 * 강의 목록 위의 사용량 카드: 지금까지 노트를 만들며 부른 AI 를 모델 계열별(Gemini, Qwen, Nemotron …)로,
 * 그리고 거쳐 간 무료 AI 서비스별로 센다. 무료 AI 가 모두 막혔으면 그것도 알려 준다.
 */
export function AiUsage({ lists, scope }: { lists: (UsedModel[] | undefined)[]; scope: string }) {
  const { q } = useQuota();
  const [open, setOpen] = useState(false);
  const all = sumModels(lists);
  const notes = lists.filter((l) => l?.length).length;
  if (!all.length) return null;
  const total = all.reduce((n, m) => n + m.calls, 0);
  const fams = groupByFamily(all);
  const byApi = new Map<string, number>();
  for (const m of all) byApi.set(m.provider, (byApi.get(m.provider) ?? 0) + m.calls);
  const apis = [...byApi.entries()].sort((a, b) => b[1] - a[1]);
  const out = q && q.total > 0 && q.usable === 0;
  return (
    <section className="aiu" aria-label="AI 사용량">
      <div className="aiu__head">
        <span className="aiu__label">AI 사용량</span>
        <span className="aiu__sum">
          {scope} 노트 {notes}개 · <b>모두 {total.toLocaleString()}번 호출</b> · 모델 {fams.length}종 · 서비스 {apis.length}곳
        </span>
        <button type="button" className="aiu__more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "접기" : "자세히"}
        </button>
      </div>
      <ul className="aiu__fams">
        {fams.map((g) => {
          const name = g.family?.name ?? modelName(g.models[0].model);
          const pct = Math.round((g.calls / total) * 100);
          return (
            <li key={g.key} title={g.models.map((m) => `${modelName(m.model)} · ${providerName(m.provider)} · ${m.calls}번`).join("\n")}>
              <span className="aiu__icon">
                <Mark icon={g.family?.icon} provider={g.models[0].provider} />
              </span>
              <span className="aiu__name">{name}</span>
              <span className="aiu__bar" aria-hidden="true">
                <i style={{ width: `${Math.max(3, pct)}%` }} />
              </span>
              <span className="aiu__n">
                {g.calls.toLocaleString()}번 <small>{pct}%</small>
              </span>
            </li>
          );
        })}
      </ul>
      {open && (
        <div className="aiu__detail">
          <div>
            <h4>부른 API (무료 AI 서비스)</h4>
            <ul>
              {apis.map(([p, n]) => (
                <li key={p}>
                  <span>{providerName(p)}</span>
                  <b>{n.toLocaleString()}번</b>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4>모델별</h4>
            <ul>
              {all.map((m) => (
                <li key={m.provider + m.model}>
                  <span>
                    {modelName(m.model)} <small>{providerName(m.provider)}</small>
                  </span>
                  <b>{m.calls.toLocaleString()}번</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {out && (
        <p className="aiu__warn">
          지금은 무료 AI {q!.total}곳이 모두 한도에 걸렸어요{q!.nextFree ? ` · ${untilText(q!.nextFree)} 다시 열려요` : ""}.
        </p>
      )}
    </section>
  );
}
