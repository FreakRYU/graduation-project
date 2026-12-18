// 다시노트 데스크톱 껍데기. 화면은 dist/(또는 개발 중에는 Vite 주소)를 띄우고,
// OS 가 필요한 일(사양 확인, 키 암호화 저장, 외부 서비스 확인, 브라우저 열기)만 여기서 한다.
const { app, BrowserWindow, dialog, ipcMain, protocol, safeStorage, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { Downloader } = require("./downloads.cjs");
const { Services } = require("./services.cjs");
const { Processor, friendly, notionError } = require("./processor.cjs");
const { fetchQuota } = require("./quota.cjs");
const { createReadStream } = require("node:fs");
const { Readable } = require("node:stream");

// 노트 화면에서 녹음을 듣는다: dasi-audio://lecture/<강의 id>. 녹음은 엔진 저장 폴더에만 있다
protocol.registerSchemesAsPrivileged([{ scheme: "dasi-audio", privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
const AUDIO_TYPE = { mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm", flac: "audio/flac", aac: "audio/aac" };
const { addSample, sampleNote, sampleMarkdown } = require("./sample.cjs");

const DEV_URL = process.env.DASI_DEV_URL;

// 설치본과 개발 버전이 강의 목록·노트 DB 를 섞어 쓰지 않게 데이터 폴더를 나눈다
if (app.isPackaged && !app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", path.join(app.getPath("appData"), "dasi"));

function dataFile(name) {
  return path.join(app.getPath("userData"), name);
}

async function readJson(name, fallback) {
  try {
    return JSON.parse(await fs.readFile(dataFile(name), "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(name, value) {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  const file = dataFile(name);
  await fs.writeFile(`${file}.tmp`, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(`${file}.tmp`, file);
}

// ---------- 키 저장: Windows 사용자 계정으로 암호화(DPAPI). 화면에는 끝 4자리만 돌려준다 ----------
async function saveSecret(name, value) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("이 PC에서 키를 암호화해 저장할 수 없어요.");
  }
  const all = await readJson("secrets.json", {});
  all[name] = safeStorage.encryptString(value).toString("base64");
  await writeJson("secrets.json", all);
  return value.slice(-4);
}

async function loadSecret(name) {
  const all = await readJson("secrets.json", {});
  if (!all[name]) return "";
  return safeStorage.decryptString(Buffer.from(all[name], "base64"));
}

async function removeSecret(name) {
  const all = await readJson("secrets.json", {});
  delete all[name];
  await writeJson("secrets.json", all);
}

// ---------- 외부 확인 공통 ----------
async function call(url, init = {}) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
    const type = res.headers.get("content-type") || "";
    const body = type.includes("json") ? await res.json().catch(() => null) : null;
    return { status: res.status, body, json: type.includes("json") };
  } catch (e) {
    return { status: 0, body: null, json: false, error: String(e && e.message ? e.message : e) };
  }
}

function fail(message) {
  return { ok: false, message };
}

function commonFailure(r, what) {
  if (r.status === 0) return fail("인터넷 연결을 확인해 주세요. 응답이 오지 않았어요.");
  if (r.status === 401 || r.status === 403) return fail(`${what}${what.endsWith("키") ? "가" : "이"} 맞지 않아요. 복사할 때 앞뒤가 빠지지 않았는지 확인해 주세요.`);
  return fail(`확인하지 못했어요 (응답 ${r.status}). 잠시 뒤 다시 해 주세요.`);
}

// ---------- AI 키 확인 ----------
const aiChecks = {
  gemini: (key) => call(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(key)}`),
  groq: (key) => call("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` } }),
  openrouter: (key) => call("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } }),
  openai: (key) => call("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } }),
  anthropic: (key) =>
    call("https://api.anthropic.com/v1/models", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } }),
};

async function verifyAi(provider, key) {
  key = String(key || "").trim();
  const check = aiChecks[provider];
  if (!check) return fail("모르는 공급자예요.");
  if (key.length < 10) return fail("키가 너무 짧아요. 전체를 복사해 붙여 넣어 주세요.");
  const r = await check(key);
  // Gemini 는 잘못된 키에 400 을 준다
  if (r.status === 400 && provider === "gemini") return fail("키가 맞지 않아요. 복사할 때 앞뒤가 빠지지 않았는지 확인해 주세요.");
  if (r.status === 429) {
    const last4 = await saveSecret(`ai.${provider}`, key);
    services?.syncLlmKeys().catch(() => {});
    return { ok: true, last4, message: "키는 맞아요. 지금은 사용량 한도가 차 있어서 풀리면 쓰여요." };
  }
  if (r.status < 200 || r.status >= 300) return commonFailure(r, "키");
  const last4 = await saveSecret(`ai.${provider}`, key);
  services?.syncLlmKeys().catch(() => {});
  return { ok: true, last4, message: "연결됐어요." };
}

async function verifyFreellm(url, key) {
  let base = String(url || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) base = `http://${base}`;
  base = base.replace(/\/v1$/, "");
  const r = await call(`${base}/v1/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (r.status === 0) return fail("그 주소에서 freellmapi가 응답하지 않아요. 켜져 있는지, 주소가 맞는지 확인해 주세요.");
  if (r.status >= 200 && r.status < 300 && r.json) {
    const count = Array.isArray(r.body?.data) ? r.body.data.length : 0;
    const last4 = key ? await saveSecret("ai.freellmapi", String(key).trim()) : "";
    return { ok: true, last4, base, message: `연결됐어요. 쓸 수 있는 모델 ${count}개를 찾았어요.` };
  }
  return commonFailure(r, "통합 키");
}

// ---------- Canvas LMS ----------
// 학교 화면 주소와 Canvas API 주소가 다른 곳. 화면 주소를 넣어도 Canvas 쪽으로 보낸다
const canvasHosts = { "e-campus.khu.ac.kr": "khcanvas.khu.ac.kr" };
function canvasBase(input) {
  let s = String(input || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return `${u.protocol}//${canvasHosts[u.host] || u.host}`;
  } catch {
    return "";
  }
}

async function verifyCanvas(input, token) {
  const base = canvasBase(input);
  token = String(token || "").trim();
  if (!base) return fail("학교 LMS 주소를 확인해 주세요. 예: e-campus.khu.ac.kr");
  if (token.length < 10) return fail("토큰이 너무 짧아요. 전체를 복사해 붙여 넣어 주세요.");
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const me = await call(`${base}/api/v1/users/self`, auth);
  if (me.status === 0) return fail("그 주소에 연결하지 못했어요. 주소와 인터넷 연결을 확인해 주세요.");
  if (me.status === 401) return fail("토큰이 맞지 않거나 만료됐어요. Canvas에서 새로 만들어 주세요.");
  if (me.status === 403) return fail("학교에서 학생 토큰 사용을 막아 둔 것 같아요. 강의자료 PDF는 직접 올려도 돼요.");
  if (!me.json || !me.body || !me.body.id) return fail("이 주소는 Canvas LMS가 아닌 것 같아요.");
  const list = await call(`${base}/api/v1/courses?enrollment_state=active&per_page=100`, auth);
  const courses = Array.isArray(list.body)
    ? list.body.filter((c) => c && c.id && c.name).map((c) => ({ id: String(c.id), name: String(c.name) }))
    : [];
  const last4 = await saveSecret("lms.canvas", token);
  return { ok: true, last4, base, user: String(me.body.name || me.body.short_name || ""), courses };
}

// ---------- 노션 ----------
// 개발 중에는 가짜 노션으로 시험할 수 있다(엔진도 같은 환경 변수를 본다)
const NOTION_API = (!app.isPackaged && process.env.NOTION_API) || "https://api.notion.com/v1";
function notionPageId(link) {
  const m = String(link || "").replace(/-/g, "").match(/([0-9a-f]{32})(?:[?#]|$)/i);
  return m ? m[1] : "";
}

function notionTitle(page) {
  const props = page && page.properties ? Object.values(page.properties) : [];
  const t = props.find((p) => p && p.type === "title");
  return t && Array.isArray(t.title) ? t.title.map((x) => x.plain_text).join("") : "";
}

async function verifyNotion(token, link) {
  token = String(token || "").trim();
  const id = notionPageId(link);
  if (token.length < 10) return fail("통합 토큰이 너무 짧아요. 전체를 복사해 붙여 넣어 주세요.");
  if (!id) return fail("페이지 링크에서 페이지를 찾지 못했어요. 노션에서 '링크 복사'한 주소를 그대로 붙여 넣어 주세요.");
  const headers = { headers: { Authorization: `Bearer ${token}`, "Notion-Version": "2022-06-28" } };
  const me = await call(`${NOTION_API}/users/me`, headers);
  if (me.status !== 200) return commonFailure(me, "통합 토큰");
  const page = await call(`${NOTION_API}/pages/${id}`, headers);
  if (page.status === 404)
    return fail("토큰은 맞는데 그 페이지에 통합이 초대되지 않았어요. 페이지 오른쪽 위 … → 연결에서 통합을 추가해 주세요.");
  if (page.status !== 200) return commonFailure(page, "통합 토큰");
  const last4 = await saveSecret("export.notion", token);
  const title = notionTitle(page.body) || "제목 없는 페이지";
  // 연결하자마자 노트를 보내도 읽을 수 있게 여기서 먼저 저장한다
  await writeJson("setup.json", { ...(await readJson("setup.json", {})), notion: { title, last4, pageId: id } });
  return { ok: true, last4, pageId: id, title };
}

// ---------- PC 사양 ----------
function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 8000, windowsHide: true }, (err, stdout) => resolve(err ? "" : String(stdout)));
  });
}

// CUDA 12 를 쓰려면 Windows 드라이버 527.41 이상
const MIN_DRIVER = 527.41;

async function detectHardware() {
  let gpu = null;
  const smi = await run("nvidia-smi", ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"]);
  const line = smi.split(/\r?\n/).find((l) => l.trim());
  if (line) {
    const [name, mem, driver] = line.split(",").map((s) => s.trim());
    gpu = { name, vramMB: Number(mem) || 0, driver, nvidia: true, driverOk: parseFloat(driver) >= MIN_DRIVER };
  }
  let others = [];
  if (!gpu && process.platform === "win32") {
    const out = await run("powershell.exe", [
      "-NoProfile",
      "-Command",
      "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
    ]);
    others = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const nv = others.find((n) => /nvidia/i.test(n));
    if (nv) gpu = { name: nv, vramMB: 0, driver: "", nvidia: true, driverOk: false };
  }
  let disk = { freeGB: 0, path: app.getPath("userData") };
  try {
    const st = await fs.statfs(app.getPath("userData"));
    disk.freeGB = Math.round(((st.bavail * st.bsize) / 1024 ** 3) * 10) / 10;
  } catch {}
  const cpus = os.cpus();
  return {
    gpu,
    others,
    cpu: { model: (cpus[0] && cpus[0].model.trim()) || "알 수 없음", cores: cpus.length },
    ramGB: Math.round(os.totalmem() / 1024 ** 3),
    disk,
  };
}

// ---------- 창 ----------
function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: "#08080a",
    title: "다시노트",
    titleBarStyle: "hidden",
    // 창 단추 칸은 투명하게: 뒤의 앱 제목줄(색, 아래 선)이 그대로 비쳐 한 줄로 이어 보이게
    titleBarOverlay: { color: "#00000000", symbolColor: "#c4c4cc", height: 44 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once("ready-to-show", () => win.show());
  // 화면 안의 링크는 앱 안에서 열지 않고 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!(DEV_URL && url.startsWith(DEV_URL))) e.preventDefault();
  });
  // 개발 확인용: DASI_SHOT=파일경로 로 실행하면 첫 화면과 사양 확인 결과를 남기고 닫는다
  if (process.env.DASI_SHOT) {
    win.webContents.once("did-finish-load", async () => {
      await new Promise((r) => setTimeout(r, 2500));
      const img = await win.webContents.capturePage();
      await fs.writeFile(process.env.DASI_SHOT, img.toPNG());
      console.log("[dasi] hardware", JSON.stringify(await detectHardware()));
      console.log("[dasi] encryption", safeStorage.isEncryptionAvailable());
      const dl = await getDownloader().status();
      console.log("[dasi] downloads", dl.dir, dl.items.map((x) => `${x.id}:${x.state}`).join(" "), "free", dl.free, "need", dl.need);
      app.quit();
    });
  }
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

ipcMain.handle("setup:get", () => readJson("setup.json", {}));
// 화면 밝기에 맞춰 Windows 창 단추(최소화·최대화·닫기) 칸과 창 바탕색을 바꾼다
ipcMain.handle("theme:set", (e, theme) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  const light = theme === "light";
  try {
    win.setTitleBarOverlay({ color: "#00000000", symbolColor: light ? "#344054" : "#c4c4cc", height: 44 });
  } catch {
    /* 창 단추 칸이 없는 환경 */
  }
  win.setBackgroundColor(light ? "#f5f1ff" : "#08080a");
});
ipcMain.handle("setup:save", async (_e, patch) => {
  const cur = await readJson("setup.json", {});
  const next = { ...cur, ...patch, savedAt: new Date().toISOString() };
  await writeJson("setup.json", next);
  // 설정을 마쳤거나, 마친 뒤 워커에 넘기는 값이 바뀌면 워커를 다시 띄운다
  const key = (x) => JSON.stringify([!!x.finished, x.stt]);
  const llmKey = (x) => JSON.stringify([x.ai?.mode === "existing", x.ai?.existing?.base]);
  if (next.finished && !cur.finished) getServices().start();
  else if (next.finished && llmKey(cur) !== llmKey(next)) getServices().restartLlm().catch((e) => console.error("[dasi] llm", e));
  else if (next.finished && key(cur) !== key(next)) scheduleWorker();
  return next;
});
// 처음 켤 때 샘플 과목을 넣는다. 화면이 목록을 읽기 전에 끝나야 하므로 두 목록이 같은 약속을 기다린다
let sampleReady;
const withSample = () =>
  (sampleReady ??= addSample({ readJson, writeJson, editLectures: (fn) => getProcessor().edit(fn) }).catch((e) => console.error("[dasi] sample", e)));
