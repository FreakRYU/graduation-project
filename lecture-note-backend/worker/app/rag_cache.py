"""RAG 캐시: 강의 노트 질문에 맞춘 3단 캐시.

노트는 만든 뒤(또는 사용자가 고친 뒤) 다시 색인하기 전까지 바뀌지 않고, 학생들은 같은 노트에 비슷한 질문을
되풀이한다. 그래서 '색인 버전으로 무효화하는 의미 캐시'가 가장 잘 맞는다.

1. 질문 임베딩 캐시 (메모리 LRU): 같은 질문을 다시 임베딩하지 않는다. CPU 에서 BGE-M3 는 질문 하나에도 수백 ms 걸린다.
2. 검색 결과 캐시 (메모리 LRU): (질문, 범위, 색인 버전) → 고른 근거. LLM 이 실패해 다시 물을 때 검색을 건너뛴다.
3. 의미 답변 캐시 (DB rag_cache): 같은 범위·같은 색인 버전에서 뜻이 거의 같은 질문(코사인 유사도 ≥ 문턱)이면
   LLM 을 부르지 않고 저장해 둔 답을 돌려준다. 근거를 인용한 답만 담는다(보류한 답은 담지 않는다).

색인 버전은 범위에 든 강의마다 (청크 수, 가장 큰 청크 id) 다. 다시 색인하면 청크를 지우고 새로 넣어 id 가 바뀌므로
노트를 고치거나 검색 모델이 바뀌면 그 강의가 든 캐시는 저절로 맞지 않게 된다(지우지 않아도 다시 쓰이지 않는다).
프롬프트(KV) 캐시는 무료 공급자를 그때그때 고르는 라우터 뒤라 쓸 수 없어 넣지 않았다.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from collections import OrderedDict

import numpy as np

from . import db

log = logging.getLogger(__name__)

_lock = threading.Lock()
_table_ready = False


class LRU:
    def __init__(self, size: int):
        self.size = size
        self._d: OrderedDict = OrderedDict()
        self.hits = 0
        self.misses = 0

    def get(self, key):
        with _lock:
            if key in self._d:
                self._d.move_to_end(key)
                self.hits += 1
                return self._d[key]
            self.misses += 1
            return None

    def put(self, key, value) -> None:
        with _lock:
            self._d[key] = value
            self._d.move_to_end(key)
            while len(self._d) > self.size:
                self._d.popitem(last=False)

    def clear(self) -> None:
        with _lock:
            self._d.clear()


embeddings = LRU(512)
retrievals = LRU(256)


def normalize(q: str) -> str:
    """띄어쓰기·문장부호·대소문자 차이는 같은 질문으로 본다"""
    q = q.strip().lower()
    q = re.sub(r"[\s]+", " ", q)
    return re.sub(r"[?？!.。,~…]+$", "", q).strip()


def embed_query(embedder, q: str) -> np.ndarray:
    key = (type(embedder).__name__, normalize(q))
    v = embeddings.get(key)
    if v is None:
        v = embedder.embed([q])[0]
        embeddings.put(key, v)
    return v


def scope_key(course_id: int, lecture_ids) -> str:
    return f"c{course_id}:" + (",".join(str(x) for x in sorted(set(lecture_ids))) if lecture_ids else "all")


def index_version(course_id: int, lecture_ids) -> str:
    """범위에 든 강의들의 색인 지문. 다시 색인하면 바뀐다"""
    with db.conn() as c:
        if lecture_ids:
            rows = c.execute("SELECT lecture_id, count(*), max(id) FROM chunks WHERE lecture_id = ANY(%s) "
                             "GROUP BY lecture_id ORDER BY lecture_id", [list(lecture_ids)]).fetchall()
        else:
            rows = c.execute("SELECT lecture_id, count(*), max(id) FROM chunks WHERE course_id = %s "
                             "GROUP BY lecture_id ORDER BY lecture_id", [course_id]).fetchall()
    raw = ";".join(f"{a}:{b}:{m}" for a, b, m in rows)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def _ensure_table() -> None:
    global _table_ready
    if _table_ready:
        return
    with db.conn() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS rag_cache (
                       id         BIGSERIAL PRIMARY KEY,
                       scope      VARCHAR(500) NOT NULL,
                       version    VARCHAR(32)  NOT NULL,
                       embedder   VARCHAR(40)  NOT NULL,
                       question   TEXT         NOT NULL,
                       qvec       vector(1024) NOT NULL,
                       result     JSONB        NOT NULL,
                       uses       INT          NOT NULL DEFAULT 0,
                       created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
                       used_at    TIMESTAMPTZ  NOT NULL DEFAULT now())""")
        c.execute("CREATE INDEX IF NOT EXISTS rag_cache_scope_idx ON rag_cache (scope, version, embedder)")
    _table_ready = True


def lookup(scope: str, version: str, embedder_name: str, q: str, qvec: np.ndarray, threshold: float) -> dict | None:
    """뜻이 같은 질문의 답. 같은 범위·같은 색인 버전·같은 임베딩 모델 안에서만 찾는다"""
    try:
        _ensure_table()
        with db.conn() as c:
            row = c.execute(
                """SELECT id, question, result, 1 - (qvec <=> %s) AS sim FROM rag_cache
                   WHERE scope = %s AND version = %s AND embedder = %s
                   ORDER BY qvec <=> %s LIMIT 1""",
                [qvec.astype(np.float32), scope, version, embedder_name, qvec.astype(np.float32)]).fetchone()
            if not row:
                return None
            cid, cached_q, result, sim = row
            same = normalize(cached_q) == normalize(q)
            if not same and (sim is None or sim < threshold):
                return None
            c.execute("UPDATE rag_cache SET uses = uses + 1, used_at = now() WHERE id = %s", [cid])
        out = dict(result)
        out["cache"] = {"hit": True, "similarity": round(float(sim or 1.0), 4), "question": cached_q}
        return out
    except Exception as e:  # 캐시가 망가져도 질문은 되게 한다
        log.warning("rag cache lookup failed: %s", e)
        return None


def store(scope: str, version: str, embedder_name: str, q: str, qvec: np.ndarray, result: dict, keep: int = 300) -> None:
    if result.get("abstained") or not result.get("citations"):
        return
    try:
        _ensure_table()
        with db.conn() as c:
            c.execute("INSERT INTO rag_cache (scope, version, embedder, question, qvec, result) VALUES (%s,%s,%s,%s,%s,%s)",
                      [scope, version, embedder_name, q, qvec.astype(np.float32), json.dumps(result, ensure_ascii=False)])
            # 지난 버전(고치기 전 노트)의 답과 오래 안 쓴 답은 치운다
            c.execute("DELETE FROM rag_cache WHERE scope = %s AND version <> %s", [scope, version])
            c.execute("""DELETE FROM rag_cache WHERE id IN (
                           SELECT id FROM rag_cache ORDER BY used_at DESC OFFSET %s)""", [keep])
    except Exception as e:
        log.warning("rag cache store failed: %s", e)


def stats() -> dict:
    return {"embeddings": {"hits": embeddings.hits, "misses": embeddings.misses},
            "retrievals": {"hits": retrievals.hits, "misses": retrievals.misses}}
