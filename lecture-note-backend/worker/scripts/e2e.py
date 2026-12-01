"""서버 API 를 처음부터 끝까지 호출해 보는 E2E 점검.

    python scripts/e2e.py <audio> [<slides.pdf>] [--server http://localhost:8080] [--question "..."]

회원가입 → 과목 생성 → 회차 업로드(자동으로 노트 생성 시작) → 작업 상태 폴링 → 노트·전사 조회 → 질의응답
"""
import argparse
import sys
import time
import uuid
from pathlib import Path

import httpx


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("pdf", nargs="?")
    ap.add_argument("--server", default="http://localhost:8080")
    ap.add_argument("--course", default="신호및시스템")
    ap.add_argument("--title", default="오리엔테이션")
    ap.add_argument("--question", default="온라인 분반은 왜 열었나요?")
    ap.add_argument("--options", default="", help='예: noteMode=single')
    args = ap.parse_args()

    c = httpx.Client(base_url=args.server, timeout=120)
    email = f"e2e-{uuid.uuid4().hex[:8]}@example.com"
    tok = c.post("/api/auth/signup", json={"email": email, "password": "password123", "displayName": "E2E"})
    tok.raise_for_status()
    c.headers["Authorization"] = f"Bearer {tok.json()['accessToken']}"
    print("signup ok:", email)

    course = c.post("/api/courses", json={"title": args.course}).json()
    print("course:", course)

    files = {"audio": (Path(args.audio).name, open(args.audio, "rb"))}
    if args.pdf:
        files["pdf"] = (Path(args.pdf).name, open(args.pdf, "rb"), "application/pdf")
    # 작업 옵션(예: noteMode=single)이 있으면 업로드 때 자동 시작을 끄고 옵션을 붙여 작업을 따로 시작한다
    options = dict(kv.split("=", 1) for kv in args.options.split(",") if kv)
    data = {"sessionNo": "1", "title": args.title, "autoStart": "false" if options else "true"}
    r = c.post(f"/api/courses/{course['id']}/lectures", data=data, files=files)
    r.raise_for_status()
    lecture = r.json()
    if options:
        r = c.post(f"/api/lectures/{lecture['id']}/jobs", json=options)
        r.raise_for_status()
        job = r.json()
        print("job options:", options)
    else:
        job = lecture["latestJob"]
    print("lecture:", lecture["id"], lecture["status"], "job:", job["id"], job["status"])

    t0 = time.time()
    last = None
    while True:
        job = c.get(f"/api/jobs/{job['id']}").json()
        cur = (job["status"], job["stage"], round(job["progress"], 2))
        if cur != last:
            print(f"  [{time.time() - t0:5.0f}s] {cur[0]:8s} {cur[1] or '-':10s} {cur[2]:.2f}  {job.get('message') or ''}")
            last = cur
        if job["status"] in ("DONE", "FAILED"):
            break
        time.sleep(1.5)
    if job["status"] != "DONE":
        return 1

    note = c.get(f"/api/lectures/{lecture['id']}/note").json()
    tr = c.get(f"/api/lectures/{lecture['id']}/transcript").json()
    print(f"transcript lines: {len(tr)}  first: {tr[0]}")
    print(f"sections: {[(s['ord'], s['title'], s['startSec'], s['endSec'], s['pages'], bool(s['svg'])) for s in note['sections']]}")
    print("----- full note (앞부분) -----")
    print(note["fullMd"][:1500])
    print("------------------------------")

    ans = c.post(f"/api/courses/{course['id']}/ask", json={"question": args.question}).json()
    print("ask:", ans.get("answer"), "| abstained:", ans.get("abstained"))
    for cit in ans.get("citations", []):
        print("  cite:", cit["ref"], cit["label"], "|", cit["quote"][:80].replace("\n", " "))
    return 0


if __name__ == "__main__":
    sys.exit(main())
