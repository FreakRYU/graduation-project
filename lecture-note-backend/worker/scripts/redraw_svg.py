"""이미 만든 노트의 섹션 그림(SVG)만 다시 그린다. 프롬프트를 고친 뒤 전사·정리를 다시 돌리지 않고 확인할 때 쓴다.

    python scripts/redraw_svg.py <lecture_id>

4단계(시각화)만 다시 돌려 note_sections.svg 를 바꾸고, full_md 의 그림 자리 표시를 시간대 제목 바로 아래로 옮긴다.
"""
import asyncio
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db  # noqa: E402
from app.llm import get_llm  # noqa: E402
from app.notes.pipeline import NoteContext, NoteOptions, NotePipeline  # noqa: E402

PLACEHOLDER = "*(그림: 웹 화면에서 표시)*"


def place_figures(full_md: str, titles_with_svg: set[str]) -> str:
    out = []
    for line in full_md.replace(PLACEHOLDER + "\n\n", "").replace(PLACEHOLDER, "").splitlines():
        out.append(line)
        m = re.match(r"^## \[[^\]]+\]\s*(.+?)\s*$", line)
        if m and m.group(1) in titles_with_svg:
            out += ["", PLACEHOLDER]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip() + "\n"


async def main(lid: int) -> int:
    with db.conn() as c:
        rows = c.execute("SELECT ord, title, markdown FROM note_sections WHERE lecture_id = %s ORDER BY ord",
                         (lid,)).fetchall()
        full_md = c.execute("SELECT full_md FROM lecture_notes WHERE lecture_id = %s", (lid,)).fetchone()[0]
    secs = [{"ord": o, "title": t, "markdown": m} for o, t, m in rows]
    pipe = NotePipeline(get_llm(), NoteOptions(svg_enabled=True))
    ctx = NoteContext(course="", lecture_title="", session_no=0, lines=[], pages=[], mapping=[])
    secs = await pipe.visualize(ctx, secs)
    print(json.dumps(pipe.meta["svg"], ensure_ascii=False))
    if any("LLM call failed" in str(v) for v in pipe.meta["svg"].values()):
        # 어느 공급자가 한도에 걸렸고 언제 풀리는지 바로 보여 준다
        from llm_status import report
        print(report())
    with db.conn() as c:
        for s in secs:
            status = pipe.meta["svg"].get(str(s["ord"]), "")
            # 새로 그리다 실패(LLM 한도·렌더 오류)한 구간은 이전 그림을 그대로 둔다. 기획자가 그림 없음을 고른 구간만 지운다
            if s.get("svg") or status == "skipped":
                c.execute("UPDATE note_sections SET svg = %s WHERE lecture_id = %s AND ord = %s",
                          (s.get("svg"), lid, s["ord"]))
        kept = c.execute("SELECT title FROM note_sections WHERE lecture_id = %s AND svg IS NOT NULL",
                         (lid,)).fetchall()
        c.execute("UPDATE lecture_notes SET full_md = %s WHERE lecture_id = %s",
                  (place_figures(full_md, {t for (t,) in kept}), lid))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main(int(sys.argv[1]))))
