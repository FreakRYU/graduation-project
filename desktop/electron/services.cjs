// 노트를 만드는 데 필요한 세 프로그램을 띄우고 끈다. 순서: 내장 Postgres → 서버(Java) → AI 워커(Python)
// - 모두 127.0.0.1 의 빈 포트에. 서버·워커 사이 내부 토큰은 실행할 때마다 새로 만든다
// - 출력은 logs/<이름>.log 에 남긴다
// Electron 에 기대지 않는 순수 Node 모듈이라 따로 시험할 수 있다.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const { spawn, execFile } = require("node:child_process");
const { EventEmitter } = require("node:events");

const LOG_MAX = 5 * 1024 * 1024;
const win = process.platform === "win32";

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

/**
 * 실행 파일 찾기.
 * 설치본: resources/worker(+python/), resources/server/server.jar, resources/jre/
 * 개발: 저장소의 lecture-note-backend/{worker(.venv), server/build/libs}, PATH 의 java
 */
function locate({ resourcesPath, appDir }) {
  const out = {};
  const workers = [];
  if (process.env.DASI_WORKER_DIR) workers.push({ dir: process.env.DASI_WORKER_DIR, python: process.env.DASI_WORKER_PYTHON });
  if (resourcesPath) {
    const dir = path.join(resourcesPath, "worker");
    workers.push({ dir, python: path.join(dir, "python", win ? "python.exe" : "bin/python3") });
  }
  const backend = path.resolve(appDir, "..", "lecture-note-backend");
  workers.push({ dir: path.join(backend, "worker"), python: path.join(backend, "worker", ".venv", win ? "Scripts/python.exe" : "bin/python") });
  out.worker = workers.find((c) => c.python && exists(path.join(c.dir, "app", "main.py")) && exists(c.python)) || null;

  const jars = [];
  if (resourcesPath) jars.push(path.join(resourcesPath, "server", "server.jar"));
  const libs = path.join(backend, "server", "build", "libs");
  try {
    for (const f of fs.readdirSync(libs)) if (f.endsWith(".jar") && !f.endsWith("-plain.jar")) jars.push(path.join(libs, f));
  } catch {}
  out.jar = jars.find(exists) || null;

  const javas = [];
  if (resourcesPath) javas.push(path.join(resourcesPath, "jre", "bin", win ? "java.exe" : "java"));
  if (process.env.JAVA_HOME) javas.push(path.join(process.env.JAVA_HOME, "bin", win ? "java.exe" : "java"));
  out.java = javas.find(exists) || "java"; // 개발 PC 는 PATH 의 java
  return out;
}

/** 자식 프로세스 하나: 띄우기, 로그, 준비 확인, 끄기 */
class Proc {
  constructor(name, logDir, onState) {
    this.name = name;
    this.logDir = logDir;
    this.onState = onState;
    this.proc = null;
    this.s = { state: "off" };
    this.tail = "";
  }

  set(patch) {
    this.s = { ...this.s, ...patch };
    this.onState();
  }

  async log(text) {
    const file = path.join(this.logDir, `${this.name}.log`);
    try {
      await fsp.mkdir(this.logDir, { recursive: true });
      const st = await fsp.stat(file).catch(() => null);
      if (st && st.size > LOG_MAX) await fsp.rename(file, `${file}.1`).catch(() => {});
      await fsp.appendFile(file, text);
    } catch {}
  }

