export type Semester = `${number}-${1 | 2}`;

export type Course = {
  id: string;
  name: string;
  subject: string;
  color: string;
  semester: Semester;
  source: "lms" | "manual";
  lmsId?: string;
  createdAt: string;
};

// 과목 색. 소개 페이지의 구간 색 묶음과 같다
export const courseColors = [
  { id: "violet", c: "#7c3aed", c2: "#a78bfa", name: "보라" },
  { id: "rasp", c: "#e5195e", c2: "#ff4f3a", name: "분홍" },
  { id: "tang", c: "#f7931e", c2: "#ffc20e", name: "귤" },
  { id: "lime", c: "#2fa66b", c2: "#8cc63f", name: "초록" },
  { id: "cobalt", c: "#1f5bd8", c2: "#19b8c4", name: "파랑" },
  { id: "navy", c: "#16306b", c2: "#1f5bd8", name: "남색" },
];

export function colorOf(id: string) {
  return courseColors.find((x) => x.id === id) ?? courseColors[0];
}

/** 3~8월은 1학기, 9~2월은 2학기(1·2월은 전년도 2학기) */
export function currentSemester(date = new Date()): Semester {
  const month = date.getMonth() + 1;
  const year = date.getFullYear() - (month < 3 ? 1 : 0);
  return `${year}-${month >= 3 && month < 9 ? 1 : 2}`;
}

export function semesters(list: Course[], date = new Date()): Semester[] {
  const now = currentSemester(date);
  const year = Number(now.split("-")[0]);
  const base: Semester[] = [`${year}-2`, `${year}-1`, `${year - 1}-2`, `${year - 1}-1`];
  const all = new Set<Semester>([...base, ...list.map((c) => c.semester)]);
  return [...all].sort((a, b) => (a < b ? 1 : -1));
}

export function semesterLabel(s: Semester) {
  const [y, t] = s.split("-");
  return `${y}년 ${t}학기`;
}

export function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now() + Math.random());
}

/** 다음에 쓸 색: 이 학기에 덜 쓴 색부터 */
export function nextColor(list: Course[]) {
  const used = courseColors.map((x) => ({ id: x.id, n: list.filter((c) => c.color === x.id).length }));
  return used.sort((a, b) => a.n - b.n)[0].id;
}
