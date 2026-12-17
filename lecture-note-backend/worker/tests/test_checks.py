from app.llm import parse_json
from app.notes.checks import (autofix_markdown, check_markdown, check_svg, fixed_sections, repair_sections,
                              validate_sections)
from conftest import make_lines


def test_validate_sections_ok():
    lines = make_lines(60)  # 20분
    secs, errors = validate_sections([{"start_line": 1, "title": "A"}, {"start_line": 21, "title": "B"},
                                      {"start_line": 41, "title": "C"}], lines, min_sec=120)
    assert errors == []
    assert [s["end_line"] for s in secs] == [20, 40, 60]
    assert secs[1]["start_sec"] == 400 and secs[1]["end_sec"] == 800


def test_validate_sections_catches_errors():
    lines = make_lines(60)
    _, errors = validate_sections([{"start_line": 5, "title": "A"}, {"start_line": 3, "title": ""},
                                   {"start_line": 999, "title": "X"}], lines, min_sec=120)
    joined = " ".join(errors)
    assert "존재하지 않는 줄 번호 999" in joined
    assert "첫 구간" in joined
    assert "증가하지 않음" in joined


def test_validate_sections_min_length():
    lines = make_lines(60)
    _, errors = validate_sections([{"start_line": 1, "title": "A"}, {"start_line": 3, "title": "B"}],
                                  lines, min_sec=120)
    assert any("최소 길이" in e for e in errors)


def test_repair_merges_short_and_fixes_first():
    lines = make_lines(60)
    out = repair_sections([{"start_line": 4, "title": "A"}, {"start_line": 5, "title": "B"},
                           {"start_line": 30, "title": "C"}, {"start_line": 30, "title": "dup"}], lines, 120)
    assert out[0]["start_line"] == 1
    assert [s["title"] for s in out] == ["A", "C"]
    assert out[-1]["end_line"] == 60


def test_fixed_sections():
    out = fixed_sections(make_lines(90), every_sec=600)  # 30분 → 10분씩
    assert len(out) == 3 and out[0]["start_line"] == 1


def test_markdown_checks():
    md = "#### 너무 깊은 제목\n<div>html</div>\n| a | b |\n|---|---|\n| 1 |\n```python\nprint(1)\n"
    errors = check_markdown(md)
    assert any("###" in e for e in errors)
    assert any("HTML" in e for e in errors)
    assert any("열 개수" in e for e in errors)
    assert any("닫히지 않음" in e for e in errors)
    fixed = autofix_markdown(md)
    assert "####" not in fixed and "<div>" not in fixed and fixed.count("```") == 2


def test_markdown_ok():
    md = ("### 제목\n본문 x^2 → y (강조)\n- **크기**(Size)\n\n| a | b |\n|---|---|\n| 특징 / 장점 | 2 |\n\n"
          "```\n#### 코드 안은 무시 $x$\n```")
    assert check_markdown(md) == []


def test_svg_checks():
    good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'
    assert check_svg(good) == []
    bad = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script></svg>'
    assert any("script" in e for e in check_svg(bad))
    assert check_svg("<svg>")[0].startswith("XML")


def test_parse_json_variants():
    assert parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert parse_json('설명입니다 {"a": [1,2]} 끝') == {"a": [1, 2]}
    assert parse_json("<think>음...</think>[1, 2]") == [1, 2]


def test_note_rules_latex_br_bold():
    md = ("### 비트 연산\n- 값이 커지면 $\\uparrow$ 증가 (강조)\n- **크기(Size)** 와 **\"주소\"**\n"
          "| 항목 | 설명 |\n|---|---|\n| 특징 | 장점<br>단점 |")
    errors = check_markdown(md, section_body=True)
    joined = " ".join(errors)
    assert "화살표" in joined and "<br>" in joined and "볼드" in joined
    fixed = autofix_markdown(md, section_body=True)
    assert "↑" in fixed and "$" not in fixed
    assert "**크기**(Size)" in fixed and '"**주소**"' in fixed
    assert "장점 / 단점" in fixed
    assert check_markdown(fixed, section_body=True) == []


def test_section_body_forbids_h2_and_rule():
    md = "## 섹션 제목\n본문\n---"
    errors = check_markdown(md, section_body=True)
    assert len(errors) == 2
    assert check_markdown(md) == []  # 전체 노트에서는 허용
    assert autofix_markdown("```markdown\n## a\n---\n본문\n```", section_body=True) == "### a\n본문"


