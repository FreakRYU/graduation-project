"""워커가 새로 켜질 때 이전 워커가 남긴 '진행 중' 작업을 서버에 정리하게 하는 부분."""
import json

import httpx
import pytest

from app import jobs
from app.jobs import JobQueue, JobRequest, release_orphans


def _req(i: int) -> JobRequest:
    return JobRequest(jobId=i, lectureId=1, courseId=1, sessionNo=1, title="t", audioPath="a")


class _S:
    server_url = "http://server/"
    internal_token = "tok"


def test_known_ids_lists_current_then_waiting():
    q = JobQueue()
    q.q.put_nowait(_req(7))
    q.q.put_nowait(_req(8))
    q.current = _req(5)
    assert q.known_ids() == [5, 7, 8]


@pytest.mark.asyncio
async def test_release_orphans_retries_until_server_answers(monkeypatch):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        if len(seen) == 1:
            raise httpx.ConnectError("server not up yet")
        return httpx.Response(200, json={"failed": 2})

    transport = httpx.MockTransport(handler)
    real = httpx.AsyncClient
    monkeypatch.setattr(jobs.httpx, "AsyncClient", lambda **kw: real(transport=transport, **kw))
    q = JobQueue()
    q.current = _req(3)
    n = await release_orphans(q, _S(), tries=3, wait=0)
    assert n == 2
    assert len(seen) == 2
    assert str(seen[-1].url) == "http://server/internal/jobs/abandon"
    assert seen[-1].headers["X-Internal-Token"] == "tok"
    assert json.loads(seen[-1].read()) == {"keep": [3]}


@pytest.mark.asyncio
async def test_release_orphans_stops_on_refusal(monkeypatch):
    calls = []
    transport = httpx.MockTransport(lambda r: calls.append(r) or httpx.Response(401))
    real = httpx.AsyncClient
    monkeypatch.setattr(jobs.httpx, "AsyncClient", lambda **kw: real(transport=transport, **kw))
    assert await release_orphans(JobQueue(), _S(), tries=5, wait=0) is None
    assert len(calls) == 1