ipcMain.handle("courses:get", async () => {
  await withSample();
  return readJson("courses.json", []);
});
ipcMain.handle("courses:save", async (_e, list) => {
  if (!Array.isArray(list)) return;
  await writeJson("courses.json", list);
});
ipcMain.handle("hw:detect", () => detectHardware());
ipcMain.handle("ai:verify", (_e, provider, key) => verifyAi(provider, key));
ipcMain.handle("ai:freellm", (_e, url, key) => verifyFreellm(url, key));
ipcMain.handle("lms:canvas", (_e, base, token) => verifyCanvas(base, token));
ipcMain.handle("export:notion", (_e, token, link) => verifyNotion(token, link));
ipcMain.handle("secret:has", async (_e, name) => {
  const v = await loadSecret(name).catch(() => "");
  return v ? v.slice(-4) : "";
});
ipcMain.handle("secret:remove", async (_e, name) => {
  await removeSecret(name);
  if (String(name).startsWith("ai.")) services?.syncLlmKeys().catch(() => {});
});
ipcMain.handle("open:url", (_e, url) => {
  if (typeof url === "string" && /^https:\/\//.test(url)) return shell.openExternal(url);
});

// ---------- 강의 회차: 녹음·강의자료를 앱 폴더로 복사해 둔다 ----------
const AUDIO_EXT = ["mp3", "m4a", "wav", "aac", "flac", "ogg", "opus", "webm", "mp4", "mov", "wma"];
const MATERIAL_EXT = ["pdf", "ppt", "pptx"];
const lectureDir = (id) => path.join(app.getPath("userData"), "storage", "lectures", id);
const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

async function freeAt(dir) {
  try {
    const s = await fs.statfs(dir);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

async function createLecture(input) {
  const i = input || {};
  const n = Number(i.sessionNo);
  if (typeof i.courseId !== "string" || !Number.isInteger(n) || n < 1 || n > 99) return fail("회차 정보를 다시 확인해 주세요.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(i.date))) return fail("수업한 날을 다시 골라 주세요.");
  const title = String(i.title || `${n}회차`).trim().slice(0, 80);
  const audioPath = i.audio?.path;
  if (!audioPath || !path.isAbsolute(audioPath) || !AUDIO_EXT.includes(extOf(audioPath))) return fail("녹음 파일을 다시 골라 주세요.");
  const matPath = i.material?.path;
  if (matPath && (!path.isAbsolute(matPath) || !MATERIAL_EXT.includes(extOf(matPath)))) return fail("강의자료를 다시 골라 주세요.");

  const list = await readJson("lectures.json", []);
  if (list.some((l) => l.courseId === i.courseId && l.sessionNo === n)) return fail(`${n}회차는 이미 있어요. 다른 번호를 넣어 주세요.`);

  let aStat, mStat;
  try {
    aStat = await fs.stat(audioPath);
    if (matPath) mStat = await fs.stat(matPath);
  } catch {
    return fail("고른 파일을 열 수 없어요. 옮겨졌거나 지워졌는지 확인해 주세요.");
  }
  const root = path.join(app.getPath("userData"), "storage");
  await fs.mkdir(root, { recursive: true });
  // 복사할 양 + 작업 여유(16kHz 변환본·슬라이드 그림 등) 1GB
  const need = aStat.size + (mStat?.size ?? 0) + 1024 ** 3;
  const free = await freeAt(root);
  if (free != null && free < need) {
    const gb = ((need - free) / 1024 ** 3).toFixed(1);
    return fail(`저장 공간이 ${gb} GB 모자라요. C: 드라이브에서 필요 없는 파일을 정리한 뒤 다시 올려 주세요.`);
  }

  const id = crypto.randomUUID();
  const dir = lectureDir(id);
  try {
    await fs.mkdir(dir, { recursive: true });
    const audioDest = path.join(dir, `audio.${extOf(audioPath)}`);
    await fs.copyFile(audioPath, audioDest);
    let material;
    if (matPath) {
      const dest = path.join(dir, `material.${extOf(matPath)}`);
      await fs.copyFile(matPath, dest);
      material = { name: path.basename(matPath), size: mStat.size, path: dest, kind: extOf(matPath) === "pdf" ? "pdf" : "ppt" };
    }
    const sec = Number(i.audio.seconds);
    const lecture = {
      id,
      courseId: i.courseId,
      sessionNo: n,
      title,
      date: i.date,
      audio: { name: path.basename(audioPath), size: aStat.size, path: audioDest, ...(sec > 0 ? { seconds: sec } : {}) },
      ...(material ? { material } : {}),
      options: {
        figureMode: ["slides", "generated", "both", "none"].includes(i.options?.figureMode) ? i.options.figureMode : "slides",
        allowExternalLlm: i.options?.allowExternalLlm !== false,
        noteMode: i.options?.noteMode === "single" ? "single" : "pipeline",
      },
      status: "queued",
      createdAt: new Date().toISOString(),
    };
    await getProcessor().edit((all) => {
      all.push(lecture);
    });
    getProcessor().kick();
    return { ok: true, lecture };
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    return fail(e.code === "ENOSPC" ? "복사하다가 저장 공간이 다 찼어요." : "파일을 앱으로 옮기지 못했어요. 다시 해 주세요.");
  }
}

async function removeLectures(pred) {
  // 처리기가 lectures.json 을 고치는 중일 수 있어 같은 줄에 세워 지운다
  const gone = await getProcessor().edit((list) => {
    const out = list.filter(pred);
    const keep = list.filter((l) => !pred(l));
    list.splice(0, list.length, ...keep);
    return out;
  });
  for (const l of gone) {
    await getProcessor().forgetLecture(l);
    await fs.rm(lectureDir(l.id), { recursive: true, force: true }).catch(() => {});
  }
  return gone.length;
}
ipcMain.handle("lectures:get", async () => {
  await withSample();
  return readJson("lectures.json", []);
});
ipcMain.handle("lecture:create", (_e, input) => createLecture(input));
ipcMain.handle("lecture:remove", (_e, id) => removeLectures((l) => l.id === id));
ipcMain.handle("lectures:removeCourse", async (_e, courseId) => {
  await editAsks((all) => void delete all[courseId]);
  const n = await removeLectures((l) => l.courseId === courseId);
  await getProcessor().forgetCourse(courseId);
  return n;
});

// ---------- 내려받기 ----------
let downloader;
function getDownloader() {
  if (!downloader) {
    // 모델은 앱 업데이트·재설치에도 남도록 앱 폴더 바깥(LOCALAPPDATA)에 둔다
    const base = process.env.LOCALAPPDATA || app.getPath("userData");
    downloader = new Downloader({
      stateFile: dataFile("downloads.json"),
      defaultDir: path.join(base, "dasi", "models"),
      readSetup: () => readJson("setup.json", {}),
    });
    let doneBefore = null;
    downloader.on("progress", (s) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send("dl:progress", s);
      // 새로 다 받은 모델이 생기면 워커가 그 폴더를 쓰도록 다시 띄운다
      const done = s.items.filter((x) => x.state === "done").map((x) => x.id).join(",");
      if (doneBefore !== null && done !== doneBefore) scheduleWorker();
      doneBefore = done;
    });
  }
  return downloader;
}
ipcMain.handle("dl:status", () => getDownloader().status());
ipcMain.handle("dl:start", () => {
  getDownloader().start().catch((e) => console.error("[dasi] download", e));
});
ipcMain.handle("dl:pause", () => getDownloader().pause());
ipcMain.handle("dl:option", (_e, patch) => getDownloader().setOption(patch ?? {}));
ipcMain.handle("dl:pickDir", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: "모델을 받을 폴더",
    properties: ["openDirectory", "createDirectory"],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const dir = path.join(r.filePaths[0], "dasi-models");
  await getDownloader().setOption({ dir });
  return dir;
});

// ---------- AI 워커 ----------
/** 설정에서 고른 것과 받은 모델을 워커 환경변수로 */
async function workerEnv() {
  const s = await readJson("setup.json", {});
  const dl = await getDownloader().status();
  const done = new Set(dl.items.filter((x) => x.state === "done").map((x) => x.id));
  const env = {
    MODELS_DIR: dl.dir,
    // 받은 모델만 쓰고 실행 중에 Hugging Face 에서 몰래 받지 않는다
    HF_HUB_OFFLINE: "1",
    STT_PROVIDER: s.stt?.mode === "api" ? "api" : "faster_whisper",
    WHISPER_DEVICE: s.stt?.mode === "cpu" ? "cpu" : "auto",
    // 검색을 이 PC에서 하기로 했어도 모델을 다 받기 전에는 가벼운 임시 방식으로 둔다
    // "외부 서비스로"도 아직 여기로 온다: 앱이 등록하는 무료 키에는 1024차원 임베딩이 없어 api 로 두면 색인이 실패한다
    EMBEDDER: s.stt?.search !== "api" && done.has("embed") ? "bge_m3" : "hash",
    RERANKER: done.has("rerank") ? "bge" : "none",
  };
  const groq = await loadSecret("ai.groq").catch(() => "");
  if (s.stt?.mode === "api" && groq) {
    env.STT_API_BASE = "https://api.groq.com/openai/v1";
    env.STT_API_KEY = groq;
  }
  const gemini = await loadSecret("ai.gemini").catch(() => "");
  if (gemini) env.GEMINI_API_KEY = gemini;
  return env;
}

// ---------- 노트 엔진: 내장 Postgres + 서버 + 워커 ----------
/** 한 번 만들어 DPAPI 로 저장해 두는 내부 비밀값 (사용자는 모른다) */
async function internalSecret(name, make) {
  let v = await loadSecret(name).catch(() => "");
  if (!v) {
    v = make();
    await saveSecret(name, v);
  }
  return v;
}
const alnum = (n) => crypto.randomBytes(n).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, n);

/** 무료 LLM 라우터 설정: 이미 띄운 freellmapi 를 쓰기로 했으면 그 주소, 아니면 앱에 넣은 것 + 사용자 무료 키 */
async function llmConfig() {
  const s = await readJson("setup.json", {});
  if (s.ai?.mode === "existing" && s.ai.existing?.base) {
    return { external: { base: s.ai.existing.base, key: await loadSecret("ai.freellmapi").catch(() => "") }, keys: {} };
  }
  const keys = {};
  for (const p of ["gemini", "groq", "openrouter"]) keys[p] = await loadSecret(`ai.${p}`).catch(() => "");
  return { keys };
}

async function engineSecrets() {
  return {
    llmKey: await internalSecret("app.llmKey", () => crypto.randomBytes(32).toString("hex")),
    llmAdmin: JSON.parse(
      await internalSecret("app.llmAdmin", () => JSON.stringify({ email: "dasi@dasi.app", password: alnum(32) })),
    ),
    dbPassword: await internalSecret("app.db", () => alnum(32)),
    jwt: await internalSecret("app.jwt", () => crypto.randomBytes(48).toString("base64")),
    integration: await internalSecret("app.integration", () => crypto.randomBytes(32).toString("base64")),
  };
}

/** 서버에 들어갈 앱 안의 로컬 계정. fresh 면 새로 만든다(비밀값을 잃어 예전 계정에 못 들어갈 때) */
async function localAccount(fresh) {
  if (fresh) await removeSecret("app.account").catch(() => {});
  const raw = await internalSecret("app.account", () =>
    JSON.stringify({ email: `me-${alnum(10).toLowerCase()}@dasi.app`, password: alnum(32) }),
  );
  const s = await readJson("setup.json", {});
  return { ...JSON.parse(raw), name: String(s.profile?.name || "나").slice(0, 100) };
}

const broadcast = (ch, v) => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(ch, v);
};

