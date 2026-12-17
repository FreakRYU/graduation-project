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

/**
 * 한 슬라이드는 한 구간에만. 예전 엔진은 구간 경계에 걸친 슬라이드를 양쪽 구간에 모두 넣었다.
 * 그 쪽이 가장 오래 띄워져 있던 구간에만 남긴다 (구간마다 슬라이드 시각은 그 구간 안으로 잘려 있다).
 */
function onePlacePerSlide(note) {
  const owner = new Map();
  for (const s of note.sections)
    for (const x of s.slides) {
      const dur = x.endSec - x.startSec;
      if (!owner.has(x.page) || dur > owner.get(x.page).dur) owner.set(x.page, { dur, ord: s.ord });
    }
  for (const s of note.sections) s.slides = s.slides.filter((x) => owner.get(x.page).ord === s.ord);
  return note;
}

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
   *   notReady?: () => Promise<string | null>,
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
    if (r.status === 204) return null;
    return /json/.test(r.headers.get("content-type") || "") ? r.json() : r.text();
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
      const queued = list.filter((x) => x.status === "queued");
      // 받아쓰기 모델을 아직 다 못 받았거나 워커가 켜지는 중이면 올리지 않고 기다린다
      const why = queued.length && this.o.notReady ? await this.o.notReady() : null;
      for (const l of queued) {
        if (!why) await this.upload(l);
        else if (l.message !== why) await this.patch(l.id, { message: why });
      }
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
        // 서버가 이 과목을 모르면(엔진 DB 를 새로 만든 경우) 기억을 지우고 다음 차례에 과목부터 다시 만든다
        if (e.status === 404) {
          const map = await this.o.store.map();
          if (map.courses?.[l.courseId] === courseId) {
            delete map.courses[l.courseId];
            await this.o.store.saveMap(map);
          }
          throw Object.assign(new ApiError(0, "과목을 서버에 다시 만들어요."), { status: 0 });
        }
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
        models: models(job?.models),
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
      // 앱(엔진)이 꺼지는 바람에 멈춘 작업은 한 번만 저절로 다시 시작한다. 또 멈추면 사용자에게 맡긴다
      if (status === "failed" && /ENGINE_RESTARTED/.test(j.message || "") && !l.resumed) return this.retry(l.id, { auto: true });
      const keep = l.message && status !== "failed" ? l.message : undefined;
      await this.patch(l.id, {
        status,
        // 방금 만든 색인은 지금 검색 모델로 만든 것이다
        ...(status === "done" ? { index: this.indexKey(null) } : {}),
        stage: j.stage,
        progress: pct(j.progress),
        models: models(j.models) ?? l.models,
        message: status === "failed" ? friendly(j.message) : keep,
      });
    } catch (e) {
      if (e.status === 404) await this.patch(l.id, { status: "failed", message: "서버에서 이 작업을 찾지 못했어요. 다시 시도해 주세요." });
    }
  }

  async retry(id, { auto = false } = {}) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l) return;
    if (l.server?.lectureId) {
      try {
        const job = await this.api("POST", `/api/lectures/${l.server.lectureId}/jobs`, { ...l.options });
        await this.patch(id, { status: "running", stage: job.stage || "queued", progress: 0, models: [], message: auto ? "앱이 꺼져 멈췄던 작업을 이어서 다시 만들고 있어요." : undefined, resumed: auto, server: { ...l.server, jobId: job.id } });
      } catch (e) {
        await this.patch(id, { status: "failed", message: friendly(e) });
      }
    } else await this.patch(id, { status: "queued", message: undefined });
    this.kick();
  }

  /** 다 만든 노트. 슬라이드·그림 주소는 앱이 바로 띄울 수 있게 엔진 주소를 붙인다 */
  async note(id) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l?.server?.lectureId) throw new ApiError(404, "이 강의의 노트를 엔진에서 찾지 못했어요.");
    const n = await this.api("GET", `/api/lectures/${l.server.lectureId}/note`);
    const base = this.o.serverUrl();
    const abs = (u) => (u && u.startsWith("/") ? base + u : u || null);
    return onePlacePerSlide({
      summaryMd: n.summaryMd || "",
      figureMode: n.figureMode,
      sections: (n.sections || []).map((s) => ({
        ord: s.ord,
        title: s.title,
        startSec: s.startSec,
        endSec: s.endSec,
        markdown: s.markdown || "",
        figureUrl: abs(s.figureUrl),
        slides: (s.slides || []).map((x) => ({ page: x.page, startSec: x.startSec, endSec: x.endSec, imageUrl: abs(x.imageUrl) })),
      })),
    });
  }

  async transcript(id) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l?.server?.lectureId) throw new ApiError(404, "이 강의의 받아쓴 글을 찾지 못했어요.");
    return this.api("GET", `/api/lectures/${l.server.lectureId}/transcript`);
  }

  /** 마크다운 원문. 엔진 주소가 바뀌면 깨지므로 슬라이드·그림 링크는 넣지 않는다 */
  async markdown(id) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l?.server?.lectureId) throw new ApiError(404, "이 강의의 노트를 엔진에서 찾지 못했어요.");
    return this.api("GET", `/api/lectures/${l.server.lectureId}/export/markdown?target=markdown&slides=false&figures=false`);
  }

  // ---------- 노션 ----------
  /**
   * 노트를 노션 페이지로 보낸다. 그림은 서버가 노션에 직접 올린다.
   * @param {{ token: string, pageId: string, title: string, edited?: { markdown: string, photos: string[] } }} p
   */
  async toNotion(id, { token, pageId, title, edited }) {
    const l = (await this.o.store.lectures()).find((x) => x.id === id);
    if (!l?.server?.lectureId) throw new ApiError(404, "이 강의의 노트를 엔진에서 찾지 못했어요.");
    const r = await this.api("POST", `/api/lectures/${l.server.lectureId}/export/notion`, { token, parentPage: pageId, title, ...edited });
    await this.patch(id, { notion: { url: r.url, at: new Date().toISOString() } });
    return { url: r.url, images: r.images };
  }

  // ---------- 과목 전체에 질문 ----------
  /** 색인이 어떤 검색 모델과 어떤 글로 만든 것인지. 지금 값과 다르면 질문하기 전에 다시 만든다 */
  indexKey(edited) {
    const e = this.o.embedder?.();
    return e ? `${e}:${edited?.editedAt || ""}` : undefined;
  }

  async freshIndex(l) {
    const ed = await this.o.editedNote(l.id);
    const key = this.indexKey(ed);
    if (key && l.index === key) return;
    const sections = ed?.sections.map((s) => ({
      title: String(s.title || "").slice(0, 300),
      startSec: s.startSec,
      endSec: s.endSec,
      pages: [...new Set((s.slides || []).map((x) => x.page))],
      markdown: String(s.markdown || ""),
    }));
    await this.api("POST", `/api/lectures/${l.server.lectureId}/index`, sections ? { sections } : {});
    await this.patch(l.id, { index: key });
  }

  /**
   * 과목의 노트 전체에서 답을 찾는다. 외부 AI 를 끄고 올린 강의는 내용이 밖으로 나가지 않게 뺀다.
   * 근거의 lectureId 는 앱의 강의 id 로 바꿔 돌려준다(누르면 그 노트를 연다).
   */
  async ask(courseId, question, onlyLectureId) {
    const done = (await this.o.store.lectures()).filter(
      (l) => l.courseId === courseId && l.status === "done" && l.server?.lectureId && (!onlyLectureId || l.id === onlyLectureId),
    );
    const use = done.filter((l) => l.options?.allowExternalLlm !== false);
    if (!use.length)
      throw new ApiError(0, done.length ? "이 과목의 강의는 모두 외부 AI를 끄고 올려서 질문할 수 없어요." : "다 만든 노트가 있어야 질문할 수 있어요.");
    const why = await this.o.askNotReady();
    if (why) throw new ApiError(0, why);
    for (const l of use) await this.freshIndex(l);
    const r = await this.api("POST", `/api/courses/${use[0].server.courseId}/ask`, { question, lectureIds: use.map((l) => l.server.lectureId) });
    const local = new Map(use.map((l) => [l.server.lectureId, l.id]));
    return {
      answer: r.abstained ? "" : String(r.answer || ""),
      abstained: !!r.abstained,
      skipped: done.length - use.length,
      cached: !!r.cache?.hit,
      citations: (r.citations || []).map((c) => ({
        ref: c.ref,
        label: c.label,
        lectureId: local.get(c.lectureId) || "",
        kind: c.kind,
        startSec: c.startSec ?? null,
        endSec: c.endSec ?? null,
        pageNo: c.pageNo ?? null,
      })),
    };
  }

  /** 노트 화면 챗봇: 지금 노트를 소제목 조각으로 보내 그 안에서만 찾아 답한다 (worker app/note_rag.py) */
  async askNote(l, question, chunks, lines) {
    if (!chunks.length) throw new ApiError(0, "노트가 비어 있어서 찾을 곳이 없어요.");
    const why = await this.o.askNotReady();
    if (why) throw new ApiError(0, why);
    const w = this.o.worker();
    if (!w) throw new ApiError(0, "노트 엔진이 켜지는 중이에요. 준비되면 다시 질문해 주세요.");
    const r = await fetch(`${w.url}/rag/note_ask`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-token": w.token },
      body: JSON.stringify({ key: l.id, question, chunks, lines, allowExternalLlm: l.options?.allowExternalLlm !== false }),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      let msg = t;
      try {
        msg = JSON.parse(t).detail || t;
      } catch {}
      throw new ApiError(r.status, r.status === 503 ? "AI가 답을 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요." : String(msg).slice(0, 300));
    }
    const a = await r.json();
    return {
      answer: a.abstained ? "" : String(a.answer || ""),
      abstained: !!a.abstained,
      cached: !!a.cache?.hit,
      models: Array.isArray(a.models) ? a.models : [],
      citations: (a.citations || []).map((c) => ({
        ref: c.ref,
        label: c.label || "",
        lectureId: l.id,
        kind: c.kind || "note",
        section: c.section || "",
        head: c.head || "",
        startSec: c.startSec ?? null,
        endSec: c.endSec ?? null,
        pageNo: null,
      })),
    };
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

/** 서버가 준 "노트를 쓴 모델" 목록을 앱에 저장할 모양으로(모르면 undefined) */
function models(v) {
  if (!Array.isArray(v)) return undefined;
  return v
    .filter((m) => m && typeof m.model === "string")
    .slice(0, 30)
    .map((m) => ({ provider: String(m.provider || ""), model: m.model, calls: Number(m.calls) || 0 }));
}

/** 서버는 진행을 0~1 로 준다. 화면은 0~100 */
const pct = (v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 100);

function friendly(e) {
  const m = String(e?.message ?? e ?? "");
  // 429 는 낱말로만 본다(ffmpeg 종료 코드 4294967294 같은 숫자에 걸리지 않게)
  if (/RateLimit|\b429\b|quota/i.test(m)) return "무료 AI 사용 한도에 걸렸어요. 잠시 뒤 다시 시도하거나 키를 하나 더 연결해 주세요.";
  if (/out of memory|CUDA/i.test(m)) return "그래픽카드 메모리가 모자랐어요. 설정에서 받아쓰기를 CPU나 API로 바꿔 보세요.";
  if (/ENGINE_RESTARTED/.test(m)) return "앱이 꺼지는 바람에 노트 만들기가 멈췄어요. 다시 시도해 주세요.";
  if (/전사 결과가 비어/.test(m)) return "녹음에서 말소리를 찾지 못했어요. 무음 파일인지 확인해 주세요.";
  if (/No deployments|no healthy deployments|API key|AuthenticationError/i.test(m)) return "AI 연결이 안 돼요. 설정의 AI 연결에서 키를 확인해 주세요.";
  if (/AI worker error/.test(m)) return "노트 엔진이 답을 만들지 못했어요. 잠시 뒤 다시 해 주세요.";
  return m.slice(0, 300) || "처리하다가 멈췄어요.";
}

/** 노션으로 보내다 난 오류를 사용자가 고칠 수 있는 말로 */
function notionError(e) {
  const m = String(e?.message ?? e ?? "");
  if (/Notion rejected the token/.test(m)) return "노션이 토큰을 받아 주지 않아요. 연결을 끊고 새 토큰으로 다시 연결해 주세요.";
  if (/Notion page not found/.test(m)) return "노션에서 그 페이지를 찾지 못했어요. 페이지를 지웠거나 통합 연결이 풀렸는지 확인해 주세요.";
  if (/Notion is unreachable/.test(m)) return "노션에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";
  const n = m.match(/Notion error (\d+)/);
  if (n?.[1] === "429") return "노션이 잠시 바빠요. 1분쯤 뒤에 다시 해 주세요.";
  if (n?.[1] === "403") return "통합에 글을 넣을 권한이 없어요. 노션 통합 설정에서 '콘텐츠 입력'을 켜 주세요.";
  if (n) return `노션이 노트를 받지 못했어요 (${n[1]}). 잠시 뒤 다시 해 주세요.`;
  return friendly(e);
}

module.exports = { Processor, friendly, notionError };
