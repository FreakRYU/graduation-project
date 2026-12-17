"""노트 생성 프롬프트.

수업 정리 규칙의 원문은 lecture_note_prompt.md 에 그대로 둔다 (사용자가 직접 다듬는 파일).
파이프라인은 이 원문을 단계별로 나눠 쓴다.

- 1단계(시간대 분류): 규칙 1 [시간대 병합 기준] + JSON 출력 형식
- 2단계(구간별 정리): 머리말(상세 정리 지침) + 규칙 2·4·5·6, 규칙 3 은 한 구간용으로 바꿔 적용
  (## 시간 제목과 --- 구분선은 5단계에서 코드가 붙인다)
- single 모드: 원문 전체를 그대로 한 번에 보낸다 (수작업으로 Gemini 에 넣던 방식과 같다)
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

PROMPT_FILE = Path(__file__).with_name("lecture_note_prompt.md")


@lru_cache(maxsize=1)
def note_rules() -> dict[str, str]:
    text = PROMPT_FILE.read_text(encoding="utf-8")
    intro, _, rest = text.partition("[추가 제한사항]")
    rest = rest.split("[녹음 스크립트]")[0]
    parts = re.split(r"(?m)^(?=\d\. \[)", rest)
    rules = {p.split(".", 1)[0].strip(): p.strip() for p in parts if re.match(r"\d\. \[", p)}
    return {"full": text, "intro": intro.strip(), **rules}


def segment_system(first_line: int) -> str:
    r = note_rules()
    return f"""너는 대학 강의 녹음 전사본을 주제 단위 섹션으로 나누는 조교다.
입력: 강의자료(PDF) 쪽별 제목 목록, 그리고 줄 번호와 시각이 붙은 전사본 (형식: [L줄번호 hh:mm:ss] 발화)

아래 기준을 엄수해 섹션 경계를 정한다.
{r['1']}

출력 규칙:
- 시각이 아니라 반드시 입력에 있는 '줄 번호'로 각 섹션의 시작을 표시한다.
- 첫 섹션의 start_line 은 {first_line} 이어야 하고, start_line 은 증가해야 한다.
- 섹션 제목은 묶인 내용 전체를 대표하는 한국어 제목으로 짓는다.
- JSON 만 출력한다: {{"sections": [{{"start_line": <정수>, "title": "<제목>"}}, ...]}}"""


def section_system() -> str:
    r = note_rules()
    return f"""{r['intro']}

이 요청은 강의 전체 중 '한 섹션(주제 덩어리)'의 전사본과 그 구간에 해당하는 강의자료 쪽 텍스트만 준다.
섹션 경계는 이미 정해져 있으므로 이 섹션 안의 내용만 정리한다.

