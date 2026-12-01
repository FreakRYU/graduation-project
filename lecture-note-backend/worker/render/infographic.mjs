// AntV Infographic 문법(stdin, JSON {"source"})을 SVG 로 그린다. 출력: JSON {"svg"} 또는 {"error"}
// 글자 폭은 실제로 그림에 넣는 Pretendard 의 폭 표(fonts/, make_font_metrics.py)로 계산한다. 표시 글꼴과 측정 글꼴이
// 다르면 상자가 좁게 잡혀 쓸데없는 줄바꿈이 생긴다. 글꼴 파일은 파이썬 쪽(app/figures/fonts.py)이 SVG 에 넣는다
import { registerFont } from 'measury';
import { getTemplates, setFontExtendFactor } from '@antv/infographic';
import { renderToString } from '@antv/infographic/ssr';
import P400 from './fonts/pretendard-400.mjs';
import P600 from './fonts/pretendard-600.mjs';
import P700 from './fonts/pretendard-700.mjs';

[P400, P600, P700].forEach((f) => registerFont(f));
const MEASURE_FONT = 'Pretendard';
const DISPLAY_FONT = "Pretendard, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
setFontExtendFactor(1.04);   // 반올림·굵은 글씨 여유
const PALETTE = '#2563eb #0ea5e9 #10b981 #f59e0b #8b5cf6 #ef4444';

const read = async () => { let s = ''; for await (const c of process.stdin) s += c; return s; };
// 다 쓰고 바로 끝낸다 (남은 타이머·소켓 때문에 몇 초씩 더 붙어 있는다)
const out = (o) => process.stdout.write(JSON.stringify(o), () => process.exit(0));

function normalize(src) {
  const lines = src.replace(/\r/g, '').replace(/^```\w*\n?|```\s*$/gm, '').trim().split('\n');
  // LLM 이 쓴 theme 블록은 버리고 노트 전체에 같은 색·글꼴을 쓴다
  const i = lines.findIndex((l) => /^theme\b/.test(l));
  const body = (i >= 0 ? lines.slice(0, i) : lines).join('\n').trimEnd();
  return `${body}\ntheme\n  palette ${PALETTE}\n  base\n    text\n      font-family ${MEASURE_FONT}\n`;
}

// data 아래 필드 이름이 틀리면 AntV 는 아무것도 그리지 않고 10초 제한까지 기다린다. 미리 막고 이유를 돌려준다
const WRAP = 'sequence-snake-steps-compact-card, list-grid-compact-card, list-grid-badge-card';
const TALL = /-tb-|vertical|^list-column|^sequence-timeline|^sequence-roadmap|^hierarchy-tree-lr|^sequence-funnel|^sequence-pyramid/;
const DATA_KEYS = new Set(['title', 'desc', 'items', 'lists', 'sequences', 'order', 'root', 'compares',
  'nodes', 'relations', 'values', 'illus', 'attributes']);
const ITEM_KEY = { list: 'lists', sequence: 'sequences', hierarchy: 'root', compare: 'compares',
  relation: 'nodes (+ relations)', chart: 'values' };
function checkDataKeys(src, template) {
  const lines = src.split('\n');
  const start = lines.findIndex((l) => /^data\s*$/.test(l));
  if (start < 0) throw new Error('data 블록이 없음');
  const keys = [];
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l)) break;                    // 다음 최상위 블록(theme)
    const k = l.match(/^ {2}([A-Za-z][\w-]*)/);
    if (k) keys.push(k[1]);
  }
  const want = ITEM_KEY[template.split('-')[0]] || 'items';
  const bad = keys.filter((k) => !DATA_KEYS.has(k));
  if (bad.length) throw new Error(`data 아래 알 수 없는 필드: ${bad.join(', ')}. ${template} 의 항목은 ${want} 아래에 둔다`);
  if (!keys.some((k) => !['title', 'desc', 'illus', 'attributes', 'order'].includes(k)))
    throw new Error(`data 에 항목이 없음. ${template} 의 항목은 ${want} 아래에 둔다`);
  // 항목이 많으면 그림이 길쭉해지거나(세로) 글자가 깨알만 해진다(가로). 노트 폭 720px 기준
  // relations(연결선) 줄은 항목이 아니다
  let key = '', top = 0;
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l)) break;
    const k = l.match(/^ {2}([A-Za-z][\w-]*)/);
    if (k) key = k[1];
    else if (/^ {4}- /.test(l) && key !== 'relations') top++;
  }
  if (template.startsWith('hierarchy') || template.startsWith('relation-network')) return top;
  if (top > 6) throw new Error(`항목이 ${top}개라 너무 많음. 6개 이하로 묶거나 줄인다`);
  const wide = /-lr-|row-horizontal|horizontal-arrow|sequence-steps-simple|sequence-timeline-simple/.test(template);
  if (wide && top > 5) throw new Error(`${template} 은 가로로 늘어놓는 템플릿이라 항목 ${top}개는 너무 넓다. 5개 이하로 줄이거나 두 줄로 나누는 템플릿(${WRAP})을 쓴다`);
  return top;
}

