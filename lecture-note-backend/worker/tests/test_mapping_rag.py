import numpy as np

from app.embed import HashEmbedder
from app.mapping import align, make_windows, map_slides, pages_for_range
from app import rag
from app.rag import Hit, build_chunks, normalize_refs, rrf_fuse
from conftest import make_lines


def test_align_follows_slide_order_despite_noise():
    # 창 6개, 쪽 3개. 창 3 은 잡음으로 쪽 0 과 약간 더 비슷하지만 순서 제약 때문에 쪽 1 에 남아야 한다
    sim = np.array([[0.9, 0.1, 0.0],
                    [0.8, 0.2, 0.1],
                    [0.2, 0.9, 0.1],
                    [0.45, 0.4, 0.1],
                    [0.1, 0.3, 0.9],
                    [0.0, 0.2, 0.8]])
    assert align(sim, null_score=0.0) == [0, 0, 1, 1, 2, 2]


def test_align_null_state():
    sim = np.array([[0.9, 0.0], [0.0, 0.0], [0.0, 0.9]])
    assert align(sim, null_score=0.3) == [0, None, 1]


def test_windows_and_map_slides():
    lines = make_lines(60, step=20)  # 20분
    w = make_windows(lines, 60)
    assert len(w) == 20 and w[0].first_line == 1 and w[0].last_line == 3
    pages = [{"page_no": 1, "text": "서브넷 마스크 개념 정의"},
             {"page_no": 2, "text": "AND 연산으로 네트워크 주소 구하기 예제"},
             {"page_no": 3, "text": "브로드캐스트 주소 계산 방법"}]
    m = map_slides(lines, pages, HashEmbedder(256), 60)
    got = [x["page_no"] for x in m]
    assert got[0] == 1 and got[-1] == 3
    assert got == sorted(got, key=lambda p: p or 0)  # 순서 유지
    assert pages_for_range(m, 1, 18) == [1]


def test_hash_embedder_similarity():
    e = HashEmbedder(512)
    v = e.embed(["서브넷 마스크 계산", "서브넷 마스크를 계산한다", "오늘 점심 메뉴"])
    assert v[0] @ v[1] > v[0] @ v[2]
    assert np.allclose(np.linalg.norm(v, axis=1), 1.0)


def _hit(i):
    return Hit(i, 1, 1, "note", 0.0, 60.0, None, "t", f"c{i}")


def test_rrf_fuse():
    a = [_hit(1), _hit(2), _hit(3)]
    b = [_hit(3), _hit(1)]
    fused = rrf_fuse(a, b)
    assert [h.id for h in fused][:2] == [1, 3]
    assert fused[0].rrf > fused[-1].rrf


def test_build_chunks_and_citation():
    secs = [{"title": "AND 연산", "markdown": "문단1\n\n" + "가" * 2000, "start_sec": 750, "end_sec": 910,
             "pages": [7]}]
    chunks = build_chunks(10, 3, secs, [{"page_no": 7, "text": "슬라이드 7"}, {"page_no": 8, "text": ""}], 900)
    kinds = [c["kind"] for c in chunks]
    assert kinds.count("page") == 1 and kinds.count("note") >= 3
    assert all(len(c["content"]) <= 900 + 20 for c in chunks)
    h = Hit(1, 5, 3, "note", 750, 910, 7, "AND 연산", "x")
    assert h.citation() == "3회차 12:30~15:10, 7쪽"


def test_normalize_refs():
    assert normalize_refs("가 [1, 3] 나 【2】", 3) == "가 [1][3] 나 [2]"
    assert normalize_refs("구간 [0, 1] 과 a[9]", 3) == "구간 [0, 1] 과 a[9]"


def test_reindex_uses_edited_sections(monkeypatch):
    saved = {}
    monkeypatch.setattr(rag.db, "load_pages", lambda lid: [{"page_no": 2, "text": "둘째 쪽"}])
    monkeypatch.setattr(rag.db, "load_sections", lambda lid: [
        {"title": "원래", "markdown": "원래 글", "start_sec": 0, "end_sec": 5, "pages": []}])
    monkeypatch.setattr(rag.db, "save_chunks", lambda lid, chunks, emb: saved.update(lid=lid, chunks=chunks))
    emb = HashEmbedder(64)
    edited = [{"title": "고침", "markdown": "고친 글", "start_sec": 0, "end_sec": 5, "pages": [2]}]
    assert rag.reindex_lecture(1, 7, 3, edited, emb) == 2
    assert saved["lid"] == 7 and saved["chunks"][0]["content"] == "고침\n고친 글"
    rag.reindex_lecture(1, 7, 3, None, emb)
    assert saved["chunks"][0]["content"] == "원래\n원래 글"
