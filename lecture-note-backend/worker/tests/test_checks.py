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
    assert "LaTeX" in joined and "<br>" in joined and "볼드" in joined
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
