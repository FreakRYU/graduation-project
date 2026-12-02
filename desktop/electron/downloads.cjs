// 첫 실행 뒤 내려받기. 설정에서 고른 것에 필요한 모델·CUDA 라이브러리만 받는다.
// - 목록과 해시는 models.json 에 고정(저장소 커밋·파일 크기·sha256)
// - 끊기면 .part 에 이어 받고(HTTP Range), 다 받으면 해시를 확인한 뒤 이름을 바꾼다
// - 받기 전에 디스크 공간을 확인한다(남은 양 × 1.1 + 작업 여유 2GB)
// Electron 에 기대지 않는 순수 Node 모듈이라 따로 시험할 수 있다.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { EventEmitter, once } = require("node:events");

const MANIFEST = require("./models.json");
const ORDER = ["whisper", "cuda", "embed", "rerank"]; // 벤치마크에 필요한 것부터
const WORK_MARGIN = 2 * 1024 ** 3;
const RETRIES = 3;

const total = (item) => item.files.reduce((n, f) => n + f.size, 0);
/** 다 받고 나서 디스크에 남는 크기. 휠은 풀고 지운다 */
const onDisk = (item) => item.unpacked ?? total(item);

async function sizeOf(file) {
  try {
    return (await fsp.stat(file)).size;
  } catch {
    return -1;
  }
}

async function freeBytes(dir) {
  let at = path.resolve(dir);
  for (;;) {
    try {
      const s = await fsp.statfs(at);
      return s.bavail * s.bsize;
    } catch {
      const up = path.dirname(at);
      if (up === at) return null;
      at = up;
    }
  }
}

function hasher(file) {
  if (file.sha256) return { h: crypto.createHash("sha256"), want: file.sha256 };
  // 작은 파일은 HF 가 git blob sha1 만 준다: sha1("blob <크기>\0" + 내용)
  const h = crypto.createHash("sha1");
  h.update(`blob ${file.size}\0`);
  return { h, want: file.gitsha1 };
}

class Downloader extends EventEmitter {
  /** @param {{ stateFile: string, defaultDir: string, readSetup: () => Promise<any>, fetch?: typeof fetch }} o */
  constructor(o) {
    super();
    this.o = o;
    this.fetch = o.fetch ?? fetch;
    this.state = { dir: o.defaultDir, rerank: false };
    this.live = {}; // id → { got, phase, error, speed }
    this.running = null; // { ctrl, id }
    this.ready = this.load();
  }

  async load() {
    try {
      Object.assign(this.state, JSON.parse(await fsp.readFile(this.o.stateFile, "utf8")));
    } catch {}
  }

  async persist() {
    await fsp.mkdir(path.dirname(this.o.stateFile), { recursive: true });
    await fsp.writeFile(this.o.stateFile, JSON.stringify(this.state, null, 2), "utf8");
  }

  itemDir(id) {
    return path.join(this.state.dir, id);
  }

  /** 설정에서 고른 것 → 받아야 할 항목과 그 이유 */
  async wanted() {
    const s = (await this.o.readSetup()) || {};
    const mode = s.stt?.mode;
    const out = [];
    if (mode === "gpu" || mode === "cpu") {
      out.push({ id: "whisper", why: mode === "gpu" ? "받아쓰기를 이 PC의 GPU로 해요" : "받아쓰기를 이 PC의 CPU로 해요" });
      if (mode === "gpu" && s.hw?.gpu?.nvidia) out.push({ id: "cuda", why: "NVIDIA GPU로 받아쓰려면 필요해요" });
    }
    if ((s.stt?.search ?? "local") === "local") {
      out.push({ id: "embed", why: "질문할 때 강의 내용을 이 PC에서 찾아요" });
      out.push({ id: "rerank", why: "찾은 내용을 한 번 더 골라 엉뚱한 근거를 줄여요", optional: true, on: !!this.state.rerank });
    }
    return out.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  }

