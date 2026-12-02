import json

from app.figures import FigureError, render_figure
from app.llm import FakeLLM
from app.notes.checks import check_svg
from app.notes.pipeline import NoteContext, NoteOptions, NotePipeline


def test_code_box_renders_safe_svg():
    svg = render_figure("code", json.dumps({"language": "c", "title": "main.c",
                                            "code": "int main(void) {\n    return 0;  // 끝\n}"}))
    assert svg.startswith("<svg") and "main.c" in svg and "#ff5f56" in svg
    assert check_svg(svg, trusted_renderer=True) == []


def test_code_box_rejects_too_long():
    try:
        render_figure("code", "\n".join(f"x{i} = {i}" for i in range(40)))
    except FigureError as e:
        assert "너무 김" in str(e)
    else:
        raise AssertionError("expected FigureError")


def test_trusted_svg_allows_text_foreign_object_only():
    ok = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><foreignObject width="10" height="10">'
          '<span xmlns="http://www.w3.org/1999/xhtml">글자</span></foreignObject></svg>')
    assert check_svg(ok, trusted_renderer=True) == []
    assert check_svg(ok) != []  # LLM 이 직접 쓴 SVG 라면 막는다
    bad = ok.replace("<span", "<iframe").replace("</span>", "</iframe>")
    assert check_svg(bad, trusted_renderer=True) != []


def _sec():
    return [{"ord": 1, "title": "네트워크 주소", "markdown": "IP 와 마스크를 AND 연산한다", "start_sec": 0, "end_sec": 60}]


def _ctx(local_only=False):
    return NoteContext(course="", lecture_title="", session_no=1, lines=[], pages=[], mapping=[], local_only=local_only)


async def test_figure_error_is_fed_back_to_llm():
    prompts_seen = []

    def handler(task, messages, json_mode):
        if task == "figure_plan":
            return json.dumps({"tool": "infographic", "idea": "AND 연산 단계"})
        prompts_seen.append(messages[-1]["content"])
        return "infographic list-row-simple-horizontal-arrow\ndata\n  title AND\n  lists\n    - label IP\n      icon network"

    calls = []

    def render(tool, source):
        calls.append(source)
        if len(calls) == 1:
            raise FigureError("없는 템플릿: list-row-nope")
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'

    pipe = NotePipeline(FakeLLM(handler), NoteOptions(figure_mode="generated"), render=render)
    out = await pipe.visualize(_ctx(), _sec())
    assert out[0]["svg"] and pipe.meta["svg"]["1"].startswith("ok: infographic")
    assert "없는 템플릿" in prompts_seen[1]  # 두 번째 요청에 도구 오류가 들어간다
    assert pipe.meta["figures"]["1"]["tool"] == "infographic"


async def test_local_only_strips_icons_and_none_skips():
    def handler(task, messages, json_mode):
        if task == "figure_plan":
            return json.dumps({"tool": "infographic", "idea": "x"})
        return "infographic list-grid-badge-card\ndata\n  lists\n    - label A\n      icon database\n    - label B"

    seen = []
    pipe = NotePipeline(FakeLLM(handler), NoteOptions(figure_mode="generated"),
                        render=lambda t, s: seen.append(s) or '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g/></svg>')
    await pipe.visualize(_ctx(local_only=True), _sec())
    assert "icon" not in seen[0]

    skip = NotePipeline(FakeLLM(lambda t, m, j: json.dumps({"tool": "none", "idea": ""})), NoteOptions(figure_mode="generated"),
                        render=lambda t, s: 1 / 0)
    out = await skip.visualize(_ctx(), _sec())
    assert "svg" not in out[0] and skip.meta["svg"]["1"] == "skipped"


# --- Node 렌더러(AntV) 검사. worker/render 에서 npm install 을 하지 않았으면 건너뛴다 ---
import shutil  # noqa: E402

import pytest  # noqa: E402

