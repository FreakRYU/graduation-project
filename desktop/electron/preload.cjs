// 화면에 열어 주는 기능은 이것뿐이다. 키 원문은 화면으로 돌아가지 않는다(끝 4자리만)
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  getSetup: () => ipcRenderer.invoke("setup:get"),
  setTheme: (theme) => ipcRenderer.invoke("theme:set", theme),
  saveSetup: (patch) => ipcRenderer.invoke("setup:save", patch),
  getCourses: () => ipcRenderer.invoke("courses:get"),
  saveCourses: (list) => ipcRenderer.invoke("courses:save", list),
  detectHardware: () => ipcRenderer.invoke("hw:detect"),
  verifyAi: (provider, key) => ipcRenderer.invoke("ai:verify", provider, key),
  verifyFreellm: (url, key) => ipcRenderer.invoke("ai:freellm", url, key),
  verifyCanvas: (base, token) => ipcRenderer.invoke("lms:canvas", base, token),
  verifyNotion: (token, link) => ipcRenderer.invoke("export:notion", token, link),
  hasSecret: (name) => ipcRenderer.invoke("secret:has", name),
  removeSecret: (name) => ipcRenderer.invoke("secret:remove", name),
  openUrl: (url) => ipcRenderer.invoke("open:url", url),
  dlStatus: () => ipcRenderer.invoke("dl:status"),
  dlStart: () => ipcRenderer.invoke("dl:start"),
  dlPause: () => ipcRenderer.invoke("dl:pause"),
  dlOption: (patch) => ipcRenderer.invoke("dl:option", patch),
  dlPickDir: () => ipcRenderer.invoke("dl:pickDir"),
  // 끌어 놓거나 고른 파일의 디스크 경로. 복사는 main 이 한다
  pathOf: (file) => webUtils.getPathForFile(file),
  getLectures: () => ipcRenderer.invoke("lectures:get"),
  createLecture: (input) => ipcRenderer.invoke("lecture:create", input),
  removeLecture: (id) => ipcRenderer.invoke("lecture:remove", id),
  removeCourseLectures: (courseId) => ipcRenderer.invoke("lectures:removeCourse", courseId),
  retryLecture: (id) => ipcRenderer.invoke("lecture:retry", id),
  onLectures: (cb) => {
    const fn = (_e, l) => cb(l);
    ipcRenderer.on("lectures:changed", fn);
    return () => ipcRenderer.removeListener("lectures:changed", fn);
  },
  workerStatus: () => ipcRenderer.invoke("worker:status"),
  aiQuota: () => ipcRenderer.invoke("ai:quota"),
  getNote: (id) => ipcRenderer.invoke("note:get", id),
  getTranscript: (id) => ipcRenderer.invoke("note:transcript", id),
  saveNoteMd: (id, name) => ipcRenderer.invoke("note:saveMd", id, name),
  sendNotion: (id) => ipcRenderer.invoke("note:notion", id),
  saveNoteEdit: (id, note) => ipcRenderer.invoke("note:saveEdit", id, note),
  getAsks: (courseId) => ipcRenderer.invoke("asks:get", courseId),
  askNote: (lectureId, question) => ipcRenderer.invoke("note:ask", lectureId, question),
  ask: (courseId, question) => ipcRenderer.invoke("course:ask", courseId, question),
  clearAsks: (courseId) => ipcRenderer.invoke("asks:clear", courseId),
  onAsks: (cb) => {
    const fn = (_e, v) => cb(v);
    ipcRenderer.on("asks:changed", fn);
    return () => ipcRenderer.removeListener("asks:changed", fn);
  },
  resetNoteEdit: (id) => ipcRenderer.invoke("note:resetEdit", id),
  getUpdate: () => ipcRenderer.invoke("update:get"),
  checkUpdate: () => ipcRenderer.invoke("update:check"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdate: (cb) => {
    const fn = (_e, v) => cb(v);
    ipcRenderer.on("update:changed", fn);
    return () => ipcRenderer.removeListener("update:changed", fn);
  },
  extraList: (id) => ipcRenderer.invoke("note:extraList", id),
  extraAdd: (id, name, bytes) => ipcRenderer.invoke("note:extraAdd", id, name, bytes),
  extraRead: (id, name) => ipcRenderer.invoke("note:extraRead", id, name),
  extraRemove: (id, name) => ipcRenderer.invoke("note:extraRemove", id, name),
  getHeadTimes: (id) => ipcRenderer.invoke("note:headTimes", id),
  setHeadTimes: (id, times) => ipcRenderer.invoke("note:setHeadTimes", id, times),
  revealFile: (p) => ipcRenderer.invoke("note:reveal", p),
  workerRestart: () => ipcRenderer.invoke("worker:restart"),
  onWorker: (cb) => {
    const fn = (_e, s) => cb(s);
    ipcRenderer.on("worker:state", fn);
    return () => ipcRenderer.removeListener("worker:state", fn);
  },
  onDl: (cb) => {
    const fn = (_e, s) => cb(s);
    ipcRenderer.on("dl:progress", fn);
    return () => ipcRenderer.removeListener("dl:progress", fn);
  },
});