  async isDone(id) {
    try {
      const mark = JSON.parse(await fsp.readFile(path.join(this.itemDir(id), ".done"), "utf8"));
      return mark.revision === MANIFEST[id].revision;
    } catch {
      return false;
    }
  }

  /** 받은 양: 끝난 파일 + .part */
  async gotBytes(id) {
    const item = MANIFEST[id];
    let n = 0;
    for (const f of item.files) {
      const dest = this.fileDest(id, f);
      const full = await sizeOf(dest);
      if (full === f.size) n += f.size;
      else n += Math.max(0, await sizeOf(`${dest}.part`));
    }
    return n;
  }

  fileDest(id, f) {
    return f.unpack ? path.join(this.itemDir(id), "_wheels", f.path) : path.join(this.itemDir(id), ...f.path.split("/"));
  }

  async status() {
    await this.ready;
    const items = [];
    for (const w of await this.wanted()) {
      const m = MANIFEST[w.id];
      const done = await this.isDone(w.id);
      const live = this.live[w.id] ?? {};
      const got = done ? total(m) : live.got ?? (await this.gotBytes(w.id));
      items.push({
        ...w,
        source: m.source,
        size: total(m),
        disk: onDisk(m),
        got,
        state: done ? "done" : this.running?.id === w.id ? live.phase ?? "run" : live.error ? "error" : got > 0 ? "paused" : "wait",
        error: live.error,
        speed: live.speed ?? 0,
      });
    }
    const todo = items.filter((x) => x.state !== "done" && (!x.optional || x.on));
    // 앞으로 더 필요한 공간: 남은 다운로드 × 1.1 (+ CUDA 는 풀어 둘 자리) + 작업 여유
    const remaining = todo.reduce((n, x) => n + (x.size - x.got) * 1.1 + (x.disk !== x.size ? x.disk : 0), 0);
    const free = await freeBytes(this.state.dir);
    return {
      dir: this.state.dir,
      items,
      free,
      need: todo.length ? Math.round(remaining + WORK_MARGIN) : 0,
      running: !!this.running,
      allDone: todo.length === 0,
    };
  }

  tick(force = false) {
    const now = Date.now();
    if (!force && now - (this.lastTick ?? 0) < 200) return;
    this.lastTick = now;
    this.status().then((s) => this.emit("progress", s));
  }

  async setOption(patch) {
    await this.ready;
    if (this.running) throw new Error("받는 중에는 바꿀 수 없어요. 먼저 멈춰 주세요.");
    if ("rerank" in patch) this.state.rerank = !!patch.rerank;
    if ("dir" in patch && patch.dir) this.state.dir = patch.dir;
    await this.persist();
    this.live = {};
    this.tick(true);
  }

  pause() {
    this.running?.ctrl.abort();
  }

  /** 남은 항목을 차례로 받는다. 이미 받는 중이면 아무것도 하지 않는다 */
  async start() {
    await this.ready;
    if (this.running) return;
    const s = await this.status();
    if (s.free != null && s.free < s.need) {
      this.emit("progress", s);
      return;
    }
    const ctrl = new AbortController();
    this.running = { ctrl, id: null };
    this.live = {};
    try {
      for (const x of s.items) {
        if (x.state === "done" || (x.optional && !x.on)) continue;
        this.running.id = x.id;
        this.live[x.id] = { got: x.got, phase: "run", speed: 0 };
        try {
          await this.fetchItem(x.id, ctrl.signal);
          this.live[x.id] = { got: x.size };
        } catch (e) {
          if (ctrl.signal.aborted) {
            this.live[x.id] = {};
            break;
          }
          this.live[x.id] = { error: e.message || String(e) };
          // 하나가 실패해도 나머지는 계속 받는다
        }
        this.tick(true);
      }
    } finally {
      this.running = null;
      this.live = Object.fromEntries(Object.entries(this.live).filter(([, v]) => v.error));
      this.tick(true);
    }
  }

