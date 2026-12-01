"""그림에 글꼴을 넣는다.

SVG 가 글꼴 이름만 가리키면 보는 PC 에 그 글꼴이 없을 때 기본 글꼴로 바뀌어 모양이 망가지고 줄바꿈 위치도 달라진다.
그림에 실제로 쓰인 글자만 남긴 부분 글꼴(woff2)을 SVG 안 @font-face 로 넣어 어디서 보든 같게 한다.
글꼴: Pretendard(본문, SIL OFL), JetBrains Mono(코드, SIL OFL). worker/render 에서 npm install 로 받는다.
"""
from __future__ import annotations

import base64
import io
import re
import xml.etree.ElementTree as ET
from functools import lru_cache
from pathlib import Path

from .base import RENDER_DIR

NM = RENDER_DIR / "node_modules"
PRETENDARD = {400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold"}


def pretendard_path(weight: int) -> Path:
    return NM / "pretendard" / "dist" / "public" / "static" / f"Pretendard-{PRETENDARD[weight]}.otf"


def pretendard_dir() -> Path:
    return NM / "pretendard" / "dist" / "public" / "static"


def jetbrains_path(weight: int) -> Path:
    return NM / "@fontsource" / "jetbrains-mono" / "files" / f"jetbrains-mono-latin-{weight}-normal.woff2"


@lru_cache(maxsize=16)
def _load(path: str) -> bytes:
    return Path(path).read_bytes()


def _subset_woff2(path: Path, text: str) -> str | None:
    from fontTools import subset
    from fontTools.ttLib import TTFont

    if not path.exists():
        return None
    font = TTFont(io.BytesIO(_load(str(path))))
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = []
    opts.notdef_outline = True
    s = subset.Subsetter(opts)
    s.populate(text=text + " ")
    s.subset(font)
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    return base64.b64encode(buf.getvalue()).decode()


def _text_of(svg: str) -> str:
    try:
        return "".join(ET.fromstring(svg).itertext())
    except ET.ParseError:
        return re.sub(r"<[^>]+>", "", svg)


def _weights(svg: str) -> set[int]:
    out = {400}
    for v in re.findall(r"font-weight\s*[:=]\s*[\"']?\s*(\w+)", svg):
        w = 700 if v == "bold" else 400 if v in ("normal", "regular") else int(v) if v.isdigit() else 400
        out.add(min(PRETENDARD, key=lambda k: abs(k - w)))
    return out


def embed_fonts(svg: str, *, mono: bool = False, extra_css: str = "") -> str:
    """svg 안에 쓰인 글자로 부분 글꼴을 만들어 <style> 로 넣는다."""
    text = "".join(sorted(set(_text_of(svg))))
    faces = []
    for w in sorted(_weights(svg)):
        data = _subset_woff2(pretendard_path(w), text)
        if data:
            faces.append(f"@font-face{{font-family:'Pretendard';font-weight:{w};"
                         f"src:url(data:font/woff2;base64,{data}) format('woff2')}}")
    if mono:
        data = _subset_woff2(jetbrains_path(400), text)
        if data:
            faces.append("@font-face{font-family:'JetBrains Mono';font-weight:400;"
                         f"src:url(data:font/woff2;base64,{data}) format('woff2')}}")
    style = "<defs><style>" + "".join(faces) + extra_css + "</style></defs>"
    return re.sub(r"(<svg\b[^>]*>)", lambda m: m.group(1) + style, svg, count=1)