try {
  const { source } = JSON.parse(await read());
  const src = normalize(source || '');
  const m = src.match(/^infographic\s+(\S+)/);
  const templates = getTemplates();
  if (!m) throw new Error('첫 줄은 "infographic <템플릿 이름>" 이어야 함');
  if (!templates.includes(m[1])) {
    const family = m[1].split('-')[0];
    const near = templates.filter((t) => t.startsWith(family)).slice(0, 12);
    throw new Error(`없는 템플릿: ${m[1]}. 같은 계열 예: ${near.join(', ')}`);
  }
  // 서버 렌더에서 레인·글자 배치가 깨지는 템플릿
  if (/^sequence-interaction|simple-circle-node$/.test(m[1]))
    throw new Error(`${m[1]} 은 쓰지 않는다(글자가 깨지거나 라벨이 안 나온다). 관계·흐름은 relation-dagre-flow-lr-badge-card 로 그린다`);
  // 세로로 쌓이는 템플릿. 노트 그림은 가로로 뻗게 한다
  if (TALL.test(m[1]))
    throw new Error(`${m[1]} 은 세로로 쌓이는 템플릿이라 쓰지 않는다. 가로형을 쓴다: ${WRAP}, relation-dagre-flow-lr-badge-card, hierarchy-tree-curved-line-rounded-rect-node`);
  const items = checkDataKeys(src, m[1]);
  const origWarn = console.warn; console.warn = () => {};
  let svg;
  try {
    svg = await renderToString(src);
  } catch (e) {
    // 아이콘 검색 서비스가 느리면 10초 제한에 걸린다. 아이콘을 빼고 한 번 더 그린다
    if (!/timeout/i.test(String(e && e.message))) throw e;
    svg = await renderToString(src.replace(/^\s*icon\s.*\n?/gm, ''));
  }
  console.warn = origWarn;
  // 한국어는 어절 단위로만 줄바꿈 (AntV 기본 break-word 는 '복원' 을 '복/원' 으로 자른다)
  svg = svg.replace(/<\?xml[^>]*\?>\s*/g, '')
    .replace(/word-break:\s*break-word/g, 'word-break:keep-all;overflow-wrap:break-word')
    .replace(/font-family="[^"]*"/g, `font-family="${DISPLAY_FONT.replace(/'/g, '&apos;')}"`)
    .replace(/font-family:\s*(&quot;[^;"]*?&quot;|[^;"]+)(,[^;"]*)?/g, `font-family: ${DISPLAY_FONT.replace(/'/g, '&apos;')}`);
  // 노트 폭(720px)에 맞춰 줄여 보여 준다. 너무 넓으면 글자가 10px 아래로 작아지고, 너무 길면 한 화면을 넘는다
  const w = Number((svg.match(/<svg[^>]*\swidth="([\d.]+)"/) || [])[1]);
  const h = Number((svg.match(/<svg[^>]*\sheight="([\d.]+)"/) || [])[1]);
  const shown = h * Math.min(1, 720 / w);
  if (w > 880)
    throw new Error(`그림 폭이 ${Math.round(w)}px 라 노트 폭(720px)으로 줄이면 글자가 너무 작다. 한 줄에 놓이는 항목을 4개 이하로 줄이거나 두 줄로 나누는 템플릿(${WRAP})을 쓴다`);
  // 가로로 뻗는 그림만 받는다: 높이가 폭보다 크면(조금 여유) 돌려보낸다
  if (shown > 560 && h > w * 0.95)
    throw new Error(`그림이 ${Math.round(w)}x${Math.round(h)} 으로 세로로 길다. 노트 그림은 가로로 뻗어야 한다. 항목을 줄이거나 가로형 템플릿(relation-dagre-flow-lr-badge-card, ${WRAP})을 쓴다`);
  const texts = (svg.match(/<span[^>]*>[^<]+<\/span>|<text[^>]*>[^<]+<\/text>/g) || []).length;
  if (texts < 2) throw new Error('그려진 글자가 거의 없음: data 블록의 필드 이름(lists/sequences/compares/root/nodes/values)이 템플릿과 맞는지 확인');
  // 템플릿에 따라 항목마다 label 이 있어야 글자가 나온다. 제목만 그려지고 항목은 점만 남는 경우를 막는다
  const titled = /^ {2}(title|desc)\s/m.test(src) ? (src.match(/^ {2}(title|desc)\s/gm) || []).length : 0;
  if (items && texts - titled < items)
    throw new Error(`항목 ${items}개 중 글자가 그려진 것은 ${Math.max(0, texts - titled)}개뿐: 항목마다 label 을 쓰고, 이 템플릿이 label 을 보여 주는지 확인한다(안 보이면 다른 템플릿)`);
  out({ svg });
} catch (e) {
  out({ error: String(e && e.message || e) });
}