let services;
function getServices() {
  if (!services) {
    services = new Services({
      resourcesPath: app.isPackaged ? process.resourcesPath : undefined,
      appDir: path.join(__dirname, ".."),
      dataDir: path.join(app.getPath("userData"), "engine"),
      logDir: path.join(app.getPath("userData"), "logs"),
      secrets: engineSecrets,
      llm: llmConfig,
      workerEnv,
    });
    services.on("state", (st) => {
      broadcast("worker:state", st);
      if (st.state === "ready") getProcessor().kick();
    });
  }
  return services;
}

/** PowerPoint 가 깔려 있으면 PDF 로 바꾼다(없으면 false) */
function pptToPdf(src, dst) {
  const q = (p) => p.replace(/'/g, "''");
  const ps = `$ErrorActionPreference='Stop'; $pp = New-Object -ComObject PowerPoint.Application; try { $d = $pp.Presentations.Open('${q(src)}', $true, $false, $false); $d.SaveAs('${q(dst)}', 32); $d.Close() } finally { $pp.Quit() }`;
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { timeout: 180_000, windowsHide: true }, (err) => resolve(!err));
  });
}

/** 노트를 만들기 시작할 수 없는 이유. 준비됐으면 null */
async function notReady() {
  if (app.isPackaged) {
    // 개발 PC 는 Hugging Face 캐시의 모델을 쓰므로 설치본에서만 본다
    const s = await getDownloader().status();
    const left = s.items.filter((x) => ["whisper", "cuda"].includes(x.id) && x.state !== "done");
    if (left.length) return "받아쓰기 모델을 다 받으면 시작해요";
  }
  if (workerTimer || services?.status().worker.state !== "ready") return "노트 엔진이 켜지면 시작해요";
  return null;
}

