"""Docker 없이 개발용 PostgreSQL(+pgvector)을 띄운다. (pip install pgserver)

    python scripts/dev_postgres.py          # 종료할 때까지 실행

lecturenote 사용자·DB 를 만들고 접속 URI 를 출력한다. 데이터는 ../data/pg 에 남는다.
"""
import time
from pathlib import Path

import pgserver

DATA = Path(__file__).resolve().parents[2] / "data" / "pg"
DATA.mkdir(parents=True, exist_ok=True)
srv = pgserver.get_server(DATA, cleanup_mode=None)
print("admin uri:", srv.get_uri(), flush=True)

exists = srv.psql("SELECT 1 FROM pg_roles WHERE rolname='lecturenote';")
if "1 row" not in exists:
    print(srv.psql("CREATE ROLE lecturenote LOGIN SUPERUSER PASSWORD 'lecturenote';"))
if "1 row" not in srv.psql("SELECT 1 FROM pg_database WHERE datname='lecturenote';"):
    print(srv.psql("CREATE DATABASE lecturenote OWNER lecturenote;"))
print(srv.psql("SELECT name, default_version FROM pg_available_extensions WHERE name='vector';"), flush=True)
print("READY", srv.get_uri("lecturenote"), flush=True)
while True:
    time.sleep(3600)
