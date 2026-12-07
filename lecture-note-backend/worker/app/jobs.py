"""노트 생성 작업 실행기. 작업은 프로세스 안의 큐에 넣고 한 번에 하나씩 처리한다 (GPU 1장 기준)."""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from . import db, rag
from .config import Settings, get_settings
from .embed import get_embedder
from .llm import LLM, Usage, current_usage, get_llm
from .mapping import map_slides
from .notes.pipeline import NoteContext, NoteOptions, NotePipeline
from .pdf import process_pdf, render_slides
from .stt import make_stt, to_wav16k

log = logging.getLogger(__name__)

# 단계별 전체 진행률 구간 (시작, 끝)
STAGES = {
    "audio": (0.00, 0.03), "pdf": (0.03, 0.06), "stt": (0.06, 0.45), "mapping": (0.45, 0.48),
    "segment": (0.48, 0.55), "sections": (0.55, 0.78), "verify": (0.78, 0.84), "visualize": (0.84, 0.90),
    "merge": (0.90, 0.95), "index": (0.95, 1.00),
}


@dataclass
class JobRequest:
    jobId: int
    lectureId: int
    courseId: int
    sessionNo: int
    title: str
    audioPath: str
    pdfPath: str | None = None
    options: dict = field(default_factory=dict)


class Reporter:
    """서버 PATCH /internal/jobs/{id} 로 진행 상황을 보낸다. 실패해도 작업은 계속한다."""

    def __init__(self, s: Settings, job_id: int, usage: Usage | None = None):
        self.url = f"{s.server_url.rstrip('/')}/internal/jobs/{job_id}"
        self.headers = {"X-Internal-Token": s.internal_token}
        self._last = (0.0, -1.0)
        self.usage = usage
        self._sent_usage = 0

    async def send(self, status: str | None = None, stage: str | None = None, progress: float | None = None,
                   message: str | None = None, *, force: bool = False) -> None:
        now = time.monotonic()
        fresh_models = self.usage is not None and self.usage.version != self._sent_usage
        if not force and not fresh_models and status is None and progress is not None:
            t, p = self._last
            if now - t < 3 and progress - p < 0.02:
                return  # 너무 잦은 보고는 생략
        if progress is not None:
            self._last = (now, progress)
        body = {k: v for k, v in {"status": status, "stage": stage, "progress": progress,
                                  "message": message}.items() if v is not None}
        if fresh_models or (force and self.usage is not None):
            body["models"] = self.usage.as_list()
            self._sent_usage = self.usage.version
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                await c.patch(self.url, json=body, headers=self.headers)
        except httpx.HTTPError as e:
            log.warning("progress report failed: %s", e)


def _course_title(course_id: int) -> str:
    with db.conn() as c:
        row = c.execute("SELECT title FROM courses WHERE id = %s", (course_id,)).fetchone()
    return row[0] if row else ""


