"""Pretendard 글자 폭 표를 measury(AntV Infographic 의 서버 측 글자 폭 계산기) 형식으로 만든다.

AntV 는 Node 에서 글자 폭을 이 표로 계산해 상자 크기와 줄바꿈을 정한다. 표시 글꼴과 다른 글꼴로 재면
상자가 좁아 글자가 쓸데없이 줄바꿈되므로, 실제로 그림에 넣는 Pretendard 로 잰다.

    ../.venv/Scripts/python make_font_metrics.py      (render 폴더에서, npm install 뒤 한 번)
"""
import json
from pathlib import Path

from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
SRC = HERE / "node_modules" / "pretendard" / "dist" / "public" / "static"
OUT = HERE / "fonts"

for name, weight in (("Regular", 400), ("SemiBold", 600), ("Bold", 700)):
    f = TTFont(SRC / f"Pretendard-{name}.otf")
    cmap, hmtx = f.getBestCmap(), f["hmtx"].metrics
    hhea, upem = f["hhea"], f["head"].unitsPerEm
    glyphs = {chr(cp): hmtx[g][0] for cp, g in cmap.items() if cp >= 0x20 and g in hmtx}
    glyphs.update({"\t": glyphs[" "], "\n": glyphs[" "], "\r": glyphs[" "]})
    data = {"fontFamily": "Pretendard", "fontWeight": weight, "fontStyle": "normal", "unitsPerEm": upem,
            "metrics": {"ascender": hhea.ascent, "descender": hhea.descent, "lineGap": hhea.lineGap},
            "glyphs": glyphs}
    OUT.mkdir(exist_ok=True)
    (OUT / f"pretendard-{weight}.mjs").write_text(
        f"// 자동 생성: make_font_metrics.py (Pretendard {name}, SIL OFL)\nexport default "
        + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(name, len(glyphs), "glyphs")
