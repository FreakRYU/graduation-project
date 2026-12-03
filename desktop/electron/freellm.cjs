// 앱 안에 넣어 둔 freellmapi(무료 LLM 공급자를 하나의 OpenAI 호환 /v1 로 묶는 라우터)를 다룬다.
// - 새로 설치하면 freellmapi 가 키 없이 쓰는 공급자(Kilo, OVH, LLM7 …)를 스스로 켠다 → 키가 하나도 없어도 노트를 만든다
// - 사용자가 설정에서 넣은 무료 키(AI Studio, Groq, OpenRouter)는 "dasi" 라벨로 등록해 함께 돌려 쓴다
// - 대시보드 계정은 앱이 만든 내부 계정이고 사용자는 몰라도 된다
// Electron 에 기대지 않는 순수 Node 모듈이라 따로 시험할 수 있다.
const fs = require("node:fs");
const path = require("node:path");

const win = process.platform === "win32";
const LABEL = "dasi";
/** 설정의 공급자 이름 → freellmapi 플랫폼 이름 */
const PLATFORM = { gemini: "google", groq: "groq", openrouter: "openrouter" };

const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

/**
 * 설치본: resources/freellmapi/server/dist/index.js + resources/node/node.exe
 * 개발: 저장소의 tools/freellmapi (npm run build:server 한 것) + PATH 의 node
 */
function locateFreellm({ resourcesPath, appDir }) {
  const cands = [];
  if (process.env.DASI_FREELLM_DIR) cands.push({ dir: process.env.DASI_FREELLM_DIR, node: process.env.DASI_NODE || "node" });
  if (resourcesPath)
    cands.push({ dir: path.join(resourcesPath, "freellmapi"), node: path.join(resourcesPath, "node", win ? "node.exe" : "bin/node") });
  cands.push({ dir: path.resolve(appDir, "..", "tools", "freellmapi"), node: "node" });
  const ok = (c) => exists(path.join(c.dir, "server", "dist", "index.js")) && (c.node === "node" || exists(c.node));
  return cands.find(ok) || null;
}

/** freellmapi 를 띄울 때 넘길 환경변수 */
function freellmEnv({ dataDir, port, encryptionKey, admin }) {
  return {
    NODE_ENV: "production",
    HOST: "127.0.0.1",
    PORT: String(port),
    FREEAPI_DB_PATH: path.join(dataDir, "freellmapi.db"),
    // 저장소에 있는 개발용 .env 를 읽지 않게 없는 파일을 가리킨다
    FREEAPI_ENV_PATH: path.join(dataDir, "no.env"),
    ENCRYPTION_KEY: encryptionKey,
    // 첫 실행에만 대시보드 계정을 만든다(이미 있으면 무시)
    FREEAPI_CONFIG_JSON: JSON.stringify({ admin }),
    FREELLMAPI_UPDATE_CHECK: "off",
    REQUEST_ANALYTICS_LOG_CLIENT: "false",
  };
}

class FreellmClient {
  constructor(base, admin) {
    this.base = base;
    this.admin = admin;
    this.token = null;
  }

  async call(method, p, body, retry = true) {
    if (!this.token) {
      const r = await fetch(this.base + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.admin),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`freellmapi 로그인 실패 (${r.status})`);
      this.token = (await r.json()).token;
    }
    const r = await fetch(this.base + p, {
      method,
      headers: { authorization: `Bearer ${this.token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    if (r.status === 401 && retry) {
      this.token = null;
      return this.call(method, p, body, false);
    }
    if (!r.ok) throw new Error(`freellmapi ${method} ${p} → ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`);
    return r.status === 204 ? null : r.json().catch(() => null);
  }

  /** 워커가 /v1 을 부를 때 쓰는 통합 키 */
  async unifiedKey() {
    return (await this.call("GET", "/api/settings/api-key")).apiKey;
  }

  /** 키 없이 쓰는 공급자를 켠다(새 설치는 스스로 켜지만, 카탈로그를 받기 전이면 여기서 한 번 더) */
  async enableKeyless() {
    const r = await this.call("POST", "/api/keys/keyless-available/enable").catch(() => null);
    return Array.isArray(r?.enabled) ? r.enabled.length : Number(r?.enabled) || 0;
  }

  /**
   * 사용자 키를 freellmapi 에 맞춘다. keys: { gemini?: "...", groq?: "...", openrouter?: "..." }
   * 앱이 넣은 것("dasi" 라벨)만 고치고, 없어진 키는 지운다.
   */
  async syncKeys(keys) {
    const rows = (await this.call("GET", "/api/keys")) ?? [];
    const list = Array.isArray(rows) ? rows : rows.keys ?? [];
    const mine = (platform) => list.find((k) => k.platform === platform && k.label === LABEL);
    const done = [];
    for (const [provider, platform] of Object.entries(PLATFORM)) {
      const key = String(keys[provider] || "").trim();
      const row = mine(platform);
      if (key && row) await this.call("PATCH", `/api/keys/${row.id}`, { key, enabled: true });
      else if (key) await this.call("POST", "/api/keys", { platform, key, label: LABEL });
      else if (row) await this.call("DELETE", `/api/keys/${row.id}`);
      if (key) done.push(platform);
    }
    return done;
  }
}

module.exports = { locateFreellm, freellmEnv, FreellmClient, PLATFORM };