from app.figures.base import RENDER_DIR  # noqa: E402

needs_node = pytest.mark.skipif(not shutil.which("node") or not (RENDER_DIR / "node_modules").exists(),
                                reason="worker/render npm install 필요")


def _infographic_error(src: str) -> str:
    with pytest.raises(FigureError) as e:
        render_figure("infographic", src)
    return str(e.value)


@needs_node
def test_infographic_wrong_field_fails_fast():
    # 필드 이름이 틀리면 AntV 는 10초 제한까지 기다리므로 미리 막는다
    msg = _infographic_error("infographic sequence-steps-simple\ndata\n  title T\n  steps\n    - label A\n    - label B\n")
    assert "steps" in msg and "sequences" in msg


@needs_node
def test_infographic_too_many_items():
    items = "".join(f"    - label 항목{i}\n" for i in range(9))
    assert "너무 많음" in _infographic_error(f"infographic list-grid-compact-card\ndata\n  lists\n{items}")


@needs_node
def test_infographic_relations_not_counted_as_items():
    nodes = "".join(f"    - id n{i}\n      label 단계{i}\n" for i in range(3))
    rels = "".join(f"    - n{i} -> n{i + 1}\n" for i in range(2))
    svg = render_figure("infographic", "infographic relation-dagre-flow-lr-badge-card\ndata\n"
                                       f"  nodes\n{nodes}  relations\n{rels}")
    assert "@font-face" in svg and "keep-all" in svg and "break-word;" not in svg.replace("overflow-wrap:break-word", "")


# --- 그림 도구 기획 신호 ---
from app.notes.signals import figure_signals  # noqa: E402


def test_signals_recommend_code_for_asm_walkthrough():
    md = ("- `disas main` 으로 확인\n- `mov rax, [rbp-8]` 로 주소 로드\n- `movzx eax, byte [rax]`\n"
          "- `cmp al, 0x48` 비교 후 `jne fail`\n- `add rax, 1` 로 다음 바이트\n- `RAX`, `AL`, `EAX` 레지스터\n- `jmp` 반복")
    s = figure_signals(md)
    assert s.has_code and s.recommend == "code"


def test_signals_recommend_typst_for_formulas():
    md = "- 주파수: 시간 주기의 역수 (f = 1/T)\n- 각주파수: 오메가 = 2 * pi * f, 단위 rad/s"
    assert figure_signals(md).recommend == "typst"


def test_signals_none_for_notice():
    s = figure_signals("- 중간고사는 10/26, 30분 필기\n- 출제 범위: GDB, 프롤로그/에필로그")
    assert s.recommend is None and not s.has_code


async def test_code_without_code_in_notes_falls_back(fake_llm):
    # 기획자가 code 를 골라도 노트에 코드가 없으면 infographic 으로 바꿔 코드를 지어내지 않게 한다
    seen = []
    pipe = NotePipeline(fake_llm, NoteOptions(svg_enabled=True, figure_mode="generated", figure_fix_rounds=0),
                        render=lambda tool, src: seen.append(tool) or "<svg xmlns='http://www.w3.org/2000/svg'><text>x</text></svg>")
    ctx = NoteContext(course="", lecture_title="", session_no=0, lines=[], pages=[], mapping=[])
    await pipe.visualize(ctx, [{"ord": 1, "title": "시험 안내", "markdown": "- 중간고사 10/26\n- 30분 필기"}])
    assert seen == ["infographic"]


def test_typst_too_wide_is_rejected():
    # 한 줄에 노드가 많으면 노트 폭으로 줄였을 때 글자가 깨알만 해진다
    nodes = ", edge(\"-|>\"), ".join(f"node(({i},0), [단계 {i} 설명 글자])" for i in range(8))
    with pytest.raises(FigureError) as e:
        render_figure("typst", f"#diagram(node-stroke: 1pt, {nodes})")
    assert "폭" in str(e.value)
