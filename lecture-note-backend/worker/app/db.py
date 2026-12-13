"""PostgreSQL 접근. 스키마는 Spring(Flyway)이 만든다.

Windows 기본 이벤트 루프(Proactor)에서는 psycopg 비동기 연결을 쓸 수 없으므로
동기 커넥션 풀을 쓰고, 비동기 코드에서는 asyncio.to_thread 로 감싸 호출한다.
"""
from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import numpy as np
import psycopg
from pgvector.psycopg import register_vector
from psycopg_pool import ConnectionPool

from .config import get_settings

_pool: ConnectionPool | None = None


def _configure(conn: psycopg.Connection) -> None:
    register_vector(conn)


def pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(get_settings().database_url, min_size=1, max_size=8,
                               configure=_configure, open=True,
                               # localhost 가 IPv6(::1)로 먼저 풀리면 Docker 포트에서 멈출 수 있어 시간 제한을 둔다
                               kwargs={"connect_timeout": 5})
    return _pool


def close() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def conn() -> Iterator[psycopg.Connection]:
    with pool().connection() as c:
        yield c


# ---------- 산출물 쓰기 (회차 단위로 지우고 다시 쓴다) ----------

def save_transcript(lecture_id: int, lines: list[dict]) -> None:
    with conn() as c, c.transaction():
        c.execute("DELETE FROM transcript_lines WHERE lecture_id = %s", (lecture_id,))
        with c.cursor() as cur:
            cur.executemany(
                "INSERT INTO transcript_lines (lecture_id, line_no, start_sec, end_sec, text) VALUES (%s,%s,%s,%s,%s)",
                [(lecture_id, l["line_no"], l["start"], l["end"], l["text"]) for l in lines])


def save_pages(lecture_id: int, pages: list[dict]) -> None:
    with conn() as c, c.transaction():
        c.execute("DELETE FROM pdf_pages WHERE lecture_id = %s", (lecture_id,))
        with c.cursor() as cur:
            cur.executemany(
                "INSERT INTO pdf_pages (lecture_id, page_no, text, source) VALUES (%s,%s,%s,%s)",
                [(lecture_id, p["page_no"], p["text"], p["source"]) for p in pages])


def save_note(lecture_id: int, sections: list[dict], summary_md: str, full_md: str, meta: dict) -> None:
    from psycopg.types.json import Jsonb

    with conn() as c, c.transaction():
        c.execute("DELETE FROM note_sections WHERE lecture_id = %s", (lecture_id,))
        with c.cursor() as cur:
            cur.executemany(
                """INSERT INTO note_sections (lecture_id, ord, title, start_line, end_line, start_sec, end_sec,
                                              pages, slides, markdown, svg)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(lecture_id, s["ord"], s["title"][:300], s["start_line"], s["end_line"], s["start_sec"],
                  s["end_sec"], s["pages"], Jsonb(s.get("slides") or []), s["markdown"], s.get("svg"))
                 for s in sections])
        c.execute(
            """INSERT INTO lecture_notes (lecture_id, summary_md, full_md, meta, updated_at)
               VALUES (%s,%s,%s,%s, now())
               ON CONFLICT (lecture_id) DO UPDATE
               SET summary_md = EXCLUDED.summary_md, full_md = EXCLUDED.full_md,
                   meta = EXCLUDED.meta, updated_at = now()""",
            (lecture_id, summary_md, full_md, Jsonb(meta)))


def load_sections(lecture_id: int) -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT title, start_sec, end_sec, pages, markdown FROM note_sections "
                         "WHERE lecture_id = %s ORDER BY ord", (lecture_id,)).fetchall()
    return [dict(zip(("title", "start_sec", "end_sec", "pages", "markdown"), r)) for r in rows]


def load_pages(lecture_id: int) -> list[dict]:
    with conn() as c:
        rows = c.execute("SELECT page_no, text FROM pdf_pages WHERE lecture_id = %s ORDER BY page_no",
                         (lecture_id,)).fetchall()
    return [{"page_no": r[0], "text": r[1]} for r in rows]


def save_chunks(lecture_id: int, chunks: list[dict], embeddings: np.ndarray) -> None:
    with conn() as c, c.transaction():
        c.execute("DELETE FROM chunks WHERE lecture_id = %s", (lecture_id,))
        with c.cursor() as cur:
            cur.executemany(
                """INSERT INTO chunks (course_id, lecture_id, session_no, kind, start_sec, end_sec, page_no,
                                       title, content, tokens, embedding)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                [(ch["course_id"], lecture_id, ch["session_no"], ch["kind"], ch.get("start_sec"),
                  ch.get("end_sec"), ch.get("page_no"), ch.get("title"), ch["content"], ch["tokens"],
                  embeddings[i].astype(np.float32)) for i, ch in enumerate(chunks)])
