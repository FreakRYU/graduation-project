import json
import textwrap

import pytest

from app.embed import HashEmbedder
from app.llm import FakeLLM, GatewayConfig, GatewayLLM, LLMError
from app.mapping import map_slides
from app.notes.pipeline import NoteContext, NoteOptions, NotePipeline
from app.rag import Hit, answer
from conftest import make_lines, note_handler


def _ctx(lines, local_only=False):
    pages = [{"page_no": 1, "text": "서브넷 마스크 개념"}, {"page_no": 2, "text": "AND 연산 네트워크 주소"},
             {"page_no": 3, "text": "브로드캐스트 주소 계산"}]
    return NoteContext(course="컴퓨터네트워크", lecture_title="서브네팅", session_no=3, lines=lines, pages=pages,
                       mapping=map_slides(lines, pages, HashEmbedder(256), 60), local_only=local_only)


async def test_pipeline_end_to_end(fake_llm):
    stages = []
    pipe = NotePipeline(fake_llm, NoteOptions(min_section_sec=120, figure_mode="generated"),
                        on_stage=lambda s, p: stages.append(s))
    res = await pipe.run(_ctx(make_lines(60)))
    assert [s["title"] for s in res.sections] == ["서브넷 마스크", "네트워크 주소", "브로드캐스트 주소"]
    assert res.sections[0]["start_line"] == 1 and res.sections[-1]["end_line"] == 60
    assert all("####" not in s["markdown"] for s in res.sections)  # 3단계에서 고쳐짐
    assert all(s.get("svg") for s in res.sections)
    assert res.meta["fix_rounds"]["1"]["rounds"] == 1
    assert res.full_md.startswith("# 3회차 서브네팅")
    assert "## [00:00:00 ~ 00:06:40] 서브넷 마스크\n\n*(그림: 웹 화면에서 표시)*\n\n" in res.full_md  # 그림은 제목 바로 아래
    assert {"segment", "sections", "verify", "visualize", "merge"} <= set(stages)
    tasks = [t for t, _ in fake_llm.calls]
    assert tasks.count("section") == 3 and tasks.count("summary") == 1


async def test_default_places_time_mapped_slides(fake_llm):
    # 기본값(slides): 도식을 그리지 않고, 그 시간대에 띄운 슬라이드를 시간대 제목 바로 아래에 둔다
    pipe = NotePipeline(fake_llm, NoteOptions(min_section_sec=120))
    res = await pipe.run(_ctx(make_lines(60)))
    assert not any(s.get("svg") for s in res.sections)
    assert "figure_plan" not in [t for t, _ in fake_llm.calls]
    first = res.sections[0]
    assert first["slides"] and all(first["start_sec"] <= sl["start"] < first["end_sec"] for sl in first["slides"])
    head = "## [00:00:00 ~ 00:06:40] 서브넷 마스크\n\n"
    after = res.full_md.split(head, 1)[1]
    assert after.startswith(f"![{first['slides'][0]['page']}쪽 · ")
    assert "](slide:" in after.split("\n\n", 1)[0]


def test_slides_for_time_orders_and_merges():
    from app.mapping import slides_for_time

    # meta 에 저장된 형태 [{"start","page"}] 도 받는다 (end 는 다음 창 시작)
    mapping = [{"start": 0, "page": 1}, {"start": 60, "page": 2}, {"start": 120, "page": None},
               {"start": 180, "page": 2}, {"start": 240, "page": 3}, {"start": 300, "page": 4}]
    got = slides_for_time(mapping, 50, 290)
    assert [s["page"] for s in got] == [2, 3]          # 1쪽은 10초만 겹쳐서 뺀다, 2쪽은 두 번 나와도 한 번
    assert got[0]["start"] == 60 and got[0]["end"] == 240
    assert slides_for_time([], 0, 100) == []


async def test_segment_retries_then_repairs():
    calls = {"n": 0}

    def bad_segments(task, messages, json_mode):
        if task == "segment":
            calls["n"] += 1
            # 항상 첫 줄이 틀리고 너무 짧은 구간을 낸다 → 재요청 후 코드로 보정
            return json.dumps({"sections": [{"start_line": 2, "title": "A"}, {"start_line": 3, "title": "B"},
                                            {"start_line": 40, "title": "C"}]})
        return note_handler(task, messages, json_mode)

    pipe = NotePipeline(FakeLLM(bad_segments), NoteOptions(min_section_sec=120, segment_retries=2,
                                                           svg_enabled=False))
    secs = await pipe.segment(_ctx(make_lines(60)))
    assert calls["n"] == 3  # 1회 + 재요청 2회
    assert secs[0]["start_line"] == 1
    assert [s["title"] for s in secs] == ["A", "C"]
    # 재요청 메시지에 오류 내용이 들어갔는지
    assert pipe.meta["segment_attempts"] == 3


