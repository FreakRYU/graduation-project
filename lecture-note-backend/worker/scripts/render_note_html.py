"""DB 에 저장된 노트(마크다운 + 섹션별 SVG)를 HTML 한 장으로 만들어 브라우저에서 바로 본다.

    python scripts/render_note_html.py [lecture_id] [-o out.html]

lecture_id 를 빼면 가장 최근에 만든 노트를 쓴다. 마크다운은 Python markdown 으로 미리 HTML 로 바꿔
스크립트 없이도 열리게 하고,
해당 섹션의 SVG 를 시간대 제목 바로 아래에 넣는다 (`*(그림: 웹 화면에서 표시)*` 자리 표시는 지운다).
SVG 는 LLM 이 만든 것이라 <img src="data:..."> 로 넣어 스크립트가 실행되지 않게 한다.
"""
import argparse
import base64
import html
import json
import re
import sys
from pathlib import Path

import markdown

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db  # noqa: E402

PLACEHOLDER = "*(그림: 웹 화면에서 표시)*"

PAGE = """<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>
  :root {{ --bg:#fafaf9; --fg:#1c1917; --muted:#57534e; --line:#e7e5e4; --card:#fff; --accent:#2563eb; }}
  @media (prefers-color-scheme: dark) {{
    :root {{ --bg:#161514; --fg:#e7e5e4; --muted:#a8a29e; --line:#33302e; --card:#1f1d1c; --accent:#60a5fa; }}
  }}
  body {{ margin:0; background:var(--bg); color:var(--fg);
         font:16px/1.7 "Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif; }}
  main {{ max-width:860px; margin:0 auto; padding:32px 16px 80px; }}
  h1 {{ font-size:1.8rem; margin:0 0 24px; }}
  h2 {{ font-size:1.25rem; margin:40px 0 12px; padding-top:8px; border-top:2px solid var(--line); }}
  h3 {{ font-size:1.05rem; margin:24px 0 8px; color:var(--accent); }}
  hr {{ display:none; }}
  ul {{ padding-left:1.3em; }} li {{ margin:2px 0; }}
  table {{ border-collapse:collapse; margin:12px 0; width:100%; font-size:.95rem; }}
  th, td {{ border:1px solid var(--line); padding:6px 10px; text-align:left; vertical-align:top; }}
  code {{ background:var(--line); padding:1px 5px; border-radius:4px; }}
  figure {{ margin:20px 0; padding:16px; background:#fff; border:1px solid var(--line); border-radius:10px; }}
  /* LLM 이 만든 SVG 는 width/height 없이 viewBox 만 있는 경우가 많아, 그대로 두면 300px 로 작게 그려진다 */
  figure img {{ display:block; width:auto; max-width:100%; height:auto; margin:0 auto; }}  /* 작은 그림을 늘리지 않는다 */
  figcaption {{ color:#57534e; font-size:.85rem; text-align:center; margin-top:8px; }}
  /* 시간대별 슬라이드: 16:9 썸네일을 가로로 늘어놓고, 넘치면 가로로 넘긴다 */
  .slides {{ display:flex; gap:12px; overflow-x:auto; margin:12px 0 20px; padding-bottom:6px; }}
  .slides figure.slide {{ flex:0 0 auto; width:min(360px, 80%); margin:0; padding:6px; }}
  .slides figure.slide img {{ width:100%; border-radius:4px; }}
  .slides figcaption {{ font-variant-numeric:tabular-nums; margin-top:4px; }}
</style></head>
<body><main>{body}</main></body></html>
"""


_LIST = re.compile(r"^( *)([*+-]|\d+\.)\s")


def _normalize_lists(md: str) -> str:
    """노트는 2칸 들여쓰기 하위 목록을 쓰지만 Python-Markdown 은 4칸이어야 하위 목록으로 본다.
    또 문단 바로 다음 줄에서 시작하는 목록은 빈 줄이 없으면 문단에 붙어 버리므로 빈 줄을 넣는다."""
    out: list[str] = []
    for line in md.splitlines():
        m = _LIST.match(line)
        if m:
            line = " " * (len(m.group(1)) * 2) + line[len(m.group(1)):]
            prev = out[-1] if out else ""
            if prev.strip() and not _LIST.match(prev) and not prev.startswith(" "):
                out.append("")
        out.append(line)
    return "\n".join(out)


