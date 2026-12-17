"""근거 인용형 RAG.

색인: 구간 노트와 PDF 쪽 텍스트를 회차·시각·쪽 메타데이터와 함께 청크로 저장한다.
검색: BGE-M3 벡터 검색(pgvector) + 형태소 키워드 검색(tsvector) → RRF 결합 → (선택) bge-reranker 재순위
답변: 고른 근거만으로 답하고 [번호] 로 인용한다. 근거가 없거나 약하면 답변을 보류한다.
"""
from __future__ import annotations

import copy
import logging
import re
from dataclasses import dataclass

import numpy as np

from . import db, rag_cache
from .llm import LLM
from .textproc import fmt_ts, tokenize

log = logging.getLogger(__name__)

RRF_K = 60
ABSTAIN = "근거 부족"

ANSWER_SYSTEM = f"""너는 대학 강의 복습 도우미다. 아래 [근거] 안의 내용만 사용해 학생의 질문에 한국어로 답한다.
- 문장마다 뒷받침하는 근거 번호를 [1], [2] 처럼 붙인다.
- 근거에 없는 내용은 추측하지 않는다.
- 근거로 답할 수 없으면 정확히 '{ABSTAIN}' 이라고만 출력한다."""


# ------------------------------------------------------------ 색인

def _split(text: str, max_chars: int) -> list[str]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    out, cur = [], ""
    for p in paras:
        if cur and len(cur) + len(p) + 2 > max_chars:
            out.append(cur)
            cur = ""
        while len(p) > max_chars:  # 아주 긴 문단은 강제로 자른다
            out.append(p[:max_chars])
            p = p[max_chars:]
        cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        out.append(cur)
    return out


def build_chunks(course_id: int, session_no: int, sections: list[dict], pages: list[dict],
                 max_chars: int = 900) -> list[dict]:
    chunks = []
    for s in sections:
        for part in _split(s["markdown"], max_chars):
            content = f"{s['title']}\n{part}"
            chunks.append({"course_id": course_id, "session_no": session_no, "kind": "note",
                           "start_sec": s["start_sec"], "end_sec": s["end_sec"],
                           "page_no": s["pages"][0] if s.get("pages") else None,
                           "title": s["title"], "content": content, "tokens": " ".join(tokenize(content))})
    for p in pages:
        if not p["text"].strip():
            continue
        for part in _split(p["text"], max_chars):
            chunks.append({"course_id": course_id, "session_no": session_no, "kind": "page",
                           "page_no": p["page_no"], "title": f"강의자료 {p['page_no']}쪽",
                           "content": part, "tokens": " ".join(tokenize(part))})
    return chunks


def index_lecture(lecture_id: int, chunks: list[dict], embedder) -> int:
    if not chunks:
        db.save_chunks(lecture_id, [], np.zeros((0, embedder.dim), dtype=np.float32))
        return 0
    emb = embedder.embed([c["content"] for c in chunks])
    db.save_chunks(lecture_id, chunks, emb)
    return len(chunks)


def reindex_lecture(course_id: int, lecture_id: int, session_no: int, sections: list[dict] | None,
                    embedder, max_chars: int = 900) -> int:
    """이미 만든 노트의 색인만 다시 만든다.

    sections 는 사용자가 고친 노트. 없으면 DB 에 있는 원래 노트로 만든다(검색 모델이 바뀐 경우).
    """
    if sections is None:
        sections = db.load_sections(lecture_id)
    return index_lecture(lecture_id, build_chunks(course_id, session_no, sections, db.load_pages(lecture_id), max_chars),
                         embedder)


# ------------------------------------------------------------ 검색

@dataclass
class Hit:
    id: int
    lecture_id: int
    session_no: int
    kind: str
    start_sec: float | None
    end_sec: float | None
    page_no: int | None
    title: str | None
    content: str
    rrf: float = 0.0
    rerank: float | None = None

    def citation(self) -> str:
        # 예: '3회차 12:30~15:10, 7쪽'
        label = f"{self.session_no}회차"
        if self.start_sec is not None and self.end_sec is not None:
            label += f" {fmt_ts(self.start_sec)}~{fmt_ts(self.end_sec)}"
        if self.page_no is not None:
            label += f", {self.page_no}쪽"
        return label


_COLS = "id, lecture_id, session_no, kind, start_sec, end_sec, page_no, title, content"


def _filter(course_id: int, lecture_ids: list[int] | None) -> tuple[str, list]:
    if lecture_ids:
        return "course_id = %s AND lecture_id = ANY(%s)", [course_id, lecture_ids]
    return "course_id = %s", [course_id]


def vector_search(qvec: np.ndarray, course_id: int, lecture_ids, limit: int) -> list[Hit]:
    where, params = _filter(course_id, lecture_ids)
    with db.conn() as c:
        rows = c.execute(f"SELECT {_COLS} FROM chunks WHERE {where} ORDER BY embedding <=> %s LIMIT %s",
                         [*params, qvec.astype(np.float32), limit]).fetchall()
    return [Hit(*r) for r in rows]


