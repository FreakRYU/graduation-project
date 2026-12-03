from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

RENDER_DIR = Path(__file__).resolve().parents[2] / "render"   # worker/render (Node 렌더러, npm install 필요)


class FigureError(Exception):
    """도구가 그리지 못함. 메시지는 LLM 에 돌려줘 원본을 고치게 한다."""


def run_node(script: str, payload: dict, timeout: float = 60.0) -> str:
    node = os.environ.get("NODE_BINARY") or shutil.which("node")   # 데스크톱 앱은 함께 넣은 node 를 알려 준다
    if not node:
        raise FigureError("node 가 설치되어 있지 않음")
    if not (RENDER_DIR / "node_modules").exists():
        raise FigureError(f"{RENDER_DIR} 에서 npm install 을 먼저 실행해야 함")
    try:
        p = subprocess.run([node, script], cwd=RENDER_DIR, input=json.dumps(payload, ensure_ascii=False),
                           capture_output=True, text=True, encoding="utf-8", timeout=timeout,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired as e:
        raise FigureError(f"{script} 시간 초과") from e
    try:
        out = json.loads(p.stdout or "{}")
    except json.JSONDecodeError as e:
        raise FigureError(f"{script} 출력 해석 실패: {(p.stderr or p.stdout)[-400:]}") from e
    if out.get("error"):
        raise FigureError(out["error"][:1500])
    if not out.get("svg"):
        raise FigureError(f"{script} 가 SVG 를 내지 않음: {p.stderr[-400:]}")
    return out["svg"]


def render_figure(tool: str, source: str) -> str:
    """도구 이름과 그 도구의 원본(문법·코드)을 받아 SVG 문자열을 돌려준다."""
    from .fonts import embed_fonts

    if tool == "infographic":
        # 한국어 어절 단위 줄바꿈은 infographic.mjs 가 인라인 스타일에서 바꾼다
        return embed_fonts(run_node("infographic.mjs", {"source": source}))
    if tool == "penrose":
        return run_node("penrose.mjs", {"substance": source}, timeout=120.0)   # 글자는 MathJax 경로
    if tool == "typst":
        from .typst_fig import render_typst
        return render_typst(source)                                           # 글자는 경로로 들어간다
    if tool == "code":
        from .codebox import render_code
        return embed_fonts(render_code(source), mono=True)
    raise FigureError(f"알 수 없는 도구: {tool}")
