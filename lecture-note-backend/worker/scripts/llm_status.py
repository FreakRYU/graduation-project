"""LLM 게이트웨이(freellmapi) 상태: 어느 공급자가 호출 한도에 걸렸는지, 언제 풀리는지, 남은 일일 한도.

    python scripts/llm_status.py            # 한 번 출력
    python scripts/llm_status.py --watch 60 # 60초마다 다시 출력 (Ctrl+C 로 끝)

freellmapi 의 /v1/providers, /v1/quota-forecast 를 워커와 같은 통합 키(FREELLMAPI_KEY)로 읽는다. 키 값은 출력하지 않는다.
요청별 오류·지연·모델별 사용량 같은 자세한 기록은 freellmapi 대시보드(http://localhost:3001, 로그인 필요)의 Analytics·Logs 에 있다.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx  # noqa: E402

import app.config  # noqa: E402,F401  (.env 를 환경변수로 올린다)

KST = timezone(timedelta(hours=9))
STATUS_KO = {"healthy": "정상", "rate_limited": "한도 초과", "invalid": "키 오류", "unknown": "확인 전"}


def _when(iso: str | None, now: datetime) -> str:
    if not iso:
        return ""
    t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    left = t - now
    if left.total_seconds() <= 0:
        return f"{t.astimezone(KST):%m-%d %H:%M} (지남, 다음 요청 때 풀림)"
    h, rem = divmod(int(left.total_seconds()), 3600)
    return f"{t.astimezone(KST):%m-%d %H:%M} 에 풀림 ({h}시간 {rem // 60}분 뒤)" if h else \
        f"{t.astimezone(KST):%m-%d %H:%M} 에 풀림 ({rem // 60}분 뒤)"


def fetch() -> tuple[dict, dict]:
    base = os.environ.get("FREELLMAPI_BASE", "http://localhost:3001/v1").rstrip("/")
    key = os.environ.get("FREELLMAPI_KEY")
    if not key:
        raise SystemExit("FREELLMAPI_KEY 가 설정되어 있지 않음 (worker/.env)")
    h = {"Authorization": f"Bearer {key}"}
    with httpx.Client(timeout=10) as c:
        return c.get(f"{base}/providers", headers=h).json(), c.get(f"{base}/quota-forecast", headers=h).json()


def report() -> str:
    try:
        prov, quota = fetch()
    except httpx.HTTPError as e:
        return f"freellmapi 에 연결할 수 없음: {e}"
    now = datetime.now(timezone.utc)
    c = prov.get("counts", {})
    out = [f"[{now.astimezone(KST):%Y-%m-%d %H:%M:%S} KST] 공급자 {len(prov.get('providers', []))}곳: "
           + ", ".join(f"{STATUS_KO.get(k, k)} {v}" for k, v in c.items() if v)]
    rows = sorted(prov.get("providers", []), key=lambda p: (p["status"] == "healthy", p["name"]))
    width = max((len(p["name"]) for p in rows), default=10)
    for p in rows:
        extra = _when(p.get("resume_at"), now)
        if p.get("requests_remaining_pct") is not None and p["status"] != "healthy":
            extra += f", 남은 요청 {p['requests_remaining_pct']}%"
        out.append(f"  {p['name']:<{width}}  {STATUS_KO.get(p['status'], p['status']):<6} 키 {p.get('keys', 0)}개  {extra}".rstrip())
    pools = quota.get("pools") or []
    if pools:
        out.append("일일 한도(추적되는 것만):")
        for q in pools:
            warn = "  ⚠ 거의 바닥" if q.get("low_balance") else ""
            reset = f", {q['seconds_until_reset'] // 60}분 뒤 초기화" if q.get("seconds_until_reset") else ""
            out.append(f"  {q['platform']:<{width}}  {q['remaining']}/{q['limit']} 남음 ({q['remaining_pct']}%){reset}{warn}")
    if not c.get("healthy"):
        out.append("→ 쓸 수 있는 공급자가 없다. 가장 이른 '풀림' 시각 뒤에 다시 돌린다.")
    elif c.get("rate_limited"):
        out.append("→ 남은 정상 공급자로 돌아가지만, smart 등급 모델이 없으면 model_not_found 로 실패할 수 있다.")
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--watch", type=int, metavar="초", help="이 간격(초)마다 다시 출력")
    a = ap.parse_args()
    if not a.watch:
        print(report())
        return 0
    try:
        while True:
            print(report(), end="\n\n", flush=True)
            time.sleep(a.watch)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