async def run_job(req: JobRequest, *, llm: LLM | None = None, settings: Settings | None = None,
                  reporter: Reporter | None = None) -> dict:
    s = settings or get_settings()
    llm = llm or get_llm()
    usage = Usage()
    current_usage.set(usage)  # 이 작업(과 여기서 만든 태스크·스레드)에서 부른 LLM 이 여기에 쌓인다
    rep = reporter or Reporter(s, req.jobId, usage)
    if getattr(rep, "usage", usage) is None:
        rep.usage = usage
    loop = asyncio.get_running_loop()
    opts = req.options or {}
    local_only = not bool(opts.get("allowExternalLlm", True))
    root = Path(s.storage_root)
    work = root / "lectures" / str(req.lectureId) / "work"
    stage_name = "audio"

    def at(stage: str, frac: float) -> float:
        a, b = STAGES[stage]
        return round(a + (b - a) * max(0.0, min(1.0, frac)), 4)

    async def stage(name: str, frac: float = 0.0, message: str | None = None):
        nonlocal stage_name
        forced = name != stage_name
        stage_name = name
        await rep.send(stage=name, progress=at(name, frac), message=message, force=forced)

    def stage_cb(name: str, frac: float):  # 파이프라인(같은 루프) 콜백
        loop.create_task(stage(name, frac))

    t0 = time.perf_counter()
    try:
        await rep.send(status="RUNNING", stage="audio", progress=0.0, force=True)
        course = await asyncio.to_thread(_course_title, req.courseId)

        # 1) 오디오 변환
        wav = await asyncio.to_thread(to_wav16k, root / req.audioPath, work / "audio16k.wav")

        # 2) PDF (전사 전에 해 두면 과목 용어를 hotwords 로 쓸 수 있다)
        await stage("pdf")
        pages: list[dict] = []
        if req.pdfPath:
            pages = await process_pdf(root / req.pdfPath, llm, min_chars=s.vision_min_chars, local_only=local_only)
            await asyncio.to_thread(db.save_pages, req.lectureId, pages)
            # 노트의 시간대별 슬라이드 이미지 (서버가 lectures/{id}/slides/{쪽}.jpg 를 내려준다)
            await asyncio.to_thread(render_slides, root / req.pdfPath, root / "lectures" / str(req.lectureId) / "slides")

        # 3) 전사 (GPU 작업이라 스레드에서)
        await stage("stt")
        pre = work / "transcript.json"  # 미리 받아쓴 글이 있으면 받아쓰기 대신 그것을 쓴다
        stt = make_stt(s, "fake", pre) if pre.exists() else make_stt(s, opts.get("sttProvider"))
        hotwords = f"{course} {req.title}".strip() if s.whisper_use_hotwords else None

        def stt_progress(frac: float):
            asyncio.run_coroutine_threadsafe(stage("stt", frac), loop)

        t_stt = time.perf_counter()
        lines = await asyncio.to_thread(stt.transcribe, wav, hotwords=hotwords, progress=stt_progress)
        stt_sec = time.perf_counter() - t_stt
        if not lines:
            raise RuntimeError("전사 결과가 비어 있습니다 (무음 파일인지 확인)")
        await asyncio.to_thread(db.save_transcript, req.lectureId, lines)

        # 4) 전사–슬라이드 매핑
        await stage("mapping")
        embedder = get_embedder()
        mapping = await asyncio.to_thread(map_slides, lines, pages, embedder, s.mapping_window_sec)

        # 5) 노트 5단계
        figure_mode = opts.get("figureMode", s.figure_mode)
        if figure_mode not in ("slides", "generated", "both", "none"):
            figure_mode = s.figure_mode
        pipe = NotePipeline(llm, NoteOptions(mode=opts.get("noteMode", s.note_mode), min_section_sec=s.segment_min_sec, block_chars=s.segment_block_chars,
                                             concurrency=s.section_concurrency, max_fix_rounds=s.max_fix_rounds,
                                             svg_enabled=s.svg_enabled and not opts.get("skipSvg", False),
                                             figure_mode=figure_mode,
                                             figure_tools=tuple(t.strip() for t in s.figure_tools.split(",") if t.strip()),
                                             figure_icons=s.figure_icons),
                            on_stage=stage_cb)
        ctx = NoteContext(course=course, lecture_title=req.title, session_no=req.sessionNo, lines=lines,
                          pages=pages, mapping=mapping, local_only=local_only)
        result = await pipe.run(ctx)
        meta = {**result.meta, "stt_sec": round(stt_sec, 1), "lines": len(lines),
                "audio_sec": lines[-1]["end"], "pages": len(pages), "figure_mode": figure_mode,
                "mapping": [{"start": m["start"], "page": m["page_no"]} for m in mapping]}
        await asyncio.to_thread(db.save_note, req.lectureId, result.sections, result.summary_md, result.full_md, meta)

        # 6) RAG 색인
        await stage("index")
        chunks = rag.build_chunks(req.courseId, req.sessionNo, result.sections, pages, s.chunk_chars)
        n = await asyncio.to_thread(rag.index_lecture, req.lectureId, chunks, embedder)

        total = time.perf_counter() - t0
        msg = f"sections={len(result.sections)} chunks={n} stt={stt_sec:.0f}s total={total:.0f}s"
        await rep.send(status="DONE", stage="done", progress=1.0, message=msg, force=True)
        log.info("job %s done: %s", req.jobId, msg)
        return {"ok": True, "sections": len(result.sections), "chunks": n, "meta": meta}
    except Exception as e:
        log.exception("job %s failed at %s", req.jobId, stage_name)
        await rep.send(status="FAILED", stage=stage_name, message=f"{type(e).__name__}: {e}"[:2000], force=True)
        return {"ok": False, "stage": stage_name, "error": str(e)}


class JobQueue:
    def __init__(self):
        self.q: asyncio.Queue[JobRequest] = asyncio.Queue()
        self.current: JobRequest | None = None
        self._task: asyncio.Task | None = None

    def start(self):
        self._task = asyncio.create_task(self._loop())

    async def stop(self):
        if self._task:
            self._task.cancel()

    def known_ids(self) -> list[int]:
        """지금 처리 중이거나 줄 선 작업 id"""
        ids = [r.jobId for r in list(self.q._queue)]  # noqa: SLF001 - asyncio.Queue 는 들여다보는 API 가 없다
        if self.current:
            ids.insert(0, self.current.jobId)
        return ids

    async def submit(self, req: JobRequest) -> int:
        await self.q.put(req)
        return self.q.qsize()

    async def _loop(self):
        while True:
            req = await self.q.get()
            self.current = req
            try:
                await run_job(req)
            finally:
                self.current = None
                self.q.task_done()


async def release_orphans(queue: JobQueue, s: Settings | None = None, *, tries: int = 60, wait: float = 5.0) -> int | None:
    """워커가 새로 켜지면 이전 워커가 하던 작업은 메모리와 함께 사라졌다.
    서버에 지금 아는 작업 id 를 알려 나머지 '진행 중' 작업을 실패로 정리하게 한다(다시 하기가 막히지 않게).
    서버가 아직 안 떴으면 잠시 뒤 다시 시도한다."""
    s = s or get_settings()
    url = f"{s.server_url.rstrip('/')}/internal/jobs/abandon"
    for i in range(tries):
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                r = await c.post(url, json={"keep": queue.known_ids()}, headers={"X-Internal-Token": s.internal_token})
            if r.status_code < 400:
                n = r.json().get("failed", 0)
                if n:
                    log.info("이전 워커가 남긴 작업 %s개를 실패로 정리했다", n)
                return n
            if r.status_code in (401, 403, 404):
                log.warning("orphan cleanup refused: HTTP %s", r.status_code)
                return None
        except httpx.HTTPError:
            pass
        await asyncio.sleep(wait)
    return None