let processor;
function getProcessor() {
  if (!processor) {
    processor = new Processor({
      serverUrl: () => services?.serverUrl() ?? null,
      worker: () => services?.workerInfo() ?? null,
      store: {
        lectures: () => readJson("lectures.json", []),
        saveLectures: (l) => writeJson("lectures.json", l),
        courses: () => readJson("courses.json", []),
        map: () => readJson("server-map.json", {}),
        saveMap: (m) => writeJson("server-map.json", m),
      },
      account: localAccount,
      notReady,
      embedder: () => services?.status().worker.health?.embedder,
      editedNote,
      // 질문은 받아쓰기 모델이 없어도 된다
      askNotReady: async () =>
        workerTimer || services?.status().worker.state !== "ready" ? "노트 엔진이 켜지는 중이에요. 준비되면 다시 질문해 주세요." : null,
      lectureDir,
      pptToPdf,
    });
    processor.on("changed", (list) => broadcast("lectures:changed", list));
  }
  return processor;
}

let workerTimer;
function scheduleWorker(delay = 1500) {
  clearTimeout(workerTimer);
  workerTimer = setTimeout(async () => {
    const mine = workerTimer;
    const ok = await getServices().restartWorker().catch((e) => console.error("[dasi] engine", e));
    if (workerTimer !== mine) return; // 그사이 새로 예약됐다
    workerTimer = null;
    if (ok === false) scheduleWorker(30_000); // 노트를 만드는 중이면 끝날 때까지 기다렸다가 다시
  }, delay);
}
ipcMain.handle("worker:status", () => getServices().status());
ipcMain.handle("worker:restart", async () => {
  const s = getServices();
  if (s.status().state === "failed") {
    await s.stop();
    return s.start();
  }
  return s.restartWorker();
});
ipcMain.handle("lecture:retry", (_e, id) => getProcessor().retry(id));
/** 노트 보기: 실패하면 { error } 로 돌려 화면이 이유를 보여 준다 */
const noteCall = (fn) => async (_e, id) => {
  try {
    return await fn(getProcessor(), id);
  } catch (e) {
    return { error: String(e?.message || e) };
  }
};
const isSample = async (id) => !!(await readJson("lectures.json", [])).find((l) => l.id === id)?.sample;

