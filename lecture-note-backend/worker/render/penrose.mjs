// Penrose 로 집합(오일러 다이어그램)을 그린다. 입력 JSON {"substance"}, 출력 JSON {"svg"} 또는 {"error"}
// 도메인·스타일은 Penrose 예제(set-theory-domain/euler.style)를 바탕으로 고정하고, LLM 은 Substance 만 쓴다.
// 최적화가 국소 최솟값에 빠지면 관계가 틀린 그림이 나오므로 여러 시드로 돌려 관계를 기하로 확인한 것만 쓴다
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window; globalThis.document = dom.window.document;
const { compile, optimize, toSVG, showError } = await import('@penrose/core');

const DOMAIN = `type Set
predicate Disjoint(Set s1, Set s2)
predicate Intersecting(Set s1, Set s2)
predicate Subset(Set s1, Set s2)`;

const STYLE = `canvas {
  width = 600
  height = 400
}
forall Set x {
  shape x.icon = Circle {
    fillColor : #2563eb1f
    strokeColor : #2563eb
    strokeWidth : 2
  }
  shape x.text = Equation {
    string : x.label
    fontSize : "24px"
  }
  ensure contains(x.icon, x.text)
  ensure x.icon.r > 40
  ensure x.icon.r < 170
  encourage norm(x.text.center - x.icon.center) == 0
  layer x.text above x.icon
}
forall Set x; Set y where Subset(x, y) {
  ensure disjoint(y.text, x.icon, 10)
  ensure contains(y.icon, x.icon, 5)
  layer x.icon above y.icon
}
forall Set x; Set y where Disjoint(x, y) {
  ensure disjoint(x.icon, y.icon)
}
forall Set x; Set y where Intersecting(x, y) {
  ensure overlapping(x.icon, y.icon)
  ensure disjoint(y.text, x.icon)
  ensure disjoint(x.text, y.icon)
}`;

const read = async () => { let s = ''; for await (const c of process.stdin) s += c; return s; };
const out = (o) => process.stdout.write(JSON.stringify(o));
const num = (v) => (typeof v === 'number' ? v : v && typeof v.val === 'number' ? v.val : NaN);

function circles(state) {
  const c = {};
  const shapes = state.computeShapes ? state.computeShapes(state.varyingValues) : state.shapes;
  for (const s of shapes) {
    const m = /^`(.+)`\.icon$/.exec(s.name?.contents || '');
    if (m && s.center && s.r) {
      c[m[1]] = { x: num(s.center.contents[0]), y: num(s.center.contents[1]), r: num(s.r.contents) };
    }
  }
  return c;
}

function relationsHold(sub, c) {
  const rels = [...sub.matchAll(/^\s*(Subset|Disjoint|Intersecting)\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)/gm)];
  for (const [, p, a, b] of rels) {
    const A = c[a], B = c[b];
    if (!A || !B) continue;
    const d = Math.hypot(A.x - B.x, A.y - B.y);
    if (p === 'Subset' && !(d + A.r <= B.r + 1)) return false;
    if (p === 'Disjoint' && !(d >= A.r + B.r - 1)) return false;
    if (p === 'Intersecting' && !(d < A.r + B.r - 5 && d > Math.abs(A.r - B.r) + 5)) return false;
  }
  return true;
}

try {
  const { substance } = JSON.parse(await read());
  const sub = (substance || '').replace(/^```\w*\n?|```\s*$/gm, '').trim();
  let last = null;
  for (let seed = 0; seed < 8; seed++) {
    const r = await compile({ domain: DOMAIN, style: STYLE, substance: sub, variation: `note-${seed}` });
    if (r.isErr()) throw new Error(showError(r.error));
    const o = optimize(r.value);
    if (o.isErr()) { last = showError(o.error); continue; }
    if (!relationsHold(sub, circles(o.value))) { last = '관계를 만족하는 배치를 찾지 못함'; continue; }
    const svg = await toSVG(o.value, async () => undefined, 'penrose');
    out({ svg: svg.outerHTML, seed });
    process.exit(0);
  }
  throw new Error(last || 'Penrose 최적화 실패');
} catch (e) {
  out({ error: String(e && e.message || e) });
}
