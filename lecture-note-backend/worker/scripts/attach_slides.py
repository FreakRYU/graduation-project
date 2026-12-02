"""이미 만든 노트에 시간대별 슬라이드를 붙인다. 전사·정리를 다시 돌리지 않는다.

    python scripts/attach_slides.py <lecture_id>

회차의 PDF 를 쪽별 JPEG 로 렌더링하고, 노트 meta 에 저장된 전사–슬라이드 매핑으로 구간마다 슬라이드를 골라
note_sections.slides 와 full_md(시간대 제목 바로 아래)에 넣는다. 도구로 그린 도식이 있으면 함께 둔다(both).
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from psycopg.types.json import Jsonb  # noqa: E402

from app import db  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.mapping import slides_for_time  # noqa: E402
from app.notes.pipeline import slide_markdown  # noqa: E402
from app.pdf import render_slides  # noqa: E402

_SLIDE_LINE = re.compile(r"^!\[[^\]]*\]\(slide:\d+\)\s*$")
_HEADING = re.compile(r"^## \[")


def place(full_md: str, blocks: list[str]) -> str:
    """기존 슬라이드 줄을 지우고, k 번째 시간대 제목 바로 아래에 blocks[k] 를 넣는다."""
    out, k = [], 0
    for line in full_md.splitlines():
        if _SLIDE_LINE.match(line.strip()):
            continue
        out.append(line)
        if _HEADING.match(line):
            if k < len(blocks) and blocks[k]:
                out += ["", blocks[k]]
            k += 1
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip() + "\n"


def main(lid: int) -> int:
    root = Path(get_settings().storage_root)
    with db.conn() as c:
        row = c.execute("SELECT pdf_path FROM lectures WHERE id = %s", (lid,)).fetchone()
        note = c.execute("SELECT full_md, meta FROM lecture_notes WHERE lecture_id = %s", (lid,)).fetchone()
        secs = c.execute("SELECT ord, start_sec, end_sec, svg IS NOT NULL FROM note_sections WHERE lecture_id = %s "
                         "ORDER BY ord", (lid,)).fetchall()
    if not row or not row[0]:
        print(f"강의 {lid} 에 PDF 가 없다. 먼저 PDF 를 붙인 뒤 노트를 다시 만들어야 매핑이 생긴다")
        return 1
    if not note:
        print(f"강의 {lid} 의 노트가 없다")
        return 1
    full_md, meta = note
    mapping = meta.get("mapping") or []
    if not mapping:
        print("노트 meta 에 매핑이 없다. 노트를 다시 만들어야 한다")
        return 1
    n = render_slides(root / row[0], root / "lectures" / str(lid) / "slides")
    per = [slides_for_time(mapping, s, e) for _, s, e, _ in secs]
    has_svg = any(v for *_, v in secs)
    meta = {**meta, "figure_mode": "both" if has_svg else "slides"}
    with db.conn() as c, c.transaction():
        for (ord_, *_), sl in zip(secs, per):
            c.execute("UPDATE note_sections SET slides = %s WHERE lecture_id = %s AND ord = %s", (Jsonb(sl), lid, ord_))
        c.execute("UPDATE lecture_notes SET full_md = %s, meta = %s WHERE lecture_id = %s",
                  (place(full_md, [slide_markdown(sl) if sl else "" for sl in per]), Jsonb(meta), lid))
    print(f"강의 {lid}: 슬라이드 {n}쪽 렌더링, 구간 {len(secs)}개 중 {sum(1 for p in per if p)}개에 슬라이드 "
          f"{sum(len(p) for p in per)}장")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(int(sys.argv[1])))
