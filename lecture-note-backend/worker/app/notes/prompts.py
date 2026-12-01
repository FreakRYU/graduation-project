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
{r['6']}"""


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
수식은 LaTeX 대신 일반 기호(↑, ←, →, ^2 등)로, 표 안 줄바꿈은 ' / ' 로 바꾼다.
볼드(**)는 괄호·따옴표를 뺀 안쪽 단어에만 적용한다. 예: **크기(Size)** → **크기**(Size)"""

FIX_USER = """[검사기가 찾은 문제]
{errors}

[노트]
{markdown}"""

SVG_SYSTEM = """너는 강의 노트에 넣을 설명 그림을 SVG 로 그리는 조교다.
그림(도식, 흐름, 비트 연산 과정, 그래프 개형 등)이 이해에 확실히 도움이 되는 경우에만 그린다.

규칙: 순수 SVG 1.1, 루트에 viewBox 지정, 너비 600 이하, <script>·<foreignObject>·외부 링크 금지,
글자는 한국어 가능, 색은 3가지 이내.

JSON 만 출력한다: {"need": true|false, "svg": "<svg ...>...</svg>" 또는 ""}"""

SUMMARY_SYSTEM = """너는 강의 한 회차 전체를 요약하는 조교다. 섹션별 노트를 읽고
이 회차의 핵심 내용을 5~8개의 글머리표로 요약하고, 마지막에 '다음 시간 전에 확인할 것' 2~3개를 덧붙인다.
문장은 '~임', '~함' 같은 개조식으로 짧게 쓴다. LaTeX 수식과 HTML 태그는 쓰지 않는다.
마크다운으로 출력하고 제목(#, ##)과 코드 블록은 쓰지 않는다."""