_SLIDE = re.compile(r"^!\[([^\]]*)\]\(slide:(\d+)\)\s*$")


def _slide_galleries(lines: list[str], lid: int) -> list[str]:
    """연속된 ![3쪽 · 00:12:30](slide:3) 줄을 슬라이드 썸네일 줄 하나로 묶는다. 이미지는 저장소에서 읽어 data: 로 넣는다."""
    from app.config import get_settings

    slides_dir = Path(get_settings().storage_root) / "lectures" / str(lid) / "slides"
    out: list[str] = []
    group: list[str] = []

    def flush():
        if group:
            out.extend(["", '<div class="slides">' + "".join(group) + "</div>", ""])
            group.clear()

    for line in lines:
        m = _SLIDE.match(line.strip())
        if not m:
            if line.strip() or not group:
                flush()
                out.append(line)
            continue
        f = slides_dir / f"{m.group(2)}.jpg"
        if f.exists():
            src = "data:image/jpeg;base64," + base64.b64encode(f.read_bytes()).decode()
            group.append(f'<figure class="slide"><img alt="{html.escape(m.group(1))}" src="{src}">'
                         f'<figcaption>{html.escape(m.group(1))}</figcaption></figure>')
    flush()
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("lecture_id", nargs="?", type=int)
    ap.add_argument("-o", "--out")
    args = ap.parse_args()

    with db.conn() as c:
        lid = args.lecture_id or c.execute("SELECT max(lecture_id) FROM lecture_notes").fetchone()[0]
        if lid is None:
            print("저장된 노트가 없다")
            return 1
        full_md = c.execute("SELECT full_md FROM lecture_notes WHERE lecture_id = %s", (lid,)).fetchone()[0]
        rows = c.execute("SELECT title, svg FROM note_sections WHERE lecture_id = %s AND svg IS NOT NULL "
                         "ORDER BY ord", (lid,)).fetchall()

    figs = [{"title": html.escape(t), "src": "data:image/svg+xml;base64," + base64.b64encode(s.encode()).decode()}
            for t, s in rows]
    if full_md.count(PLACEHOLDER) != len(figs):
        print(f"경고: 그림 자리 {full_md.count(PLACEHOLDER)}개, SVG {len(figs)}개로 수가 다르다")

    title = full_md.splitlines()[0].lstrip("# ").strip() if full_md else f"노트 {lid}"
    out = Path(args.out or Path(__file__).resolve().parents[2] / "samples" / f"note_{lid}.html")
    out.parent.mkdir(parents=True, exist_ok=True)
    # 그림은 시간대 제목(## [..] 제목) 바로 아래에 넣는다. 예전 노트처럼 자리 표시가 섹션 끝에 있어도
    # 자리 표시는 지우고 제목으로 섹션을 찾아 넣으므로 같은 배치가 된다
    by_title = {html.unescape(f["title"]): f for f in figs}
    lines = []
    for line in full_md.replace(PLACEHOLDER, "").splitlines():
        lines.append(line)
        m = re.match(r"^## \[[^\]]+\]\s*(.+?)\s*$", line)
        f = by_title.pop(m.group(1), None) if m else None
        if f:
            lines += ["", f'<figure><img alt="{f["title"]} 그림" src="{f["src"]}">'
                          f'<figcaption>그림: {f["title"]}</figcaption></figure>', ""]
    if by_title:
        print(f"경고: 제목을 찾지 못한 그림 {len(by_title)}개: {list(by_title)}")
    lines = _slide_galleries(lines, lid)
    body = markdown.markdown(_normalize_lists("\n".join(lines)), extensions=["tables", "sane_lists"])
    out.write_text(PAGE.format(title=html.escape(title), body=body), encoding="utf-8")
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
