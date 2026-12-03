// 무료 AI 한도: freellmapi 의 /v1/providers(공급자 상태·한도 걸림 풀리는 시각)와
// /v1/quota-forecast(남은 요청 수·창이 초기화되는 시각)를 합쳐 화면에 보일 한 줄짜리 요약을 만든다.
// 공급자가 초기화 시각을 알려 주지 않으면, 알려진 하루 한도 규칙(예: Google 은 태평양 시간 자정)으로 대충 잡는다.
// Electron 에 기대지 않는 순수 Node 모듈이라 따로 시험할 수 있다.

/** 하루 단위 무료 한도가 초기화되는 시간대. 공급자 문서 기준이고, 정확한 시각이 오면 그것을 쓴다 */
const DAILY_RESET_TZ = {
  google: "America/Los_Angeles", // AI Studio 무료 등급: 태평양 시간 자정
  openrouter: "UTC", // :free 모델 하루 한도: UTC 자정
};

/** tz 기준 다음 자정(ms). 서머타임이 바뀌는 날은 한 시간쯤 틀릴 수 있다 */
function nextMidnight(tz, now = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(now))
      .map((p) => [p.type, Number(p.value)]),
  );
  const passed = ((parts.hour % 24) * 3600 + parts.minute * 60 + parts.second) * 1000 + (now % 1000);
  return now - passed + 24 * 3600 * 1000;
}

const time = (iso) => {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? t : null;
};

/**
 * @param {{ providers?: any[] }} providers  GET /v1/providers
 * @param {{ pools?: any[] }} forecast       GET /v1/quota-forecast
 */
function summarize(providers, forecast, now = Date.now()) {
  const pools = new Map();
  for (const p of forecast?.pools ?? []) {
    const prev = pools.get(p.platform);
    if (!prev || (p.remaining_pct ?? 101) < (prev.remaining_pct ?? 101)) pools.set(p.platform, p);
  }
  const list = (providers?.providers ?? []).map((p) => {
    const f = pools.get(p.platform);
    const limited = p.status === "rate_limited";
    let resetAt = (limited && time(p.resume_at)) || time(f?.reset_at);
    if (resetAt !== null && resetAt <= now) resetAt = null;
    let guessed = false;
    if (resetAt === null && DAILY_RESET_TZ[p.platform]) {
      resetAt = nextMidnight(DAILY_RESET_TZ[p.platform], now);
      guessed = true;
    }
    const pct = f?.remaining_pct ?? (typeof p.requests_remaining_pct === "number" ? p.requests_remaining_pct : null);
    return {
      platform: p.platform,
      name: p.name || p.platform,
      status: p.status, // healthy · rate_limited · invalid · unknown
      remainingPct: limited ? 0 : pct,
      remaining: limited ? 0 : f?.remaining ?? null,
      limit: f?.limit ?? null,
      low: limited || !!f?.low_balance,
      resetAt: resetAt === null ? null : new Date(resetAt).toISOString(),
      resetGuessed: guessed,
    };
  });
  // 걸렸거나 얼마 안 남은 곳 → 남은 비율을 아는 곳 → 나머지
  const rank = (x) => (x.status === "rate_limited" ? 0 : x.low ? 1 : x.remainingPct !== null ? 2 : x.status === "healthy" ? 3 : 4);
  list.sort((a, b) => rank(a) - rank(b) || (a.remainingPct ?? 101) - (b.remainingPct ?? 101) || a.name.localeCompare(b.name));
  const usable = list.filter((x) => x.status === "healthy" || x.status === "unknown");
  const waits = list.filter((x) => x.status === "rate_limited" && x.resetAt).map((x) => Date.parse(x.resetAt));
  return {
    at: new Date(now).toISOString(),
    total: list.length,
    usable: usable.length,
    limited: list.filter((x) => x.status === "rate_limited").length,
    // 모두 막혔을 때 가장 먼저 풀리는 시각
    nextFree: !usable.length && waits.length ? new Date(Math.min(...waits)).toISOString() : null,
    providers: list,
  };
}

/** freellmapi 에 물어 요약을 만든다. base 는 /v1 없는 주소 */
async function fetchQuota(base, key) {
  const get = async (p) => {
    const r = await fetch(`${base}/v1${p}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`freellmapi ${p} → ${r.status}`);
    return r.json();
  };
  const [providers, forecast] = await Promise.all([get("/providers"), get("/quota-forecast").catch(() => ({ pools: [] }))]);
  return summarize(providers, forecast);
}

module.exports = { summarize, fetchQuota, nextMidnight };
