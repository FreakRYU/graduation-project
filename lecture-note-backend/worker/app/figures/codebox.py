"""Carbon 스타일 코드 박스 (어두운 창, 왼쪽 위 신호등 점 세 개, 구문 강조).

Carbon 은 웹 앱이라 서버에서 직접 부를 API 가 없고, carbon-now-cli 는 코드를 carbon.now.sh 로 보낸다.
강의 내용을 외부로 보내지 않도록 같은 모양을 Pygments 로 직접 그린다.

입력은 JSON 문자열 {"language": "c", "title": "string.c", "code": "..."} 또는 언어 없이 코드만.
"""
from __future__ import annotations

from html import escape

from .base import FigureError

FONT = "'JetBrains Mono', Pretendard, Consolas, monospace"   # 글꼴은 fonts.embed_fonts 가 SVG 에 넣는다
FS = 14.0
LINE_H = 22.0
PAD_X, PAD_TOP, PAD_BOTTOM = 24.0, 52.0, 22.0
MAX_LINES = 16   # 그림이 세로로 길어지지 않게. 반복되는 줄은 한 번만 보이고 나머지는 주석으로 줄인다
BG, FG = "#282c34", "#abb2bf"


def _char_w(ch: str) -> float:
    return FS * (1.0 if ord(ch) >= 0x1100 else 0.6)


def _line_w(s: str) -> float:
    return sum(_char_w(c) for c in s)


def render_code(source: str) -> str:
    from pygments.lexers import TextLexer, get_lexer_by_name, guess_lexer
    from pygments.styles import get_style_by_name
    from pygments.util import ClassNotFound

    from ..llm import parse_json

    try:
        spec = parse_json(source)   # 앞뒤 설명문·코드 블록이 붙어 와도 JSON 을 꺼낸다
        if not isinstance(spec, dict) or "code" not in spec:
            raise ValueError
    except ValueError:
        spec = {"code": source}
    code = (spec.get("code") or "").replace("\t", "    ").rstrip()
    if not code.strip():
        raise FigureError("code 가 비어 있음")
    lines = code.split("\n")
    if len(lines) > MAX_LINES:
        raise FigureError(f"코드가 {len(lines)}줄이라 너무 김. 핵심 {MAX_LINES}줄 이내로 줄인다")
    try:
        lexer = get_lexer_by_name(spec.get("language") or "")
    except ClassNotFound:
        try:
            lexer = guess_lexer(code)
        except ClassNotFound:
            lexer = TextLexer()
    style = get_style_by_name("one-dark")

    def color(tok) -> str:
        while tok not in style.styles and tok.parent:
            tok = tok.parent
        s = style.style_for_token(tok)
        return "#" + s["color"] if s.get("color") else FG

    rows: list[list[tuple[str, str]]] = [[]]
    for tok, val in lexer.get_tokens(code):
        for i, part in enumerate(val.split("\n")):
            if i:
                rows.append([])
            if part:
                rows[-1].append((color(tok), part))
    rows = rows[:len(lines)]

    width = max(360.0, max(_line_w("".join(p for _, p in r)) for r in rows) + PAD_X * 2)
    height = PAD_TOP + LINE_H * len(rows) + PAD_BOTTOM
    title = (spec.get("title") or "").strip()[:60]
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {height:.0f}" '
           f'width="{width:.0f}" height="{height:.0f}">',
           f'<rect x="0" y="0" width="{width:.0f}" height="{height:.0f}" rx="10" fill="{BG}"/>']
    for i, c in enumerate(("#ff5f56", "#ffbd2e", "#27c93f")):
        out.append(f'<circle cx="{22 + i * 20}" cy="22" r="6" fill="{c}"/>')
    if title:
        out.append(f'<text x="{width / 2:.0f}" y="27" text-anchor="middle" font-family="{FONT}" '
                   f'font-size="12" fill="#7f848e">{escape(title)}</text>')
    for n, row in enumerate(rows):
        y = PAD_TOP + LINE_H * n + FS
        spans = "".join(f'<tspan fill="{c}">{escape(p)}</tspan>' for c, p in row)
        out.append(f'<text x="{PAD_X:.0f}" y="{y:.0f}" font-family="{FONT}" font-size="{FS:.0f}" '
                   f'xml:space="preserve" fill="{FG}">{spans}</text>')
    out.append("</svg>")
    return "".join(out)