async def test_local_only_is_propagated(fake_llm):
    pipe = NotePipeline(fake_llm, NoteOptions(svg_enabled=False))
    await pipe.run(_ctx(make_lines(30), local_only=True))
    assert all(local for _, local in fake_llm.calls)


async def test_answer_citations_and_abstain(fake_llm):
    hits = [Hit(1, 5, 3, "note", 750, 910, 7, "AND 연산", "서브넷 마스크와 AND")]
    res = await answer("네트워크 주소는?", hits, fake_llm, abstain_threshold=0.05)
    assert not res["abstained"] and res["citations"][0]["label"] == "3회차 12:30~15:10, 7쪽"
    assert (await answer("?", [], fake_llm, abstain_threshold=0.05))["abstained"]
    hits[0].rerank = 0.01
    assert (await answer("?", hits, fake_llm, abstain_threshold=0.05))["reason"] == "low_rerank_score"
    hits[0].rerank = None
    no_cite = FakeLLM(lambda *a: "근거 없이 답함")
    assert (await answer("?", hits, no_cite, abstain_threshold=0.05))["reason"] == "no_citation"


def test_gateway_config_drops_missing_env(tmp_path, monkeypatch):
    monkeypatch.setenv("FREELLMAPI_BASE", "http://localhost:3001/v1")
    monkeypatch.setenv("FREELLMAPI_KEY", "k")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OLLAMA_BASE", raising=False)
    p = tmp_path / "llm.yaml"
    p.write_text(textwrap.dedent("""
        model_list:
          - model_name: free-pool
            litellm_params: {model: openai/auto, api_base: os.environ/FREELLMAPI_BASE, api_key: os.environ/FREELLMAPI_KEY}
          - model_name: paid
            litellm_params: {model: gemini/gemini-2.5-flash, api_key: os.environ/GEMINI_API_KEY}
          - model_name: local
            litellm_params: {model: ollama_chat/qwen3.5:4b, api_base: os.environ/OLLAMA_BASE}
        router_settings:
          fallbacks:
            - free-pool: [paid, local]
        tasks: {default: free-pool, summary: paid}
        local_group: local
    """), encoding="utf-8")
    cfg = GatewayConfig.load(p)
    assert cfg.groups == {"free-pool"}
    assert cfg.fallbacks == [] and cfg.local_group is None
    assert set(cfg.disabled) == {"paid", "local"}
    gw = GatewayLLM(cfg)
    assert gw._group_for("summary", False) == "free-pool"  # 비활성 그룹은 활성 그룹으로 대체
    with pytest.raises(LLMError):
        gw._group_for("section", True)  # 로컬 그룹 없음


async def test_single_mode_splits_sections():
    out = ("```markdown\n## [00:00:00 ~ 00:06:30] 서브넷 마스크 개념\n### 정의\n- 개념임\n\n---\n"
           "## [00:06:40 ~ 00:13:20] AND 연산과 네트워크 주소\n- 계산 과정임\n\n---\n"
           "## [00:13:20 ~ 00:20:00] 브로드캐스트 주소\n- 계산함\n\n---\n```")

    def handler(task, messages, json_mode):
        if task == "section":
            assert "[녹음 스크립트]" in messages[-1]["content"]
            assert "[추가 제한사항]" in messages[-1]["content"]  # 원문 프롬프트 그대로
            return out
        return note_handler(task, messages, json_mode)

    pipe = NotePipeline(FakeLLM(handler), NoteOptions(mode="single", svg_enabled=False))
    res = await pipe.run(_ctx(make_lines(60)))
    assert [s["start_line"] for s in res.sections] == [1, 21, 41]
    assert res.sections[1]["end_line"] == 40 and "---" not in res.sections[0]["markdown"]
    assert res.full_md.count("\n---\n") == 4  # 요약 뒤 1 + 섹션 3
    assert "## [00:06:40 ~ 00:13:20] AND 연산과 네트워크 주소" in res.full_md
