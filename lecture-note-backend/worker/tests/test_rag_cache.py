import numpy as np

from app import rag, rag_cache


def test_normalize_ignores_spacing_case_and_trailing_marks():
    assert rag_cache.normalize("  데드락이  뭐야?? ") == rag_cache.normalize("데드락이 뭐야")
    assert rag_cache.normalize("What is RAG?") == "what is rag"


def test_embed_query_reuses_vector():
    calls = []

    class E:
        def embed(self, texts):
            calls.append(texts)
            return np.ones((len(texts), 4), dtype=np.float32)

    rag_cache.embeddings.clear()
    e = E()
    rag_cache.embed_query(e, "교착 상태란?")
    rag_cache.embed_query(e, "교착  상태란")
    assert len(calls) == 1


def test_search_uses_retrieval_cache_for_same_version(monkeypatch):
    seen = []

    def fake_vec(qvec, course_id, lecture_ids, limit):
        seen.append(1)
        return [rag.Hit(1, 10, 7, "note", 0.0, 60.0, None, "t", "내용")]

    monkeypatch.setattr(rag, "vector_search", fake_vec)
    monkeypatch.setattr(rag, "keyword_search", lambda *a, **k: [])

    class E:
        def embed(self, texts):
            return np.ones((len(texts), 4), dtype=np.float32)

    class R:
        def score(self, q, docs):
            return None

    rag_cache.retrievals.clear()
    a = rag.search("데드락?", 1, [10], E(), R(), candidates=5, top_k=3, version="v1")
    b = rag.search("데드락", 1, [10], E(), R(), candidates=5, top_k=3, version="v1")
    c = rag.search("데드락", 1, [10], E(), R(), candidates=5, top_k=3, version="v2")
    assert len(seen) == 2  # v1 두 번째는 캐시, v2 는 새로 찾는다
    assert a[0].content == b[0].content == c[0].content