def keyword_search(query: str, course_id: int, lecture_ids, limit: int) -> list[Hit]:
    toks = [re.sub(r"[^0-9a-z가-힣]", "", t) for t in tokenize(query)]
    toks = sorted({t for t in toks if t})
    if not toks:
        return []
    tsq = " | ".join(toks)
    where, params = _filter(course_id, lecture_ids)
    with db.conn() as c:
        rows = c.execute(
            f"""SELECT {_COLS} FROM chunks, to_tsquery('simple', %s) q
                WHERE {where} AND tsv @@ q ORDER BY ts_rank(tsv, q) DESC LIMIT %s""",
            [tsq, *params, limit]).fetchall()
    return [Hit(*r) for r in rows]


def rrf_fuse(*ranked: list[Hit], k: int = RRF_K) -> list[Hit]:
    scores: dict[int, float] = {}
    hits: dict[int, Hit] = {}
    for lst in ranked:
        for rank, h in enumerate(lst, start=1):
            scores[h.id] = scores.get(h.id, 0.0) + 1.0 / (k + rank)
            hits.setdefault(h.id, h)
    out = sorted(hits.values(), key=lambda h: -scores[h.id])
    for h in out:
        h.rrf = scores[h.id]
    return out


def search(query: str, course_id: int, lecture_ids, embedder, reranker, *, candidates: int, top_k: int,
           qvec: np.ndarray | None = None, version: str | None = None) -> list[Hit]:
    """version(색인 지문)을 주면 같은 질문·같은 범위의 검색 결과를 메모리 캐시에서 꺼내 쓴다"""
    key = (rag_cache.normalize(query), rag_cache.scope_key(course_id, lecture_ids), version, candidates, top_k) if version else None
    if key is not None:
        cached = rag_cache.retrievals.get(key)
        if cached is not None:
            return [copy.copy(h) for h in cached]
    if qvec is None:
        qvec = rag_cache.embed_query(embedder, query)
    fused = rrf_fuse(vector_search(qvec, course_id, lecture_ids, candidates),
                     keyword_search(query, course_id, lecture_ids, candidates))[:candidates]
    scores = reranker.score(query, [h.content for h in fused]) if fused else None
    if scores is not None:
        for h, s in zip(fused, scores):
            h.rerank = s
        fused.sort(key=lambda h: -(h.rerank or 0))
    out = fused[:top_k]
    if key is not None:
        rag_cache.retrievals.put(key, [copy.copy(h) for h in out])
    return out


# ------------------------------------------------------------ 답변

def normalize_refs(text: str, count: int) -> str:
    """모델마다 다른 인용 표기([1, 2] · 【1】)를 [1][2] 꼴로 맞춘다. 근거 번호가 아닌 것([0, 1] 구간 등)은 그대로 둔다."""
    def fix(m: re.Match) -> str:
        nums = [int(n) for n in m.group(1).split(",")]
        return "".join(f"[{n}]" for n in nums) if all(1 <= n <= count for n in nums) else m.group(0)

    return re.sub(r"[\[【]\s*(\d+(?:\s*,\s*\d+)*)\s*[\]】]", fix, text)


async def answer(question: str, hits: list[Hit], llm: LLM, *, abstain_threshold: float,
                 local_only: bool = False) -> dict:
    if not hits:
        return {"answer": ABSTAIN, "abstained": True, "reason": "no_hits", "citations": []}
    if hits[0].rerank is not None and hits[0].rerank < abstain_threshold:
        return {"answer": ABSTAIN, "abstained": True, "reason": "low_rerank_score", "citations": [],
                "topScore": hits[0].rerank}
    evidence = "\n\n".join(f"[{i}] ({h.citation()}) {h.content}" for i, h in enumerate(hits, start=1))
    text = await llm.chat("answer", [{"role": "system", "content": ANSWER_SYSTEM},
                                     {"role": "user", "content": f"[근거]\n{evidence}\n\n[질문]\n{question}"}],
                          local_only=local_only)
    if ABSTAIN in text and len(text) < 40:
        return {"answer": ABSTAIN, "abstained": True, "reason": "model_abstained", "citations": []}
    text = normalize_refs(text, len(hits))
    used = sorted({int(n) for n in re.findall(r"\[(\d+)\]", text) if 1 <= int(n) <= len(hits)})
    citations = [{"ref": n, "label": hits[n - 1].citation(), "lectureId": hits[n - 1].lecture_id,
                  "sessionNo": hits[n - 1].session_no, "kind": hits[n - 1].kind,
                  "startSec": hits[n - 1].start_sec, "endSec": hits[n - 1].end_sec,
                  "pageNo": hits[n - 1].page_no, "quote": hits[n - 1].content[:400]} for n in used]
    if not citations:
        # 인용 없이 답한 경우는 근거 확인이 안 되므로 보류로 처리한다
        return {"answer": ABSTAIN, "abstained": True, "reason": "no_citation", "citations": [], "raw": text}
    return {"answer": text, "abstained": False, "citations": citations}