// ---------- 사용자가 고친 노트 ----------
// 엔진이 만든 원본은 그대로 두고, 고친 노트는 강의 폴더의 note-edit.json 에 따로 둔다.
// 슬라이드 주소는 엔진 포트가 바뀌어도 열리게 "/api/..." 처럼 앞을 떼고 저장하고, 읽을 때 지금 주소를 붙인다.
const editFile = async (id) => {
  if (!(await readJson("lectures.json", [])).some((l) => l.id === id)) throw new Error("이 강의를 찾지 못했어요.");
  return path.join(lectureDir(id), "note-edit.json");
};
const engineBase = () => services?.serverUrl() ?? "";
const mapUrls = (note, fn) => ({
  ...note,
  sections: (note.sections || []).map((s) => ({
    ...s,
    figureUrl: s.figureUrl ? fn(s.figureUrl) : null,
    slides: (s.slides || []).map((x) => ({ ...x, imageUrl: fn(x.imageUrl) })),
    ...(s.media ? { media: s.media.map((m) => ({ ...m, url: fn(m.url) })) } : {}),
  })),
});
const toRel = (u) => {
  const b = engineBase();
  return b && typeof u === "string" && u.startsWith(b + "/") ? u.slice(b.length) : u;
};
const toAbs = (u) => (typeof u === "string" && u.startsWith("/") ? engineBase() + u : u);
/** 고친 노트에도 예전 엔진이 두 구간에 겹쳐 넣은 슬라이드가 남아 있다. 가장 오래 띄운 구간 것 하나만 남긴다 */
function oneSlideEach(n) {
  const owner = new Map();
  for (const s of n.sections || [])
    for (const m of s.media || [])
      if (m.kind === "slide" && !m.cid) {
        const dur = (m.endSec ?? 0) - (m.startSec ?? 0);
        if (!owner.has(m.page) || dur > owner.get(m.page).dur) owner.set(m.page, { dur, m });
      }
  for (const s of n.sections || []) {
    if (!s.media) continue;
    // 사용자가 복사해 넣은 슬라이드(cid)는 일부러 겹친 것이라 남긴다
    s.media = s.media.filter((m) => m.kind !== "slide" || m.cid || owner.get(m.page).m === m);
    s.slides = (s.slides || []).filter((x) => s.media.some((m) => m.kind === "slide" && m.page === x.page));
  }
  return n;
}
async function editedNote(id) {
  try {
    return { ...oneSlideEach(mapUrls(JSON.parse(await fs.readFile(await editFile(id), "utf8")), toAbs)), edited: true };
  } catch {
    return null;
  }
}
const mmss = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
/** 고친 노트 → 마크다운 (그림·슬라이드는 넣지 않는다. 원본 내보내기와 같은 규칙) */
function editedMarkdown(n, title) {
  const out = [`# ${title}`, ""];
  if (n.summaryMd?.trim()) out.push(n.summaryMd.trim(), "");
  for (const s of n.sections) out.push(`## [${mmss(s.startSec)} ~ ${mmss(s.endSec)}] ${s.title}`, "", String(s.markdown || "").replace(/^\s*(?:#{1,2} [^\n]*|### \[[^\n]*)\n+/, "").trim(), "");
  return out.join("\n");
}

ipcMain.handle("note:get", noteCall(async (p, id) => (await editedNote(id)) || ((await isSample(id)) ? sampleNote() : p.note(id))));
ipcMain.handle("note:saveEdit", async (_e, id, note) => {
  try {
    if (!note || !Array.isArray(note.sections)) throw new Error("고친 노트가 비어 있어요.");
    const f = await editFile(id);
    await fs.mkdir(path.dirname(f), { recursive: true });
    const clean = mapUrls({ summaryMd: String(note.summaryMd || ""), figureMode: note.figureMode, sections: note.sections }, toRel);
    // 쓰다 꺼져도 반쯤 쓴 파일이 남지 않게 옆에 쓰고 바꿔 끼운다
    await fs.writeFile(f + ".tmp", JSON.stringify({ ...clean, editedAt: new Date().toISOString() }), "utf8");
    await fs.rename(f + ".tmp", f);
    return { ok: true };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
// 소제목마다 사용자가 고른 녹음 시각. 노트와 따로 둬서 시각만 고쳐도 '내가 고친 노트'가 되지 않는다
// 모양: { "<섹션 ord>": { "<소제목 글>": 초 } }
const headTimesFile = async (id) => path.join(path.dirname(await editFile(id)), "head-times.json");
ipcMain.handle("note:headTimes", async (_e, id) => {
  try {
    return JSON.parse(await fs.readFile(await headTimesFile(id), "utf8"));
  } catch {
    return {};
  }
});
ipcMain.handle("note:setHeadTimes", async (_e, id, times) => {
  try {
    const clean = {};
    for (const [ord, heads] of Object.entries(times || {}))
      for (const [h, sec] of Object.entries(heads || {}))
        if (Number.isFinite(Number(sec)) && Number(sec) >= 0) (clean[ord] ??= {})[String(h).slice(0, 300)] = Math.round(Number(sec));
    const f = await headTimesFile(id);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f + ".tmp", JSON.stringify(clean), "utf8");
    await fs.rename(f + ".tmp", f);
    return { ok: true };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
// 고치기 화면 오른쪽에 더 올린 PDF (강의자료·필기). 강의 폴더의 extra/ 에 둔다
const extraDir = async (id) => path.join(path.dirname(await editFile(id)), "extra");
const safePdfName = (n) => (path.basename(String(n || "자료.pdf")).replace(/[\\/:*?"<>|]/g, "_").replace(/\.pdf$/i, "") || "자료").slice(0, 80) + ".pdf";
ipcMain.handle("note:extraList", async (_e, id) => {
  try {
    const dir = await extraDir(id);
    const names = (await fs.readdir(dir).catch(() => [])).filter((n) => n.toLowerCase().endsWith(".pdf"));
    const out = [];
    for (const n of names) out.push({ name: n, at: (await fs.stat(path.join(dir, n))).mtimeMs });
    return out.sort((a, b) => a.at - b.at).map((x) => x.name);
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
ipcMain.handle("note:extraAdd", async (_e, id, name, bytes) => {
  try {
    if (!bytes || bytes.byteLength > 200 * 1024 * 1024) throw new Error("200MB보다 큰 PDF는 올릴 수 없어요.");
    const dir = await extraDir(id);
    await fs.mkdir(dir, { recursive: true });
    let n = safePdfName(name);
    for (let i = 2; await fs.stat(path.join(dir, n)).then(() => true, () => false); i++) n = safePdfName(name).replace(/\.pdf$/, ` (${i}).pdf`);
    await fs.writeFile(path.join(dir, n), Buffer.from(bytes));
    return { name: n };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
ipcMain.handle("note:extraRead", async (_e, id, name) => {
  try {
    return new Uint8Array(await fs.readFile(path.join(await extraDir(id), path.basename(String(name)))));
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
ipcMain.handle("note:extraRemove", async (_e, id, name) => {
  try {
    await fs.rm(path.join(await extraDir(id), path.basename(String(name))), { force: true });
    return { ok: true };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
ipcMain.handle("note:resetEdit", async (_e, id) => {
  try {
    await fs.rm(await editFile(id), { force: true });
    return { ok: true };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
ipcMain.handle("note:transcript", noteCall((p, id) => p.transcript(id)));
ipcMain.handle("note:saveMd", async (e, id, name) => {
  try {
    const ed = await editedNote(id);
    const md = ed ? editedMarkdown(ed, String(name || "노트")) : (await isSample(id)) ? await sampleMarkdown() : await getProcessor().markdown(id);
    const win = BrowserWindow.fromWebContents(e.sender);
    const safe = String(name || "노트").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "노트";
    const r = await dialog.showSaveDialog(win, {
      title: "노트를 마크다운으로 저장",
      defaultPath: path.join(app.getPath("documents"), `${safe}.md`),
      filters: [{ name: "Markdown", extensions: ["md"] }],
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    await fs.writeFile(r.filePath, md, "utf8");
    return { path: r.filePath };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
});
// ---------- 노션으로 보내기 ----------
/** 고친 노트 → 노션으로 보낼 글. 그림은 놓은 순서대로 slide:쪽, figure:구간, photo:순번 으로 가리킨다 */
function slideAt(body, startSec, endSec, slideSec) {
  // 소제목 줄 바로 다음(소제목 → 슬라이드 → 내용이 한 묶음으로 보이게)
  const marks = [];
  for (const m of body.matchAll(/^###\s[^\n]*\n?/gm)) marks.push(m.index + m[0].length);
  if (!marks.length || !(endSec > startSec)) return 0;
  if (!/^###\s/.test(body)) marks.unshift(0);
  const len = body.length || 1;
  let best = 0;
  let gap = Infinity;
  for (const at of marks) {
    const d = Math.abs(startSec + (at / len) * (endSec - startSec) - slideSec);
    if (d < gap) [best, gap] = [at, d];
  }
  return best;
}
function editedForNotion(n) {
  const photos = [];
  const body = (md) => String(md || "").replace(/^\s*#{1,3} [^\n]*\n+/, "").trim();
  const alt = (s) => String(s || "").replace(/[[\]\\\n]/g, " ").trim();
  const out = [];
  if (n.summaryMd?.trim()) out.push("## 전체 요약", body(n.summaryMd));
  for (const s of n.sections) {
    out.push(`## [${mmss(s.startSec)} ~ ${mmss(s.endSec)}] ${String(s.title || "").replace(/\n/g, " ")}`);
    // 고친 노트는 그림마다 본문 속 자리(at, 글자 위치)가 있다. 그 자리에서 글을 나눠 그림을 끼운다.
    // 고치지 않은 노트는 화면(noteParts.ts slideAt)과 같이 슬라이드를 시각이 가까운 소제목 앞에 둔다
    const text = String(s.markdown || "").replace(/^\s*(?:#{1,2} [^\n]*|### \[[^\n]*)\n+/, "");
    const media = s.media ?? [
      ...(s.figureUrl ? [{ kind: "figure", url: s.figureUrl, at: 0 }] : []),
      ...(s.slides || []).map((x) => ({ kind: "slide", page: x.page, startSec: x.startSec, at: slideAt(text, s.startSec, s.endSec, x.startSec) })),
    ];
    const img = (m) => {
      const ord = m.kind === "figure" && /\/figures\/(\d+)\.svg/.exec(m.url || "")?.[1];
      if (m.kind === "slide") return `![${m.page}쪽 · ${mmss(m.startSec)}](slide:${m.page})`;
      if (ord) return `![도식](figure:${ord})`;
      if (m.kind === "photo") return `![${alt(m.name)}](photo:${photos.push(String(m.url)) - 1})`;
      return "";
    };
    let pos = 0;
    const sorted = media.map((m, i) => ({ m, i, at: Math.max(0, Math.min(text.length, Math.round(Number(m.at) || 0))) })).sort((x, y) => x.at - y.at || x.i - y.i);
    for (const { m, at } of sorted) {
      if (at > pos) out.push(text.slice(pos, at).trim());
      pos = Math.max(pos, at);
      out.push(img(m));
    }
    out.push(text.slice(pos).trim());
  }
  return { markdown: out.filter(Boolean).join("\n\n"), photos };
}
const toNotionNow = new Set(); // 보내는 중인 강의. 두 번 눌러 같은 페이지가 둘 생기지 않게
ipcMain.handle("note:notion", async (_e, id) => {
  id = String(id);
  if (toNotionNow.has(id)) return { error: "이 노트를 노션으로 보내는 중이에요. 끝나면 링크가 나와요." };
  toNotionNow.add(id);
  try {
    const l = (await readJson("lectures.json", [])).find((x) => x.id === id);
    if (!l || l.sample) return { error: "이 노트는 노션으로 보낼 수 없어요." };
    const conn = (await readJson("setup.json", {})).notion;
    const token = await loadSecret("export.notion").catch(() => "");
    if (!conn?.pageId || !token) return { error: "노션을 먼저 연결해 주세요.", connect: true };
    const course = (await readJson("courses.json", [])).find((c) => c.id === l.courseId);
    // 고치지 않은 노트도 화면과 같은 자리에 슬라이드를 넣어 보낸다
    const ed = (await editedNote(id)) || (await getProcessor().note(id));
    return await getProcessor().toNotion(id, {
      token,
      pageId: conn.pageId,
      title: `${course ? `${course.name} · ` : ""}${l.sessionNo}회차 ${l.title}`,
      edited: ed ? editedForNotion(ed) : undefined,
    });
  } catch (e) {
    console.error("[dasi] notion", e?.status, e?.message);
    return { error: notionError(e) };
  } finally {
    toNotionNow.delete(id);
  }
});
ipcMain.handle("note:reveal", (_e, p) => {
  if (typeof p === "string" && p.endsWith(".md")) shell.showItemInFolder(p);
});

// ---------- 과목 전체에 질문 ----------
// 물은 것과 답은 asks.json 에 과목별로 남긴다. 답을 기다리는 동안 다른 화면에 다녀와도 이어서 보이게 여기서 들고 있는다.
const ASK_KEEP = 50;
const asking = new Map(); // courseId → { id, q, at }
const askFailed = new Map(); // courseId → { id, q, at, error } 마지막에 실패한 질문. 다음 질문을 하면 지운다
let askLock = Promise.resolve();
function editAsks(fn) {
  const run = askLock.then(async () => {
    const all = await readJson("asks.json", {});
    await fn(all);
    await writeJson("asks.json", all);
  });
  askLock = run.catch(() => {});
  return run;
}
const asksOf = async (courseId) => ({
  courseId,
  list: (await readJson("asks.json", {}))[courseId] || [],
  pending: asking.get(courseId) || null,
  failed: askFailed.get(courseId) || null,
});
ipcMain.handle("asks:get", (_e, courseId) => asksOf(String(courseId)));
ipcMain.handle("asks:clear", async (_e, courseId) => {
  await editAsks((all) => void delete all[String(courseId)]);
  askFailed.delete(String(courseId));
  broadcast("asks:changed", await asksOf(String(courseId)));
});
// 노트 하나에만 묻기: 대화는 asks.json 의 "lecture:<id>" 칸에 둔다
ipcMain.handle("note:ask", async (_e, lectureId, question) => {
  const l = (await readJson("lectures.json", [])).find((x) => x.id === lectureId);
  if (!l) return { error: "이 강의를 찾지 못했어요." };
  return askInto(
    `lecture:${lectureId}`,
    question,
    async (q) => {
      // 지금 보이는 노트(고친 글·고른 소제목 시각 포함)를 소제목 조각으로 잘라 보낸다. 슬라이드 글은 넣지 않는다
      const p = getProcessor();
      const note = (await editedNote(lectureId)) || (await p.note(lectureId));
      let heads = {};
      try {
        heads = JSON.parse(await fs.readFile(await headTimesFile(lectureId), "utf8"));
      } catch {}
      const lines = await p.transcript(lectureId).catch(() => []);
      return p.askNote(l, q, noteChunks(note, heads), Array.isArray(lines) ? lines.map((x) => ({ startSec: x.startSec, endSec: x.endSec, text: x.text })) : []);
    },
    () => true,
  );
});
ipcMain.handle("course:ask", async (_e, courseId, question) =>
  askInto(String(courseId), question, (q) => getProcessor().ask(String(courseId), q), async () =>
    (await readJson("courses.json", [])).some((c) => c.id === String(courseId)),
  ),
);
/** 노트 → 챗봇이 찾을 조각. 소제목(###)마다 하나, 시각은 고른 소제목 시각 또는 글 위치로 짐작한 시각 */
const plainMd = (t) =>
  String(t || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const headText = (t) => t.replace(/\*\*|__|[*_`$]/g, "").replace(/\[(.*?)\]\([^)]*\)/g, "$1").trim();
function noteChunks(note, heads) {
  const out = [];
  if (note?.summaryMd?.trim()) out.push({ id: "sum", section: "요약", head: "", startSec: null, endSec: null, text: plainMd(note.summaryMd).slice(0, 6000) });
  for (const s of note?.sections || []) {
    const md = String(s.markdown || "").replace(/^\s*(?:#{1,2} [^\n]*|### \[[^\n]*)\n+/, "");
    const total = Math.max(1, md.length);
    const span = Math.max(0, s.endSec - s.startSec);
    const blocks = [];
    const re = /^###\s+(.+)$/gm;
    let last = 0;
    let head = "";
    for (let m; (m = re.exec(md)); ) {
      blocks.push({ head, from: last, to: m.index });
      head = headText(m[1]);
      last = m.index;
    }
    blocks.push({ head, from: last, to: md.length });
    const mine = heads?.[String(s.ord)] || {};
    const timed = blocks
      .filter((b) => b.head || plainMd(md.slice(b.from, b.to)).replace(/^###.*$/m, "").trim())
      .map((b) => ({ ...b, t: b.head && mine[b.head] != null ? Number(mine[b.head]) : b.head ? Math.round(s.startSec + (b.from / total) * span) : s.startSec }));
    timed.forEach((b, i) => {
      const body = plainMd(md.slice(b.from, b.to).replace(/^###\s+.+$/m, ""));
      if (!body) return;
      const end = Math.max(b.t, Math.min(timed[i + 1]?.t ?? s.endSec, s.endSec));
      // 너무 긴 소제목은 문단으로 나눈다(시각은 같게)
      const parts = [];
      let cur = "";
      for (const para of body.split(/\n\s*\n/)) {
        if (cur && cur.length + para.length > 1400) (parts.push(cur), (cur = ""));
        cur = cur ? `${cur}\n\n${para}` : para;
      }
      if (cur) parts.push(cur);
      parts.forEach((text, k) => out.push({ id: `${s.ord}:${i}:${k}`, section: s.title, head: b.head || s.title, startSec: b.t, endSec: end, text: text.slice(0, 6000) }));
    });
  }
  return out.slice(0, 600);
}

async function askInto(cid, question, run, keep) {
  const q = String(question || "").trim().slice(0, 2000);
  if (!q) return { error: "질문을 적어 주세요." };
  if (asking.has(cid)) return { error: "앞 질문의 답을 찾는 중이에요." };
  const item = { id: crypto.randomUUID(), q, at: new Date().toISOString() };
  asking.set(cid, item);
  askFailed.delete(cid);
  try {
    broadcast("asks:changed", await asksOf(cid));
    const r = await run(q);
    // 답을 기다리는 사이 과목을 지웠으면 남기지 않는다
    if (await keep())
      await editAsks((all) => void (all[cid] = [...(all[cid] || []), { ...item, ...r }].slice(-ASK_KEEP)));
    return { ok: true };
  } catch (e) {
    console.error("[dasi] ask", e);
    askFailed.set(cid, { ...item, error: friendly(e) });
    return { ok: true }; // 실패도 asks:changed 로 알린다
  } finally {
    asking.delete(cid);
    broadcast("asks:changed", await asksOf(cid));
  }
}

/** 무료 AI 한도 요약. 라우터가 아직 안 켜졌으면 null */
ipcMain.handle("ai:quota", async () => {
  const info = services?.llmInfo;
  if (!info?.base) return null;
  try {
    return await fetchQuota(info.base, info.key || "");
  } catch (e) {
    return { error: String(e?.message || e) };
  }
});

// 두 번 켜면 같은 DB 를 두 앱이 잡으므로, 이미 켜져 있으면 그 창을 앞으로 가져온다
const first = app.requestSingleInstanceLock();
if (!first) app.quit();
app.on("second-instance", () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (!w) return;
  if (w.isMinimized()) w.restore();
  w.focus();
});

async function audioFile(id) {
  const l = (await readJson("lectures.json", [])).find((x) => x.id === id);
  const sid = l?.server?.lectureId;
  if (!sid || !services) return null;
  const dir = path.join(services.o.dataDir, "storage", "lectures", String(Math.trunc(Number(sid))));
  const name = (await fs.readdir(dir).catch(() => [])).find((f) => /^audio\.[a-z0-9]+$/i.test(f));
  return name ? path.join(dir, name) : null;
}
async function serveAudio(req) {
  const id = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ""));
  const file = await audioFile(id);
  if (!file) return new Response("녹음을 찾지 못했어요.", { status: 404 });
  const size = (await fs.stat(file)).size;
  const type = AUDIO_TYPE[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream";
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
  if (!m) {
    return new Response(Readable.toWeb(createReadStream(file)), {
      headers: { "Content-Type": type, "Content-Length": String(size), "Accept-Ranges": "bytes" },
    });
  }
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })), {
    status: 206,
    headers: { "Content-Type": type, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" },
  });
}

app.whenReady().then(async () => {
  if (!first) return;
  protocol.handle("dasi-audio", (req) => serveAudio(req).catch((e) => new Response(String(e?.message || e), { status: 500 })));
  createWindow();
  startUpdater();
  if ((await readJson("setup.json", {})).finished) getServices().start();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
// ---------- 자동 업데이트 ----------
// 설치본만: 켜자마자, 그 뒤로는 3시간마다 GitHub Releases(FreakRYU/dasi)를 확인해 새 버전이 있으면 뒤에서 받아 두고(NSIS 차등 업데이트),
// 사용자가 "다시 시작해서 업데이트"를 누르거나 다음에 앱을 끌 때 조용히 설치한다.
let updater = null;
let updateState = { state: "idle" };
const setUpdate = (s) => {
  updateState = s;
  broadcast("update:changed", { ...updateState, current: app.getVersion() });
};
function startUpdater() {
  if (!app.isPackaged || updater) return;
  try {
    // 설치본은 node_modules 를 싣지 않으므로 빌드 때 한 파일로 묶어 둔다 (scripts/vendor-updater.mjs)
    updater = require("./vendor/electron-updater.cjs").autoUpdater;
  } catch (e) {
    console.error("[dasi] updater", e);
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = { info() {}, warn: (m) => console.warn("[dasi] update", m), error: (m) => console.error("[dasi] update", m), debug() {} };
  updater.on("checking-for-update", () => updateState.state !== "ready" && setUpdate({ ...updateState, state: "checking" }));
  updater.on("update-not-available", () => setUpdate({ state: "latest" }));
  updater.on("update-available", (i) => setUpdate({ state: "downloading", version: i.version, percent: 0 }));
  updater.on("download-progress", (p) => setUpdate({ state: "downloading", version: updateState.version, percent: Math.floor(p.percent || 0) }));
  updater.on("update-downloaded", (i) => setUpdate({ state: "ready", version: i.version }));
  updater.on("error", (e) => {
    // 받아 둔 게 있으면 그대로 두고, 아니면 조용히 다음 확인을 기다린다
    if (updateState.state !== "ready") setUpdate({ state: "error", version: updateState.version, error: String(e?.message || e).slice(0, 200) });
  });
  const check = () => updater.checkForUpdates().catch(() => {});
  check(); // 켜자마자 새 버전이 있는지 본다
  setInterval(check, 3 * 3600_000);
}
// 업데이트하고 처음 켰는지: 지난번에 켰던 버전을 적어 두고 비교한다
let updatedFrom = null;
const versionSeen = (async () => {
  if (!app.isPackaged) return;
  const last = (await readJson("app-version.json", {})).version;
  if (last && last !== app.getVersion()) updatedFrom = last;
  if (last !== app.getVersion()) await writeJson("app-version.json", { version: app.getVersion() }).catch(() => {});
})().catch(() => {});
ipcMain.handle("update:get", async () => {
  await versionSeen;
  return { ...updateState, current: app.getVersion(), packaged: app.isPackaged, ...(updatedFrom ? { updatedFrom } : {}) };
});
ipcMain.handle("update:check", async () => {
  if (!updater) return { error: app.isPackaged ? "업데이트를 확인하지 못했어요." : "설치본에서만 업데이트를 확인해요." };
  await updater.checkForUpdates().catch(() => {});
  return { ok: true };
});
ipcMain.handle("update:install", async () => {
  if (!updater || updateState.state !== "ready") return { error: "받아 둔 새 버전이 없어요." };
  // quitAndInstall 은 설치 파일부터 띄우고 앱을 끈다. 그때 엔진(파이썬·자바·Postgres)이 아직 돌면
  // 설치 폴더의 파일을 잡고 있어 워커를 새로 풀어 넣지 못한다(→ "AI 워커를 찾지 못했어요"). 그래서 엔진을 먼저 끈다.
  quitting = true;
  await services?.stop().catch(() => {});
  setImmediate(() => updater.quitAndInstall(true, true)); // 조용히 설치하고 다시 켠다
  return { ok: true };
});

let quitting = false;
app.on("before-quit", (e) => {
  if (quitting) return;
  // 받아 둔 새 버전이 있으면 끌 때 설치하고 다시 켠다
  const upd = !!updater && updateState.state === "ready";
  if (!services && !upd) return;
  // Postgres 를 깔끔하게 멈춘 뒤에 끈다 (설치는 엔진이 다 꺼진 다음에)
  e.preventDefault();
  quitting = true;
  (services ? services.stop() : Promise.resolve())
    .catch(() => {})
    .finally(() => (upd ? updater.quitAndInstall(true, true) : app.quit()));
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
