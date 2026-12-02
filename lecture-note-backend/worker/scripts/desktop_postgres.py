"""데스크톱 앱용 내장 PostgreSQL(+pgvector). (pgserver)

    python scripts/desktop_postgres.py --data <폴더> --password <비밀번호>

lecturenote 사용자·DB 를 만들고(이미 있으면 비밀번호만 맞춘다) 한 줄을 출력한다.
    READY {"host": ..., "port": ..., "db": "lecturenote", "user": "lecturenote"}
표준 입력이 닫히면(앱이 꺼지면) Postgres 를 멈추고 끝난다. 데스크톱 앱이 이 프로세스를 띄우고 stdin 을 쥐고 있다.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import pgserver


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--password", required=True)
    a = ap.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9]{16,128}", a.password):
        sys.exit("password must be 16+ alphanumeric characters")

    data = Path(a.data)
    data.mkdir(parents=True, exist_ok=True)
    srv = pgserver.get_server(data, cleanup_mode="stop")
    try:
        if "1 row" not in srv.psql("SELECT 1 FROM pg_roles WHERE rolname='lecturenote';"):
            srv.psql(f"CREATE ROLE lecturenote LOGIN SUPERUSER PASSWORD '{a.password}';")
        else:
            srv.psql(f"ALTER ROLE lecturenote PASSWORD '{a.password}';")
        if "1 row" not in srv.psql("SELECT 1 FROM pg_database WHERE datname='lecturenote';"):
            srv.psql("CREATE DATABASE lecturenote OWNER lecturenote;")
        u = urlparse(srv.get_uri("lecturenote"))
        print("READY " + json.dumps({"host": u.hostname or "127.0.0.1", "port": u.port, "db": "lecturenote",
                                     "user": "lecturenote"}), flush=True)
        # 앱이 stdin 을 닫을 때까지 기다린다
        for _ in sys.stdin:
            pass
    finally:
        srv.cleanup()


if __name__ == "__main__":
    main()