  spawn(cmd, args, opts, { stdin = "ignore", onLine } = {}) {
    this.tail = "";
    this.log(`\n===== ${new Date().toISOString()} ${cmd} ${args.join(" ")}\n`);
    const p = spawn(cmd, args, { ...opts, windowsHide: true, stdio: [stdin, "pipe", "pipe"] });
    this.proc = p;
    let buf = "";
    const take = (b) => {
      const s = b.toString("utf8");
      this.tail = (this.tail + s).slice(-3000);
      this.log(s);
      if (onLine) {
        buf += s;
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          onLine(buf.slice(0, i).trim());
          buf = buf.slice(i + 1);
        }
      }
    };
    p.stdout.on("data", take);
    p.stderr.on("data", take);
    p.once("error", (e) => this.set({ state: "failed", error: e.code === "ENOENT" ? `${cmd} 를 찾지 못했어요.` : e.message }));
    p.once("exit", (code) => {
      if (this.proc === p) this.proc = null;
      if (this.s.state !== "off") this.set({ state: "failed", error: `멈췄어요 (코드 ${code}). ${this.lastLines()}`.trim() });
    });
    return p;
  }

  lastLines(n = 3) {
    return this.tail.trim().split(/\r?\n/).filter(Boolean).slice(-n).join(" / ").slice(0, 400);
  }

  /** check() 가 참이 될 때까지 기다린다. 프로세스가 죽거나 시간이 지나면 실패 */
  async waitFor(check, timeout) {
    const p = this.proc;
    const end = Date.now() + timeout;
    while (this.proc === p && p && Date.now() < end) {
      if (await check()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (this.proc === p && p) {
      await this.stop();
      this.set({ state: "failed", error: `제때 켜지지 않았어요. ${this.lastLines()}`.trim() });
    }
    return false;
  }

  async stop(graceful) {
    const p = this.proc;
    this.proc = null;
    this.set({ state: "off" });
    if (!p || p.exitCode !== null) return;
    if (graceful) {
      // 예: Postgres 는 stdin 을 닫으면 스스로 멈춘다
      graceful(p);
      const done = await Promise.race([new Promise((r) => p.once("exit", () => r(true))), new Promise((r) => setTimeout(() => r(false), 15000))]);
      if (done) return;
    }
    if (win) await new Promise((r) => execFile("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }, () => r()));
    else p.kill("SIGTERM");
  }
}

async function httpOk(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json().catch(() => ({})) : null;
  } catch {
    return null;
  }
}

class Services extends EventEmitter {
  /**
   * @param {{ resourcesPath?: string, appDir: string, dataDir: string, logDir: string,
   *   secrets: () => Promise<{ dbPassword: string, jwt: string, integration: string }>,
   *   workerEnv: () => Promise<Record<string,string>> }} o
   */
  constructor(o) {
    super();
    this.o = o;
    const emit = () => this.emit("state", this.status());
    this.pg = new Proc("postgres", o.logDir, emit);
    this.server = new Proc("server", o.logDir, emit);
    this.worker = new Proc("worker", o.logDir, emit);
    this.ports = null;
    this.token = null;
    this.starting = null;
  }

  status() {
    const pick = (p) => ({ state: p.s.state, error: p.s.error });
    const all = [this.pg, this.server, this.worker];
    const state = all.every((p) => p.s.state === "ready")
      ? "ready"
      : all.some((p) => p.s.state === "failed" || p.s.state === "missing")
        ? "failed"
        : this.starting || all.some((p) => p.s.state === "starting")
          ? "starting"
          : "off";
    return { state, pg: pick(this.pg), server: pick(this.server), worker: { ...pick(this.worker), health: this.worker.s.health } };
  }

  /** 서버 주소. 준비되지 않았으면 null */
  serverUrl() {
    return this.server.s.state === "ready" ? `http://127.0.0.1:${this.ports.server}` : null;
  }

  start() {
    if (!this.starting) this.starting = this.run().finally(() => (this.starting = null));
    return this.starting;
  }

  async run() {
    const where = locate(this.o);
    if (!where.worker) {
      this.worker.set({ state: "missing", error: "AI 워커를 찾지 못했어요. 앱을 다시 설치해 주세요." });
      return this.status();
    }
    if (!where.jar) {
      this.server.set({ state: "missing", error: "서버 파일을 찾지 못했어요. 앱을 다시 설치해 주세요." });
      return this.status();
    }
    const sec = await this.o.secrets();
    if (!this.ports) this.ports = { server: await freePort(), worker: await freePort() };
    if (!this.token) this.token = crypto.randomBytes(24).toString("hex");
    const storage = path.join(this.o.dataDir, "storage");
    await fsp.mkdir(storage, { recursive: true });

    // 1) Postgres
    if (this.pg.s.state !== "ready") {
      this.pg.set({ state: "starting", error: undefined });
      let ready = null;
      this.pg.spawn(where.worker.python, ["scripts/desktop_postgres.py", "--data", path.join(this.o.dataDir, "pg"), "--password", sec.dbPassword], { cwd: where.worker.dir, env: { ...process.env, PYTHONUTF8: "1" } }, {
        stdin: "pipe",
        onLine: (l) => {
          if (l.startsWith("READY ")) ready = JSON.parse(l.slice(6));
        },
      });
      if (!(await this.pg.waitFor(async () => !!ready, 90_000))) return this.status();
      this.db = ready;
      this.pg.set({ state: "ready" });
    }
    const { host, port: dbPort } = this.db;

    // 2) 서버
    if (this.server.s.state !== "ready") {
      this.server.set({ state: "starting", error: undefined });
      this.server.spawn(where.java, ["-jar", where.jar], {
        cwd: this.o.dataDir,
        env: {
          ...process.env,
          // 내장 Postgres 에는 시간대 데이터가 없어 GMT 로 맞춘다. 메모리도 묶어 둔다
          JAVA_TOOL_OPTIONS: "-Duser.timezone=GMT -Xmx512m",
          SERVER_ADDRESS: "127.0.0.1",
          PORT: String(this.ports.server),
          DB_URL: `jdbc:postgresql://${host}:${dbPort}/lecturenote`,
          DB_USER: "lecturenote",
          DB_PASSWORD: sec.dbPassword,
          STORAGE_ROOT: storage,
          JWT_SECRET: sec.jwt,
          INTEGRATION_SECRET: sec.integration,
          WORKER_URL: `http://127.0.0.1:${this.ports.worker}`,
          INTERNAL_TOKEN: this.token,
          PUBLIC_BASE_URL: `http://127.0.0.1:${this.ports.server}`,
        },
      });
      if (!(await this.server.waitFor(() => httpOk(`http://127.0.0.1:${this.ports.server}/actuator/health`), 120_000))) return this.status();
      this.server.set({ state: "ready" });
    }

    // 3) 워커
    if (this.worker.s.state !== "ready") await this.startWorker(where, storage, sec);
    return this.status();
  }

  async startWorker(where, storage, sec) {
    where = where || locate(this.o);
    storage = storage || path.join(this.o.dataDir, "storage");
    sec = sec || (await this.o.secrets());
    this.worker.set({ state: "starting", error: undefined, health: undefined });
    const env = {
      ...process.env,
      ...(await this.o.workerEnv()),
      DATABASE_URL: `postgresql://lecturenote:${sec.dbPassword}@${this.db.host}:${this.db.port}/lecturenote`,
      SERVER_URL: `http://127.0.0.1:${this.ports.server}`,
      STORAGE_ROOT: storage,
      INTERNAL_TOKEN: this.token,
      PYTHONUTF8: "1",
      PYTHONUNBUFFERED: "1",
    };
    this.worker.spawn(where.worker.python, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(this.ports.worker)], { cwd: where.worker.dir, env });
    let health = null;
    if (await this.worker.waitFor(async () => !!(health = await httpOk(`http://127.0.0.1:${this.ports.worker}/health`)), 120_000)) {
      this.worker.set({ state: "ready", health });
    }
  }

  /** 모델을 새로 받았거나 설정을 바꿨을 때 워커만 다시 띄운다. 일 중이면 false */
  async restartWorker() {
    if (this.starting) await this.starting;
    if (this.worker.s.state === "ready") {
      const h = await httpOk(`http://127.0.0.1:${this.ports.worker}/health`);
      if (h?.queue?.current || h?.queue?.waiting) return false;
    }
    if (!this.db || this.server.s.state !== "ready") {
      await this.start();
      return true;
    }
    await this.worker.stop();
    await this.startWorker();
    return true;
  }

  async stop() {
    await this.worker.stop();
    await this.server.stop();
    await this.pg.stop((p) => p.stdin.end());
  }
}

module.exports = { Services, locate };
