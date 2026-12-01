"""같은 강의를 두 번 이어 붙인 파일의 전사에서, 뒷부분 타임스탬프가 앞부분 + offset과 맞는지 검사한다.

    python scripts/check_offset.py <segments.jsonl> <offset_seconds>
"""
import json
import statistics
import sys
from difflib import SequenceMatcher

path, offset = sys.argv[1], float(sys.argv[2])
segs = [json.loads(l) for l in open(path, encoding="utf-8")]
a = [s for s in segs if s["start"] < offset]
b = [s for s in segs if s["start"] >= offset]
print(f"segments: total={len(segs)} first={len(a)} second={len(b)}")
print(f"last segment end: {segs[-1]['end']:.1f}s ({segs[-1]['end'] / 60:.1f} min)")

# 텍스트가 같은 세그먼트끼리 짝지어 시각 차이를 본다
b_by_text = {}
for s in b:
    b_by_text.setdefault(s["text"], []).append(s)
diffs = []
for s in a:
    for t in b_by_text.get(s["text"], []):
        d = t["start"] - s["start"] - offset
        if abs(d) < 30:
            diffs.append(d)
            break
print(f"identical-text pairs: {len(diffs)} / {len(a)}")
if diffs:
    print(f"start drift (sec): median={statistics.median(diffs):+.2f} "
          f"mean|d|={statistics.mean(abs(x) for x in diffs):.2f} max|d|={max(abs(x) for x in diffs):.2f}")
    within1 = sum(abs(x) <= 1.0 for x in diffs) / len(diffs)
    print(f"pairs within ±1s: {within1:.1%}")

ta, tb = " ".join(s["text"] for s in a), " ".join(s["text"] for s in b)
print(f"text similarity first vs second half: {SequenceMatcher(None, ta, tb, autojunk=False).ratio():.3f}")

# 구간 단위로도 확인 (10분 창마다 짝 개수)
for m in range(0, int(offset // 60) + 1, 10):
    lo, hi = m * 60, (m + 10) * 60
    w = [s for s in a if lo <= s["start"] < hi]
    print(f"  {m:3d}-{m + 10:3d}min: first-half segs={len(w):3d}, "
          f"second-half segs={sum(lo + offset <= s['start'] < hi + offset for s in b):3d}")
