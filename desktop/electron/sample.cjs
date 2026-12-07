// 앱에 들어 있는 샘플 노트. 처음 켤 때 "샘플" 과목을 한 번만 만들고, 사용자가 지우면 다시 만들지 않는다.
// 노트 내용은 sample-note.json 에서 바로 읽으므로 노트 엔진이나 모델이 없어도 열린다.
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const TITLE = "I/O 시스템";

/** src/courses.ts 의 currentSemester 와 같은 규칙 */
function semester(d) {
  const month = d.getMonth() + 1;
  return `${d.getFullYear() - (month < 3 ? 1 : 0)}-${month >= 3 && month < 9 ? 1 : 2}`;
}

const sampleNote = async () => JSON.parse(await fs.readFile(path.join(__dirname, "sample-note.json"), "utf8"));

/** 저장용 마크다운 (그림 제외) */
async function sampleMarkdown() {
  const n = await sampleNote();
  return [`# ${TITLE}`, n.summaryMd, ...n.sections.map((s) => s.markdown)].join("\n\n") + "\n";
}

async function addSample({ readJson, writeJson, editLectures }) {
  if ((await readJson("sample.json", {})).added) return;
  const now = new Date();
  const note = await sampleNote();
  const courseId = crypto.randomUUID();
  const pad = (v) => String(v).padStart(2, "0");
  await editLectures((all) => {
    all.push({
      id: crypto.randomUUID(),
      courseId,
      sessionNo: 1,
      title: TITLE,
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      audio: { name: "", size: 0, path: "", seconds: note.sections.at(-1).endSec },
      options: { figureMode: "generated", allowExternalLlm: true, noteMode: "pipeline" },
      status: "done",
      sample: true,
      createdAt: now.toISOString(),
    });
  });
  await writeJson("courses.json", [
    ...(await readJson("courses.json", [])),
    { id: courseId, name: "운영체제", subject: "샘플 노트", color: "violet", semester: semester(now), source: "manual", createdAt: now.toISOString() },
  ]);
  await writeJson("sample.json", { added: now.toISOString() });
}

module.exports = { addSample, sampleNote, sampleMarkdown };
