"""Typst + CeTZ / fletcher 로 그린다. LLM 은 머리말 아래 본문만 쓴다.

typst 파이썬 패키지가 컴파일러를 내장하고 있어 따로 설치할 것이 없다. 첫 실행 때 패키지(@preview/cetz,
@preview/fletcher)를 내려받아 캐시한다. 글자는 경로로 바뀌어 SVG 에 들어가므로 보는 쪽 글꼴과 상관없다.
"""
from __future__ import annotations

import re

from .base import FigureError

HEADER = """#import "@preview/cetz:0.4.2"
#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge
#set page(width: auto, height: auto, margin: 14pt, fill: white)
#set text(font: ("Pretendard", "Malgun Gothic"), size: 11pt)
"""

_LATEX_SYM = re.compile(
    r"\\(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega"
    r"|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|infty|cdot|times|sum|int|partial|nabla|approx|leq|geq|neq)\b")
_FORBIDDEN =re.compile(r"#(import|include)\b|\bread\s*\(|\bjson\s*\(|\bcsv\s*\(|\bimage\s*\(|\bplugin\s*\(")


_BLOCK_START = re.compile(r"^#(diagram|cetz\.canvas|fletcher\.diagram)\s*\(", re.M)


def _figure_blocks(body: str) -> str:
    """LLM 이 노트 본문(마크다운)까지 다시 써 오면 #diagram(...) / #cetz.canvas(...) 블록만 꺼낸다."""
    if not _BLOCK_START.search(body) or not re.search(r"^(#{1,3} |- \*\*)", body, re.M):
        return body
    lets = re.findall(r"^#let .*$", body, re.M)
    blocks = []
    for m in _BLOCK_START.finditer(body):
        depth, i = 0, m.end() - 1
        while i < len(body):
            depth += {"(": 1, ")": -1}.get(body[i], 0)
            if depth == 0:
                break
            i += 1
        blocks.append(body[m.start():i + 1])
    return "\n".join(lets + blocks)


def render_typst(body: str) -> str:
    body = re.sub(r"^```\w*\n?|```\s*$", "", body.strip(), flags=re.M).strip()
    body = _figure_blocks(body)
    body = re.sub(r"^#set text\(font:.*$", "", body, flags=re.M)   # 글꼴은 머리말의 Pretendard 로 고정
    # 머리말에서 패키지를 이미 불러온다. 파일 읽기·추가 패키지는 막는다
    body = re.sub(r"^#import .*$|^#set page.*$", "", body, flags=re.M).strip()
    # LaTeX 버릇: $\omega$ 는 Typst 에서 '\o'+'mega' 로 읽혀 'unknown variable: mega' 가 된다
    body = _LATEX_SYM.sub(lambda m: m.group(1) + " ", body)
    if _FORBIDDEN.search(body):
        raise FigureError("파일 읽기·이미지·추가 import 는 쓸 수 없음. cetz 와 fletcher 만 쓴다")
    import typst

    try:
        from .fonts import pretendard_dir

        svg = typst.compile((HEADER + body).encode("utf-8"), format="svg",
                            font_paths=[str(pretendard_dir())]).decode("utf-8")
    except Exception as e:  # typst.TypstError 등
        msg = str(e)
        if "resolve coordinate" in msg:
            msg += " (CeTZ 좌표에 cm·pt 같은 단위를 붙였다. 좌표는 (2, 1) 처럼 숫자만 쓴다)"
        elif re.search(r"unknown variable: (pi|e|tau|sin|cos|sqrt)\b", msg):
            msg += " (좌표 계산 같은 코드 안에서는 calc.pi, calc.sin(x), calc.sqrt(x) 를 쓴다. pi·sin 은 $...$ 수식 안에서만 쓸 수 있다)"
        elif "unknown variable" in msg:
            msg += " (수식 안에서 붙여 쓴 글자는 한 변수로 읽힌다. 2 pi f 처럼 띄어 쓰거나 단어는 \"Hz\" 처럼 따옴표로 감싼다)"
        # 머리말 줄 수만큼 줄 번호가 밀린다
        raise FigureError(f"Typst 컴파일 오류 (본문은 머리말 {HEADER.count(chr(10))}줄 다음부터): {msg[:1200]}") from e
    _check_size(svg)
    return svg


MAX_W_PT = 680   # 노트 폭 720px ≈ 540pt. 680pt 를 넘으면 줄였을 때 11pt 글자가 9px 아래로 작아진다


def _check_size(svg: str) -> None:
    """AntV 쪽과 같은 기준: 노트 폭에 맞춰 줄였을 때 글자가 읽히고, 세로로 길지 않아야 한다."""
    w = re.search(r'<svg[^>]*\swidth="([\d.]+)pt"', svg)
    h = re.search(r'<svg[^>]*\sheight="([\d.]+)pt"', svg)
    if not (w and h):
        return
    w, h = float(w.group(1)), float(h.group(1))
    if w > MAX_W_PT:
        raise FigureError(f"그림 폭이 {w:.0f}pt 라 노트 폭으로 줄이면 글자가 너무 작다. 한 줄의 노드를 4개 이하로 줄이거나 "
                          f"두 줄로 나눈다(0행에 앞 단계, 1행에 뒤 단계를 오른쪽에서 왼쪽으로). 노드 글자도 짧게")
    if h * min(1.0, 540 / w) * 1.333 > 560 and h > w * 0.95:
        raise FigureError(f"그림이 {w:.0f}x{h:.0f}pt 로 세로로 길다. 노드를 왼쪽에서 오른쪽으로 놓아 가로로 뻗게 한다")
