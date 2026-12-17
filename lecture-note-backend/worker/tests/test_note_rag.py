import asyncio

from app import note_rag
from app.embed import HashEmbedder, NoReranker
from app.llm import current_usage

CHUNKS = [
    {"id": "1:0", "section": "데드락의 정의", "head": "데드락 발생 조건", "startSec": 120, "endSec": 300,
     "text": "상호 배제, 점유 대기, 비선점, 순환 대기 네 가지 조건이 모두 성립해야 데드락이 생긴다."},
    {"id": "1:1", "section": "데드락의 정의", "head": "세마포어 예시", "startSec": 300, "endSec": 600,
     "text": "P0 는 S 다음 Q 를, P1 은 Q 다음 S 를 기다리며 세마포어 때문에 서로 막힌다."},
    {"id": "2:0", "section": "자원 할당 그래프", "head": "그래프 표기", "startSec": 600, "endSec": 900,
     "text": "프로세스는 원, 자원은 사각형으로 그리고 요청 간선과 할당 간선을 쓴다."},
]


def test_search_finds_matching_subheading():
    emb = HashEmbedder()
    pieces = note_rag.pieces_from(CHUNKS)
    q = "세마포어 예시"
    found = note_rag.search(q, pieces, emb, NoReranker(), emb.embed([q])[0], top_k=2)
    assert found[0][0].head == "세마포어 예시"
    assert found[0][0].start_sec == 300


def test_version_changes_with_head_time():
    moved = [dict(c) for c in CHUNKS]
    moved[1]["startSec"] = 330
    assert note_rag.version_of(CHUNKS) != note_rag.version_of(moved)


def test_emphasis_question_and_lines():
    assert note_rag.wants_emphasis("교수님이 중요하다고 한 부분이 뭐야?")
    assert not note_rag.wants_emphasis("세마포어 예시를 설명해 줘")
    lines = [{"startSec": i * 10, "text": t} for i, t in enumerate(
        ["자 오늘은 데드락입니다", "이건 시험에 꼭 나옵니다", "순환 대기를 기억하세요", "다음으로 넘어갈게요", "그냥 예시예요"])]
    sp = note_rag.emphasis_lines(lines)
    assert sp and sp[0].kind == "speech" and sp[0].start_sec == 0
    assert "시험에 꼭" in sp[0].text


class _LLM:
    async def chat(self, task, messages, **kw):
        u = current_usage.get()
        if u:
            u.add("groq", "llama-3.3-70b")
        return "네 가지 조건이 모두 있어야 해요 [1]."


def test_answer_returns_citation_with_time_and_model():
    pieces = note_rag.pieces_from(CHUNKS)
    r = asyncio.run(note_rag.answer("조건이 뭐야", [(pieces[0], None)], [], _LLM(), abstain_threshold=0.01))
    assert not r["abstained"]
    assert r["citations"][0]["startSec"] == 120 and r["citations"][0]["head"] == "데드락 발생 조건"
    assert r["models"] == [{"provider": "groq", "model": "llama-3.3-70b", "calls": 1}]
