// 올린 강의를 서버로 보내 노트를 만들고 진행 상황을 따라간다.
// - 앱 안의 로컬 계정으로 서버에 로그인한다(사용자는 계정을 몰라도 된다)
// - 과목은 처음 올릴 때 서버에도 만들고, 앱 과목 id ↔ 서버 과목 id 를 기억한다
// - 서버가 녹음을 받으면 앱이 복사해 둔 사본은 지운다(서버가 같은 저장 폴더에 따로 둔다)
// Electron 에 기대지 않는 순수 Node 모듈이라 따로 시험할 수 있다.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { EventEmitter } = require("node:events");

const POLL_MS = 2000;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class Processor extends EventEmitter {
  /**
   * @param {{
   *   serverUrl: () => string | null,
   *   store: { lectures: () => Promise<any[]>, saveLectures: (l: any[]) => Promise<void>, courses: () => Promise<any[]>,
   *            map: () => Promise<any>, saveMap: (m: any) => Promise<void> },
   *   account: (fresh?: boolean) => Promise<{ email: string, password: string, name: string }>,
   *   lectureDir: (id: string) => string,
   *   pptToPdf?: (src: string, dst: string) => Promise<boolean>,
   * }} o
   */
  constructor(o) {
    super();
    this.o = o;
    this.token = null;
    this.lock = Promise.resolve();
    this.timer = null;
    this.busy = false;
  }

  // ---------- 저장 (lectures.json 을 한 번에 하나씩 고친다) ----------
  edit(fn) {
    const run = this.lock.then(async () => {
      const list = await this.o.store.lectures();
      const out = await fn(list);
      await this.o.store.saveLectures(list);
      this.emit("changed", list);
      return out;
    });
    this.lock = run.catch(() => {});
    return run;
  }

  patch(id, p) {
    return this.edit((list) => {
      const l = list.find((x) => x.id === id);
      if (l) Object.assign(l, p);
    });
  }

  // ---------- 서버 호출 ----------
  async login() {
    const base = this.o.serverUrl();
    let acc = await this.o.account();
    const post = (p, body) =>
      fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    let r = await post("/api/auth/login", { email: acc.email, password: acc.password });
    if (r.status === 401) {
      r = await post("/api/auth/signup", { email: acc.email, password: acc.password, displayName: acc.name });
      // 계정 비밀값을 잃어 예전 계정에 못 들어가면 새 계정을 만든다
      if (r.status === 409) {
        acc = await this.o.account(true);
        r = await post("/api/auth/signup", { email: acc.email, password: acc.password, displayName: acc.name });
      }
    }
    if (!r.ok) throw new ApiError(r.status, `로컬 계정으로 서버에 들어가지 못했어요 (${r.status}).`);
    this.token = (await r.json()).accessToken;
  }

  async api(method, p, body, retry = true) {
    const base = this.o.serverUrl();
    if (!base) throw new ApiError(0, "노트 엔진이 아직 켜지지 않았어요.");
    if (!this.token) await this.login();
    const init = { method, headers: { authorization: `Bearer ${this.token}` } };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const r = await fetch(base + p, init);
    if (r.status === 401 && retry) {
      this.token = null;
      return this.api(method, p, body, false);
    }
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      let msg = t;
      try {
        msg = JSON.parse(t).message || t;
      } catch {}
      throw new ApiError(r.status, msg || `서버가 ${r.status} 로 답했어요.`);
    }
    return r.status === 204 ? null : r.json();
  }

  // ---------- 돌리기 ----------
  /** 할 일이 생겼을 때 부른다(새 강의, 엔진 준비됨 등) */
  kick(delay = 200) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), delay);
  }

  async tick() {
    if (this.busy) return this.kick(500);
    this.busy = true;
    let again = false;
    try {
      if (!this.o.serverUrl()) return;
      const list = await this.o.store.lectures();
      for (const l of list.filter((x) => x.status === "queued")) await this.upload(l);
      for (const l of (await this.o.store.lectures()).filter((x) => x.status === "running" && x.server?.jobId)) await this.poll(l);
      again = (await this.o.store.lectures()).some((x) => x.status === "running" || x.status === "queued");
    } catch (e) {
      console.error("[dasi] processor", e);
      again = true;
    } finally {
      this.busy = false;
      if (again) this.kick(POLL_MS);
    }
  }

  async serverCourse(localId) {
    const map = await this.o.store.map();
    map.courses ||= {};
    if (map.courses[localId]) return map.courses[localId];
    const c = (await this.o.store.courses()).find((x) => x.id === localId);
    if (!c) throw new ApiError(404, "이 강의의 과목을 찾지 못했어요.");
    const made = await this.api("POST", "/api/courses", { title: c.name.slice(0, 200) });
    map.courses[localId] = made.id;
    await this.o.store.saveMap(map);
    return made.id;
  }

  async upload(l) {
    await this.patch(l.id, { status: "running", stage: "upload", progress: 0, message: undefined });
    try {
      const courseId = await this.serverCourse(l.courseId);
      let pdf = null;
      let note;
      if (l.material?.path && fs.existsSync(l.material.path)) {
        if (l.material.kind === "pdf") pdf = l.material.path;
        else {
          const out = path.join(path.dirname(l.material.path), "material.pdf");
          const ok = this.o.pptToPdf ? await this.o.pptToPdf(l.material.path, out).catch(() => false) : false;
          if (ok && fs.existsSync(out)) pdf = out;
          else note = "PPT를 PDF로 바꾸지 못해 강의자료 없이 정리해요. PDF로 저장해 다시 올리면 슬라이드가 붙어요.";
        }
      }
      if (!l.audio?.path || !fs.existsSync(l.audio.path)) throw new ApiError(0, "앱에 옮겨 둔 녹음 파일이 없어요. 강의를 지우고 다시 올려 주세요.");
      const fd = new FormData();
      fd.set("sessionNo", String(l.sessionNo));
      fd.set("title", l.title);
      fd.set("autoStart", "true");
      fd.set("allowExternalLlm", String(l.options?.allowExternalLlm !== false));
      let figure = l.options?.figureMode || "slides";
      if (!pdf && figure === "slides") figure = "none";
      if (!pdf && figure === "both") figure = "generated";
      fd.set("figureMode", figure);
      fd.set("noteMode", l.options?.noteMode === "single" ? "single" : "pipeline");
      // 파일을 통째로 메모리에 올리지 않고 디스크에서 흘려 보낸다
      fd.set("audio", await fs.openAsBlob(l.audio.path), path.basename(l.audio.path));
      if (pdf) fd.set("pdf", await fs.openAsBlob(pdf), "slides.pdf");

      let dto;
      try {
        dto = await this.api("POST", `/api/courses/${courseId}/lectures`, fd);
      } catch (e) {
        // 지난번에 서버가 받았는데 앱이 기록하지 못한 경우: 그 회차를 이어서 쓴다
        if (e.status !== 409) throw e;
        const all = await this.api("GET", `/api/courses/${courseId}/lectures`);
        dto = all.find((x) => x.sessionNo === l.sessionNo);
        if (!dto) throw e;
        if (!dto.latestJob || dto.latestJob.status === "FAILED") dto.latestJob = await this.api("POST", `/api/lectures/${dto.id}/jobs`, { figureMode: figure });
      }
      const job = dto.latestJob;
      // 올리는 사이에 앱에서 지웠으면 서버 쪽도 지운다
      if (!(await this.o.store.lectures()).some((x) => x.id === l.id)) {
        await this.api("DELETE", `/api/lectures/${dto.id}`).catch(() => {});
        return;
      }
      await this.patch(l.id, {
        server: { courseId, lectureId: dto.id, jobId: job?.id },
        status: job ? "running" : "failed",
        stage: job?.stage || "queued",
        progress: pct(job?.progress),
        message: job ? note : "서버가 노트 만들기를 시작하지 않았어요.",
        audio: { ...l.audio, path: "" },
        ...(l.material ? { material: { ...l.material, path: "" } } : {}),
      });
      // 서버가 자기 폴더에 따로 저장했으니 앱 사본은 지운다
      await fsp.rm(this.o.lectureDir(l.id), { recursive: true, force: true }).catch(() => {});
    } catch (e) {
      const offline = e.status === 0 || e.cause?.code === "ECONNREFUSED";
      await this.patch(l.id, offline ? { status: "queued", stage: undefined } : { status: "failed", message: friendly(e) });
    }
  }

  async poll(l) {
    try {
      const j = await this.api("GET", `/api/jobs/${l.server.jobId}`);
      const status = j.status === "DONE" ? "done" : j.status === "FAILED" ? "failed" : "running";
      const keep = l.message && status !== "failed" ? l.message : undefined;
      await this.patch(l.id, { status, stage: j.stage, progress: pct(j.progress), message: status === "failed" ? friendly(j.message) : keep });
    } catch (e) {
      if (e.status === 404) await this.patch(l.id, { status: "failed", message: "서버에서 이 작업을 찾지 못했어요. 다시 시도해 주세요." });
    }
  }

  async retry(id) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l) return;
    if (l.server?.lectureId) {
      try {
        const job = await this.api("POST", `/api/lectures/${l.server.lectureId}/jobs`, { ...l.options });
        await this.patch(id, { status: "running", stage: job.stage || "queued", progress: 0, message: undefined, server: { ...l.server, jobId: job.id } });
      } catch (e) {
        await this.patch(id, { status: "failed", message: friendly(e) });
      }
    } else await this.patch(id, { status: "queued", message: undefined });
    this.kick();
  }

  /** 앱에서 강의·과목을 지울 때 서버 쪽도 지운다(실패해도 앱 쪽은 지운다) */
  async forgetLecture(l) {
    if (l.server?.lectureId) await this.api("DELETE", `/api/lectures/${l.server.lectureId}`).catch(() => {});
  }

  async forgetCourse(localId) {
    const map = await this.o.store.map();
    const sid = map.courses?.[localId];
    if (!sid) return;
    await this.api("DELETE", `/api/courses/${sid}`).catch(() => {});
    delete map.courses[localId];
    await this.o.store.saveMap(map);
  }
}

/** 서버는 진행을 0~1 로 준다. 화면은 0~100 */
const pct = (v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 100);

function friendly(e) {
  const m = String(e?.message ?? e ?? "");
  if (/RateLimit|429|quota/i.test(m)) return "무료 AI 사용 한도에 걸렸어요. 잠시 뒤 다시 시도하거나 키를 하나 더 연결해 주세요.";
  if (/out of memory|CUDA/i.test(m)) return "그래픽카드 메모리가 모자랐어요. 설정에서 받아쓰기를 CPU나 API로 바꿔 보세요.";
  if (/전사 결과가 비어/.test(m)) return "녹음에서 말소리를 찾지 못했어요. 무음 파일인지 확인해 주세요.";
  if (/No deployments|no healthy deployments|API key|AuthenticationError/i.test(m)) return "AI 연결이 안 돼요. 설정의 AI 연결에서 키를 확인해 주세요.";
  return m.slice(0, 300) || "처리하다가 멈췄어요.";
}

module.exports = { Processor };