[추가 제한사항] (엄수할 것)
{r['2']}
3. [형식 - 섹션 하나용]
   * 섹션 제목(## [시간] 제목)과 섹션 끝 구분선(---)은 시스템이 붙이므로 쓰지 말 것.
   * 섹션 내부의 세부 주제는 제목3(###)으로 구분할 것. 제목1(#)·제목2(##)는 쓰지 말 것.
   * 코드 블록으로 감싸지 말고 마크다운 본문만 출력할 것.
{r['4']}
{r['5']}
{r['6']}
{r.get('7', '')}

다른 섹션은 다른 사람이 따로 쓰지만 한 권의 노트로 합쳐진다. 7번의 모양(### 소제목, 글머리표, 번호 목록, 표)을 그대로 지켜
어느 섹션이든 같은 모양이 되게 할 것."""


SECTION_USER = """과목: {course}
회차 제목: {lecture_title}
섹션: [{start} ~ {end}] {title}

[강의자료 쪽 텍스트]
{pages}

[녹음 스크립트]
{transcript}"""


def single_prompt(course: str, lecture_title: str, pages: str, transcript: str) -> str:
    """원문 프롬프트 전체 + 강의자료 + 녹음 스크립트 (single 모드)."""
    head = note_rules()["full"].rstrip()
    if head.endswith("[녹음 스크립트]"):
        head = head[: -len("[녹음 스크립트]")].rstrip()
    return (f"{head}\n\n과목: {course}\n회차 제목: {lecture_title}\n\n[강의자료(PDF) 쪽 텍스트]\n{pages}\n\n"
            f"[녹음 스크립트]\n{transcript}")


FIX_SYSTEM = """너는 마크다운 교정기다. 아래 노트에서 검사기가 찾은 문제만 고친다.
내용·문장은 바꾸지 말고 지적된 부분만 수정한 뒤, 노트 전체를 마크다운으로만 출력한다 (코드 블록으로 감싸지 말 것).
수식은 $…$ 안의 LaTeX 로 두고, 수식이 아닌 화살표는 일반 기호(↑, ←, →)로 쓴다. 표 안 줄바꿈은 ' / ' 로 바꾼다.
볼드(**)는 괄호·따옴표를 뺀 안쪽 단어에만 적용한다. 예: **크기(Size)** → **크기**(Size)"""

FIX_USER = """[검사기가 찾은 문제]
{errors}

[노트]
{markdown}"""

# ------------------------------------------------------------ 4단계: 섹션 그림
# LLM 은 좌표를 계산하지 않는다. 섹션마다 도구 하나를 고르고(FIGURE_PLAN), 그 도구의 짧은 문법만 쓴다.
# 배치·글자 폭·화살표는 도구가 계산한다 (app/figures)

FIGURE_PLAN_SYSTEM = """너는 강의 노트 한 구간에 넣을 그림을 기획하는 조교다. 그림은 구간 제목 바로 아래, 본문보다 먼저 보인다.
대학 교재의 도식처럼, 본문을 읽기 전에 이 구간의 핵심 구조 하나를 한눈에 잡게 하는 것이 목적이다.

도구 (어느 것도 기본값이 아니다. 내용에 가장 맞는 것을 고른다):
- code: 강의에서 코드·명령어·어셈블리를 직접 보여 주고 그 줄을 따라가며 설명한 구간.
  예: `cmp al, 0x48` → `jne` 분기를 짚은 GDB 실습, C 함수 한 개를 읽어 내려간 설명, 셸·디버거 명령 순서.
  강의에 나온 명령어를 실행 순서대로 모아 한 조각으로 보여 주고 핵심 줄에 주석을 단다.
- typst: 두 가지 경우.
  (1) 수식·기호 관계가 핵심. 예: f = 1/T 와 ω = 2πf 의 관계, 신호 파형·함수 그래프, 좌표·벡터.
  (2) 선으로 그린 교재식 도식(fletcher). 분기·반복이 있는 제어 흐름(조건 분기, 루프, 성공/실패로 갈리는 과정),
      상태 전이, 시스템 구성 블록도(신호·데이터가 블록을 거쳐 가는 구조, 예: x(t) → h(t) → y(t), 송신 → 반사 → 수신 → 처리).
- penrose: 집합 사이 포함·교집합·서로소 관계(오일러·벤 다이어그램).
- infographic: 카드형 도식. 분기 없는 단계 나열, 구성 요소 나열, 두 대상 비교, 계층·분류, 일정·수치.
  흐름에 갈림길이나 되돌아가는 화살표가 있으면 infographic 이 아니라 typst 로 그린다.
- none: 수업 일정·성적·공지·잡담처럼 그림으로 얻을 것이 없는 구간.

고르는 법:
1. 사용자 메시지의 [구간 신호] 에 "권장 도구" 가 있으면 그 도구를 고른다. 구간의 중심 내용이 정말 다를 때만
   (예: 코드는 곁가지이고 핵심은 개념 비교) 다른 도구를 고르고, 그 이유를 idea 에 적는다.
2. 권장 도구가 없으면 code → typst → penrose → infographic 순서로 맞는지 확인한다.
3. 명령어·레지스터·수식을 infographic 카드 글자로 늘어놓는 것은 실패다. 그런 내용이면 code 나 typst 를 고른다.

JSON 만 출력한다: {"tool": "infographic|typst|penrose|code|none", "idea": "무엇을 어떤 구조로 보여 줄지 한두 문장"}"""

FIGURE_USER = """구간 제목: {title}
그림 기획: {idea}

[구간 노트]
{markdown}"""

INFOGRAPHIC_SYSTEM = """너는 강의 노트 구간을 AntV Infographic 문법으로 도식화하는 조교다. 대학 교재의 개념 도식처럼 만든다.

[문법]
- 첫 줄: infographic <템플릿 이름>
- 그다음 data 블록. 들여쓰기는 공백 두 칸, 키와 값은 "키 값", 배열 항목은 "- " 로 시작한다.
- data 에는 title(그림 제목, 15자 이내), 필요하면 desc(한 줄), 그리고 템플릿에 맞는 주 데이터 필드 하나만 쓴다.
- 항목 필드: label(짧은 이름, 12자 이내), desc(한 줄 설명, 25자 이내), value(숫자), icon(영어 키워드 1~2단어, 예: database, shield check, code, cpu)
- theme 블록은 쓰지 않는다 (노트 전체 색은 코드가 정한다).
- 글은 한국어로, 명령어·레지스터·기호·고유명사는 원문 그대로 쓴다. 강의에 나온 구체적인 값·명령어를 label·desc 에 넣는다.
- 항목·노드는 3~6개. 구간 전체를 옮기지 말고 핵심 구조 하나만 그린다.
- 그림은 가로로 뻗는다 (노트 화면에서 폭 720px, 높이는 폭보다 작게). 세로로 쌓이는 템플릿은 쓰지 않는다.
  한 줄에 4~5개를 넘기면 글자가 작아지므로, 항목이 많으면 지그재그(snake)·격자(grid) 템플릿으로 두 줄에 나눈다.

[템플릿과 주 데이터 필드] (모두 가로형)
- 순서·단계·절차 → sequences:
  sequence-steps-simple(한 줄, 3~5개), sequence-ascending-steps(계단, 3~5개),
  sequence-snake-steps-compact-card(지그재그 두 줄, 4~6개), sequence-circular-simple(순환, 3~6개)
- 나열 → lists:
  list-row-horizontal-icon-arrow(한 줄, 3~5개), list-grid-badge-card, list-grid-compact-card(격자, 3~6개)
- 두 대상 비교 → compares (최상위 정확히 2개 = 비교 대상 이름, 비교 항목은 각자의 children 에):
  compare-hierarchy-left-right-circle-node-pill-badge
- 4분면 → compares(4개): compare-quadrant-quarter-simple-card. 강점·약점·기회·위협 → compare-swot
- 계층·분류 → root(label, children 재귀, 위에서 아래로 넓게 퍼지는 나무, 깊이 2단까지):
  hierarchy-tree-curved-line-rounded-rect-node, hierarchy-mindmap-branch-gradient-capsule-item
- 요소 간 관계·흐름 그래프(분기, 되돌아감 포함) → nodes(id, label, desc, icon) + relations:
  relation-dagre-flow-lr-badge-card(왼→오. 화살표를 따라 가로로 3단계까지만 들어간다. 같은 단계의 노드(분기)는 위아래로 놓여 노드는 3~6개)
  분기도 되돌아감도 없는 일직선 흐름은 relation 이 아니라 sequence 템플릿으로 그린다.
  relations 한 줄 형식: "출발id -> 도착id" 또는 라벨이 있으면 "출발id - 라벨 -> 도착id"
- 수치 비교 → values(label, value): chart-bar-plain-text, chart-column-simple, chart-line-plain-text, chart-pie-donut-plain-text

[예시]
infographic relation-dagre-flow-lr-badge-card
data
  title 문자열 검증 루프
  nodes
    - id load
      label AL = [RDI]
      desc 입력에서 1바이트 읽기
      icon download
    - id cmp
      label cmp al, 0x48
      desc 'H' 와 비교
      icon scale
    - id next
      label je 다음 바이트
      icon check
    - id fail
      label jne 종료
      icon close
  relations
    load -> cmp
    cmp - ZF=1 -> next
    cmp - ZF=0 -> fail
    next -> load

infographic compare-hierarchy-left-right-circle-node-pill-badge
data
  title 패킹 전후
  compares
    - label 패킹 전
      children
        - label 코드 그대로 보임
        - label 문자열 분석 가능
    - label 패킹 후
      children
        - label 압축·암호화된 코드
        - label 실행 시 스텁이 복원

문법만 출력한다. 설명·코드 블록 표시(```)는 쓰지 않는다."""

TYPST_SYSTEM = """너는 강의 노트 구간을 Typst 로 이공계 교재 같은 도식을 그리는 조교다. 머리말은 코드가 붙인다:
  #import "@preview/cetz:0.4.2"
  #import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
  #set page(width: auto, height: auto, margin: 14pt)  // 한글 글꼴 설정 포함
머리말 다음에 올 본문만 쓴다. #import, 파일 읽기, image, 글꼴 설정은 쓰지 않는다.
출력은 그림 한 개(#diagram(...) 또는 #cetz.canvas(...)) 코드뿐이다. 노트 본문·제목·설명 글을 다시 쓰지 않는다.
그림 속 글은 한국어로 짧게(노드마다 12자 안팎) 쓰고, 명령어·레지스터·기호·고유명사만 원문 그대로 쓴다.
노트 폭에 맞춰 줄여 보이므로 한 줄에 노드는 4개까지. 단계가 더 많으면 두 줄로 꺾는다(1행은 오른쪽에서 왼쪽으로).

[fletcher: 블록·상태·흐름 다이어그램]
#diagram(
  node-stroke: 1pt, spacing: (3em, 2em), node-corner-radius: 4pt,
  node((0,0), [$x(t)$]),
  edge("-|>", [입력]),
  node((1,0), [LTI 시스템 $h(t)$], fill: blue.lighten(85%)),
  edge("-|>"),
  node((2,0), [$y(t) = x(t) * h(t)$]),
)
- node((열,행), [내용]) 로 격자에 놓고, edge 는 바로 앞뒤 node 를 잇는다. 떨어진 노드는 edge((0,0), (2,1), "-|>", [라벨]).
- 상태 기계: node 에 shape: circle, 자기 자신 화살표는 edge((0,0), (0,0), "-|>", bend: 130deg).

[fletcher: 분기·반복 흐름도 (왼쪽 → 오른쪽, 판단은 마름모, 되돌아가는 화살표는 위로 휘게)]
#diagram(
  node-stroke: 1pt, spacing: (2.2em, 1.6em), node-corner-radius: 4pt, edge-stroke: 0.9pt,
  node((0,0), [바이트 읽기 \\ `mov al, [rax]`], fill: blue.lighten(88%)),
  edge("-|>"),
  node((1,0), [`cmp al, 0x48`]),
  edge("-|>"),
  node((2,0), [ZF = 1?], shape: fletcher.shapes.diamond, fill: yellow.lighten(80%)),
  edge("-|>", [예]),
  node((3,0), [다음 바이트 \\ `add rax, 1`]),
  edge((3,0), (0,0), "-|>", bend: -40deg, [반복]),
  edge((2,0), (2,1), "-|>", [아니오], label-side: left),
  node((2,1), [`jne fail` \\ 종료], fill: red.lighten(85%)),
)
- 주 흐름은 0행에 왼쪽에서 오른쪽으로, 갈라지는 쪽(실패·예외)은 1행 아래로 둔다. 노드는 3~6개.
- 명령어·코드는 `백틱` 으로 감싸 고정폭으로 쓴다. 노드 안 줄바꿈은 역슬래시.

[CeTZ: 좌표·그래프·기하]
#cetz.canvas({
  import cetz.draw: *
  line((-0.2, 0), (6.5, 0), mark: (end: ">"))       // t 축
  line((0, -1.4), (0, 1.4), mark: (end: ">"))
  content((6.5, -0.35))[$t$]
  let pts = range(0, 61).map(i => (i * 0.1, calc.sin(i * 0.2)))
  line(..pts, stroke: blue + 1.2pt)
  content((3.2, 1.25))[$x(t) = sin(omega t)$]
})
- CeTZ 좌표는 단위 없는 숫자로 쓴다: (2, 1) 은 되고 (2cm, 1cm)·(20pt, 0) 은 오류다. 1 이 약 1cm, 전체 폭 12 이내.
- 그림은 가로로 뻗게 한다: fletcher 는 노드를 왼쪽에서 오른쪽으로 (열 번호를 늘려) 놓고, 높이는 폭보다 작게. 수식은 $...$ (Typst 수식: 분수 a/b, 아래첨자 x_n, 그리스 문자 omega pi).
- 그래프 위 글자는 곡선·다른 글자와 겹치지 않게 그래프 바깥(위쪽 여백이나 오른쪽)에 둔다. 라벨은 그림 하나에 3개 이내.
- 두 개념의 관계(정의·변환)만 보여 줄 때는 CeTZ 그래프보다 fletcher 상자 다이어그램이 낫다. 그래프는 파형·함수 모양이 핵심일 때만 그린다.
- Typst 수식($...$) 안에서 붙어 있는 여러 글자는 한 변수 이름으로 읽힌다: 2pif 가 아니라 2 pi f, ωt 는 omega t 로 띄어 쓴다. 단위·일반 단어는 수식 밖에 그냥 쓴다(예: $f = 1/T$ 단위 Hz). 따옴표로 감싸지 않는다. LaTeX 명령(역슬래시로 시작하는 omega, frac 등)은 쓰지 않는다.
- node 안에서 줄을 바꾸려면 줄 끝에 역슬래시(\\)를 붙인다. 그냥 줄바꿈은 한 줄로 합쳐진다. 예: [일반 주파수 $f$ \\ $f = 1/T$ \\ 단위 Hz]
- edge 라벨은 8자 이내로 짧게 쓰고, 라벨이 있으면 spacing 의 가로 값을 8em 이상으로 둔다.
- 색은 blue, red, gray 와 .lighten(80%) 정도만 쓴다. 강조는 한 곳만.

본문만 출력한다. 설명·코드 블록 표시(```)는 쓰지 않는다."""

PENROSE_SYSTEM = """너는 집합 관계를 Penrose Substance 로 적는 조교다. Domain 과 Style 은 고정되어 있다:
  type Set
  predicate Disjoint(Set s1, Set s2)
  predicate Intersecting(Set s1, Set s2)
  predicate Subset(Set s1, Set s2)     // Subset(B, A) 는 B ⊂ A
출력 예:
Set A, B, C
Subset(B, A)
Intersecting(C, A)
AutoLabel All
- 집합 이름은 영문자·숫자만 (예: N, Z, Q, R 또는 A1). 집합은 2~6개.
- 관계가 모순되지 않게 쓴다. 정의하지 않은 쌍은 아무 관계도 강제하지 않는다.
Substance 만 출력한다."""

CODE_SYSTEM = """너는 강의 노트 구간에서 핵심 코드 한 조각을 골라 코드 박스로 보여 주는 조교다.
- 강의(노트)에 나온 코드·명령어·어셈블리를 그대로 쓴다. 지어내지 않는다. 강의에 정확한 코드가 없으면 노트 내용으로
  최소한의 예시를 만들되 주석에 "예시" 라고 적는다.
- 16줄 이내. 같은 모양이 반복되는 줄(예: 글자마다 cmp/jne)은 한 번만 보이고 "; ... 같은 방식으로 반복" 주석으로 줄인다.
  핵심 줄에는 짧은 한국어 주석을 단다. 모든 줄에 "예시" 를 붙이지 말고 맨 위 한 줄에만 적는다.
- language 는 Pygments 이름 (c, cpp, python, java, javascript, nasm, gas, bash, sql, text 등).
JSON 만 출력한다: {"language": "c", "title": "파일 이름이나 짧은 제목", "code": "..."}"""

FIGURE_SYSTEMS = {"infographic": INFOGRAPHIC_SYSTEM, "typst": TYPST_SYSTEM, "penrose": PENROSE_SYSTEM, "code": CODE_SYSTEM}

FIGURE_FIX_USER = """[이전 출력]
{source}

[도구 오류]
{error}

오류를 고쳐 같은 형식으로 다시 출력한다."""

SUMMARY_SYSTEM = """너는 강의 한 회차 전체를 요약하는 조교다. 섹션별 노트를 읽고
이 회차의 핵심 내용을 5~8개의 글머리표로 요약하고, 마지막에 '다음 시간 전에 확인할 것' 2~3개를 덧붙인다.
문장은 '~임', '~함' 같은 개조식으로 짧게 쓴다. HTML 태그는 쓰지 않는다. 첨자 변수·식은 노트처럼 $…$ LaTeX 로 쓴다.
마크다운으로 출력하고 제목(#, ##)과 코드 블록은 쓰지 않는다."""
