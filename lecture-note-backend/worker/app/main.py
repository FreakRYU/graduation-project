"""FastAPI AI 워커.

    uvicorn app.main:app --port 8000

서버(Spring)만 호출하는 내부 API 이므로 모든 엔드포인트에 X-Internal-Token 을 요구한다 (/health 제외).
Chainlit 챗 UI 는 나중에 이 앱의 하위 앱으로 마운트한다 (chainlit.utils.mount_chainlit).
"""
from __future__ import annotations

import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from dataclasses import asdict

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from . import db, models, rag
from .config import get_settings
from .embed import get_embedder, get_reranker
from .jobs import JobQueue, JobRequest, release_orphans
from .llm import LLMError, get_llm

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
queue = JobQueue()


@asynccontextmanager
async def lifespan(app: FastAPI):
    queue.start()
    cleanup = asyncio.create_task(release_orphans(queue))
    yield
    cleanup.cancel()
    await queue.stop()
    db.close()


app = FastAPI(title="Lecture Note AI Worker", lifespan=lifespan)


def require_token(x_internal_token: str | None = Header(default=None)):
    if not x_internal_token or not hmac.compare_digest(x_internal_token, get_settings().internal_token):
        raise HTTPException(status_code=401, detail="invalid internal token")


class JobIn(BaseModel):
    jobId: int
    lectureId: int
    courseId: int
    sessionNo: int
    title: str
    audioPath: str
    pdfPath: str | None = None
    options: dict = Field(default_factory=dict)


class AskIn(BaseModel):
    courseId: int
    question: str = Field(min_length=1, max_length=2000)
    lectureIds: list[int] | None = None
    topK: int | None = Field(default=None, ge=1, le=20)
    allowExternalLlm: bool = True


class IndexSection(BaseModel):
    title: str = Field(max_length=300)
    startSec: float
    endSec: float
    pages: list[int] = Field(default_factory=list)
    markdown: str


class IndexIn(BaseModel):
    courseId: int
    lectureId: int
    sessionNo: int
    sections: list[IndexSection] | None = None  # 사용자가 고친 노트. 없으면 DB 의 원래 노트


@app.get("/health")
def health():
    s = get_settings()
    db_ok = True
    try:
        with db.conn() as c:
            c.execute("SELECT 1")
    except Exception:
        db_ok = False
    return {"status": "ok" if db_ok else "degraded", "db": db_ok, "stt": s.stt_provider,
            "whisperModel": models.whisper_source(s), "embedder": s.embedder, "reranker": s.reranker,
            "models": models.describe(s),
            "llm": get_llm().describe(),
            "queue": {"waiting": queue.q.qsize(), "current": queue.current.jobId if queue.current else None}}


@app.post("/jobs", status_code=202, dependencies=[Depends(require_token)])
async def submit_job(job: JobIn):
    pos = await queue.submit(JobRequest(**job.model_dump()))
    return {"accepted": True, "jobId": job.jobId, "queuePosition": pos}


@app.post("/rag/index", dependencies=[Depends(require_token)])
async def rag_index(q: IndexIn):
    sections = None if q.sections is None else [
        {"title": x.title, "start_sec": x.startSec, "end_sec": x.endSec, "pages": x.pages, "markdown": x.markdown}
        for x in q.sections]
    n = await asyncio.to_thread(rag.reindex_lecture, q.courseId, q.lectureId, q.sessionNo, sections, get_embedder(),
                                get_settings().chunk_chars)
    return {"chunks": n}


@app.post("/rag/search", dependencies=[Depends(require_token)])
async def rag_search(q: AskIn):
    s = get_settings()
    hits = await asyncio.to_thread(rag.search, q.question, q.courseId, q.lectureIds, get_embedder(), get_reranker(),
                                   candidates=s.rag_candidates, top_k=q.topK or s.rag_top_k)
    return {"hits": [{**asdict(h), "citation": h.citation()} for h in hits]}


@app.post("/rag/ask", dependencies=[Depends(require_token)])
async def rag_ask(q: AskIn):
    s = get_settings()
    hits = await asyncio.to_thread(rag.search, q.question, q.courseId, q.lectureIds, get_embedder(), get_reranker(),
                                   candidates=s.rag_candidates, top_k=q.topK or s.rag_top_k)
    try:
        return await rag.answer(q.question, hits, get_llm(), abstain_threshold=s.rerank_abstain_threshold,
                                local_only=not q.allowExternalLlm)
    except LLMError as e:
        raise HTTPException(status_code=503, detail=str(e))