def test_short_last_section_merged_into_previous():
    from app.notes.checks import merge_short_tail, validate_sections
    lines = [{"line_no": i + 1, "start": i * 10.0, "end": i * 10.0 + 9.0, "text": f"줄 {i}"} for i in range(40)]
    secs, errors = validate_sections([{"start_line": 1, "title": "본론"}, {"start_line": 40, "title": "끝인사"}], lines, 180)
    assert not errors  # 블록 단위 검사는 짧은 마지막 구간을 허용한다
    out = merge_short_tail(secs, 180)
    assert [s["title"] for s in out] == ["본론"] and out[0]["end_line"] == 40


def test_bulletize_turns_prose_lines_into_bullets():
    from app.notes.checks import bulletize
    md = "### 금도\n한양의 금란은 금지명령임\n금송: 소나무 벌채 금지\n- 이미 글머리표\n  이어진 줄\n\n| a | b |\n|---|---|\n1. 단계\n```\ncode line\n```"
    out = bulletize(md).splitlines()
    assert out[1] == "- 한양의 금란은 금지명령임"
    assert out[2] == "- 금송: 소나무 벌채 금지"
    assert out[4] == "  이어진 줄"
    assert "| a | b |" in out and "1. 단계" in out and "code line" in out


def test_fix_is_better_rejects_worse_rewrites():
    from app.notes.checks import fix_is_better
    good = "### 시스템 모델\n- **리소스**: R1 … Rm\n- **인스턴스**: 타입마다 W개\n\n### 네 가지 조건\n1. 상호 배제\n2. 점유 대기\n"
    prose = "- 시스템은 리소스를 가지며 각 리소스는 인스턴스를 가집니다. 네 가지 조건이 있습니다." 
    assert not fix_is_better(good, prose, ["e1", "e2"], [])          # 소제목이 사라짐
    assert not fix_is_better(good, good[:30], ["e1"], [])           # 중간에서 끊김
    assert not fix_is_better(good, good + "\n- 덧붙임", ["e1"], ["e1"])  # 오류가 줄지 않음
    assert not fix_is_better(good, "", ["e1"], [])
    assert fix_is_better(good, good + "\n- 덧붙임", ["e1", "e2"], [])


def test_bulletize_restores_missing_subheadings():
    from app.notes.checks import bulletize
    md = ("시스템 모델\n시스템 모델: 자원 관계를 수식화한 모델\n- 시스템은 리소스를 가짐\n\n"
          "데드락 발생 필요 조건 4가지\n데드락 발생을 위해 다음 4가지 조건이 동시에 만족되어야 함 (강조)\n1. 상호 배제\n"
          "마지막 줄")
    out = bulletize(md).splitlines()
    assert out[0] == "### 시스템 모델"
    assert out[1] == "- 시스템 모델: 자원 관계를 수식화한 모델"
    assert "### 데드락 발생 필요 조건 4가지" in out
    assert "- 데드락 발생을 위해 다음 4가지 조건이 동시에 만족되어야 함 (강조)" in out
    assert out[-1] == "- 마지막 줄"            # 뒤에 내용이 없으면 소제목이 아니다


def test_mathify_converts_only_clear_variables():
    from app.notes.checks import mathify
    md = ("- 스레드 집합 {T1, T2, ..., Tn}이 있을 때\n1. 첫 스레드(Ti)\n2. 다음 스레드(Ti+1)\n"
          "- T0: 5개 사용, R1: 1개 인스턴스, P0가 wait(S), CPU 4개, 10:16, 65.2점\n- `T1 code` 와 $x$")
    out = mathify(md).splitlines()
    assert out[0] == r"- 스레드 집합 $\{T_1, T_2, \dots, T_n\}$이 있을 때"
    assert out[1] == "1. 첫 스레드($T_i$)" and out[2] == "2. 다음 스레드($T_{i+1}$)"
    assert out[3] == "- $T_0$: 5개 사용, R1: 1개 인스턴스, P0가 wait(S), CPU 4개, 10:16, 65.2점"
    assert out[4] == "- `T1 code` 와 $x$"
    # 번호로만 부르는 이름표는 그대로
    assert mathify("- P0, P1 프로세스와 R1, R2 자원") == "- P0, P1 프로세스와 R1, R2 자원"


def test_math_allowed_but_arrow_only_math_and_bare_commands_flagged():
    from app.notes.checks import autofix_markdown, check_markdown
    assert check_markdown(r"- $f = \frac{1}{T}$ 와 $T_i$", section_body=True) == []
    errs = check_markdown(r"- A $\rightarrow$ B, 밖 \leq 3", section_body=True)
    assert len(errs) == 2
    assert autofix_markdown(r"- A $\rightarrow$ B, $f = \frac{1}{T}$, 밖 \leq 3") == r"- A → B, $f = \frac{1}{T}$, 밖 ≤ 3"