  async fetchItem(id, signal) {
    const item = MANIFEST[id];
    const dir = this.itemDir(id);
    await fsp.mkdir(dir, { recursive: true });
    let before = 0;
    for (const f of item.files) {
      const dest = this.fileDest(id, f);
      if ((await sizeOf(dest)) !== f.size) {
        await this.fetchFile(f, dest, signal, (n) => {
          const live = this.live[id];
          live.got = before + n;
          this.tick();
        });
      }
      before += f.size;
    }
    if (item.files.some((f) => f.unpack)) {
      this.live[id].phase = "unpack";
      this.tick(true);
      for (const f of item.files) await this.unpack(this.fileDest(id, f), dir, f.unpack);
      await fsp.rm(path.join(dir, "_wheels"), { recursive: true, force: true });
    }
    await fsp.writeFile(path.join(dir, ".done"), JSON.stringify({ revision: item.revision, source: item.source, at: new Date().toISOString() }));
  }

  async fetchFile(f, dest, signal, onBytes) {
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const part = `${dest}.part`;
    for (let attempt = 1; ; attempt++) {
      try {
        await this.fetchOnce(f, part, signal, onBytes);
        await fsp.rename(part, dest);
        return;
      } catch (e) {
        if (signal.aborted) throw e;
        if (e.corrupt) await fsp.rm(part, { force: true });
        if (attempt >= RETRIES) throw e;
        await new Promise((r) => setTimeout(r, 2000 * 2 ** (attempt - 1)));
      }
    }
  }

  async fetchOnce(f, part, signal, onBytes) {
    let have = Math.max(0, await sizeOf(part));
    if (have > f.size) {
      await fsp.rm(part, { force: true });
      have = 0;
    }
    let { h, want } = hasher(f);
    // 이어 받을 때는 이미 받은 부분부터 해시에 넣는다
    if (have > 0) {
      const rs = fs.createReadStream(part);
      for await (const chunk of rs) h.update(chunk);
    }
    onBytes(have);

    if (have < f.size) {
      const res = await this.fetch(f.url, {
        headers: have > 0 ? { Range: `bytes=${have}-` } : {},
        redirect: "follow",
        signal,
      });
      if (res.status === 200 && have > 0) {
        // 서버가 이어 받기를 안 해 주면 처음부터
        ({ h, want } = hasher(f));
        have = 0;
      } else if (res.status !== 200 && res.status !== 206) {
        throw new Error(res.status === 404 ? "파일을 찾지 못했어요." : `서버가 ${res.status} 로 답했어요.`);
      }
      const out = fs.createWriteStream(part, { flags: have > 0 ? "a" : "w" });
      let n = have;
      let mark = { t: Date.now(), n };
      try {
        for await (const chunk of res.body) {
          h.update(chunk);
          if (!out.write(chunk)) await once(out, "drain");
          n += chunk.length;
          onBytes(n);
          const now = Date.now();
          if (now - mark.t >= 1000) {
            this.speed((n - mark.n) / ((now - mark.t) / 1000));
            mark = { t: now, n };
          }
        }
      } finally {
        out.end();
        await once(out, "close");
      }
      if (n !== f.size) throw new Error("받다가 끊겼어요.");
    }
    if (h.digest("hex") !== want) {
      const e = new Error("받은 파일이 원본과 달라요. 다시 받아요.");
      e.corrupt = true;
      throw e;
    }
  }

  speed(bps) {
    const id = this.running?.id;
    if (id && this.live[id]) this.live[id].speed = Math.round(bps);
  }

  /** 휠(zip)에서 DLL 만 꺼낸다. Windows 10 이상에 들어 있는 tar(bsdtar)가 zip 을 읽는다 */
  async unpack(wheel, dir, pattern) {
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
    await fsp.mkdir(dir, { recursive: true });
    return new Promise((resolve, reject) =>
      execFile(tar, ["-xf", wheel, "-C", dir, pattern], { windowsHide: true }, (err, _o, stderr) =>
        err ? reject(new Error(`압축을 풀지 못했어요. ${String(stderr || err.message).trim()}`)) : resolve(),
      ),
    );
  }
}

module.exports = { Downloader, MANIFEST };
