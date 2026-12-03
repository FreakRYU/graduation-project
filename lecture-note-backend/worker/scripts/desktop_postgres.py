"""데스크톱 앱용 내장 PostgreSQL(+pgvector). pgserver 패키지에 든 실행 파일을 쓴다.

    python scripts/desktop_postgres.py --data <폴더> --password <비밀번호>

lecturenote 사용자·DB 를 만들고(이미 있으면 비밀번호만 맞춘다) 한 줄을 출력한다.
    READY {"host": ..., "port": ..., "db": "lecturenote", "user": "lecturenote"}
표준 입력이 닫히면(앱이 꺼지면) Postgres 를 멈추고 끝난다. 데스크톱 앱이 이 프로세스를 띄우고 stdin 을 쥐고 있다.

pgserver 의 파이썬 함수는 쓰지 않는다. 사용자 이름에 한글이나 공백이 있으면 깨지고, 10초 안에 켜지지 않으면 포기한다.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

HOST = "127.0.0.1"
PG = Path(importlib.util.find_spec("pgserver").origin).parent / "pginstall"


def native(p: Path) -> str:
    """영문만 있는 경로로 바꾼다. 경로에 한글이 있으면(한글 사용자 이름) initdb 가 실패한다."""
    s = str(p)
    if sys.platform != "win32" or s.isascii():
        return s
    import ctypes
    buf = ctypes.create_unicode_buffer(1024)
    if ctypes.windll.kernel32.GetShortPathNameW(s, buf, 1024) and buf.value.isascii():
        return buf.value
    # 짧은 이름(8.3)을 꺼 둔 드라이브: 영문 폴더에 연결(junction)을 만든다
    import _winapi
    link = Path(os.environ.get("ProgramData", "C:/ProgramData")) / f"dasi-{hashlib.sha256(s.encode()).hexdigest()[:16]}"
    if not link.exists():
        _winapi.CreateJunction(s, str(link))
    if not os.path.samefile(link, p):
        raise RuntimeError(f"{link} does not point to {s}")
    return str(link)


BIN_DIR = os.path.join(native(PG), "bin")


def run(exe: str, *args: str, sql: str | None = None, check: bool = True) -> tuple[int, str]:
    # pg_ctl 이 띄운 서버가 파이프를 물고 있으면 끝나지 않으므로 출력은 파일로 받는다
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as inp:
        inp.write((sql or "").encode())
        inp.seek(0)
        r = subprocess.run([os.path.join(BIN_DIR, exe), *args], stdin=inp, stdout=out, stderr=subprocess.STDOUT,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        out.seek(0)
        text = out.read().decode("utf-8", "replace").strip()
    if check and r.returncode:
        raise RuntimeError(f"{exe} failed ({r.returncode}): {text[-1500:]}")
    return r.returncode, text


def free_port() -> int:
    with socket.socket() as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--password", required=True)
    a = ap.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9]{16,128}", a.password):
        sys.exit("password must be 16+ alphanumeric characters")

    path = Path(a.data).resolve()
    path.mkdir(parents=True, exist_ok=True)
    data = native(path)
    if not (path / "PG_VERSION").exists():
        run("initdb", "-D", data, "--auth=trust", "--encoding=UTF8", "--locale=C", "-U", "postgres")
    elif run("pg_ctl", "-D", data, "status", check=False)[0] == 0:
        # 앱이 강제로 꺼져 남은 서버. 멈추고 새로 켠다
        run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop", check=False)

    port = free_port()
    try:
        run("pg_ctl", "-D", data, "-w", "-t", "80", "-l", data + "/log", "-o", f"-h {HOST} -p {port}", "start")

        def psql(sql: str) -> str:
            return run("psql", "-h", HOST, "-p", str(port), "-U", "postgres", "-d", "postgres", "-XAtq",
                       "-v", "ON_ERROR_STOP=1", sql=sql)[1]

        exists = psql("SELECT 1 FROM pg_roles WHERE rolname='lecturenote';") == "1"
        psql(f"{'ALTER' if exists else 'CREATE'} ROLE lecturenote LOGIN SUPERUSER PASSWORD '{a.password}';")
        if psql("SELECT 1 FROM pg_database WHERE datname='lecturenote';") != "1":
            psql("CREATE DATABASE lecturenote OWNER lecturenote;")
        print("READY " + json.dumps({"host": HOST, "port": port, "db": "lecturenote", "user": "lecturenote"}), flush=True)
        # 앱이 stdin 을 닫을 때까지 기다린다
        for _ in sys.stdin:
            pass
    finally:
        run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop", check=False)


if __name__ == "__main__":
    main()
