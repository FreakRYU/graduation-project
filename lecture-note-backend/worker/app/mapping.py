"""전사–슬라이드 매핑.

전사를 약 1분 창으로 나누고, 창과 PDF 쪽의 임베딩 유사도 행렬을 만든 뒤
"강의는 대체로 슬라이드 순서대로 진행된다"는 제약을 둔 동적 계획법으로 창마다 쪽을 하나씩 고른다.

- 같은 쪽에 머무르기: 벌점 없음
- 앞으로 k쪽 넘기기: forward_penalty * (k-1)  (한 쪽씩 넘기는 건 공짜)
- 뒤로 k쪽 돌아가기: backward_penalty * k     (가끔 앞 슬라이드를 다시 짚는 정도만 허용)
- '슬라이드 없음' 상태: 유사도 대신 null_score 를 얻는다 (판서·잡담 구간)
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class Window:
    idx: int
    start: float
    end: float
    first_line: int
    last_line: int
    text: str


def make_windows(lines: list[dict], window_sec: float = 60.0) -> list[Window]:
    windows: list[Window] = []
    cur: list[dict] = []
    for ln in lines:
        if cur and ln["start"] - cur[0]["start"] >= window_sec:
            windows.append(_window(len(windows), cur))
            cur = []
        cur.append(ln)
    if cur:
        windows.append(_window(len(windows), cur))
    return windows


def _window(i: int, ls: list[dict]) -> Window:
    return Window(i, ls[0]["start"], ls[-1]["end"], ls[0]["line_no"], ls[-1]["line_no"],
                  " ".join(l["text"] for l in ls))


def align(sim: np.ndarray, *, forward_penalty: float = 0.05, backward_penalty: float = 0.15,
          null_score: float | None = None) -> list[int | None]:
    """sim[w, p] (창 W x 쪽 P) → 창마다 고른 쪽 인덱스(0-based) 또는 None."""
    W, P = sim.shape
    if W == 0 or P == 0:
        return [None] * W
    if null_score is None:
        # 쪽마다 가장 잘 맞는 창의 유사도보다 낮은 수준: 전체 유사도의 하위 사분위
        null_score = float(np.quantile(sim, 0.25))
    S = P + 1  # 마지막 상태 = 슬라이드 없음
    emit = np.concatenate([sim, np.full((W, 1), null_score)], axis=1)

    # trans[a, b]: 상태 a → b 벌점
    idx = np.arange(P)
    d = idx[None, :] - idx[:, None]  # b - a
    trans = np.where(d >= 0, forward_penalty * np.maximum(d - 1, 0), backward_penalty * (-d)).astype(float)
    full = np.zeros((S, S))
    full[:P, :P] = trans
    # 슬라이드 없음 <-> 쪽 사이 이동은 소폭 벌점 (마지막으로 본 쪽 정보는 잃는다)
    full[:P, P] = forward_penalty
    full[P, :P] = forward_penalty
    score = emit[0].copy()
    back = np.zeros((W, S), dtype=np.int32)
    for w in range(1, W):
        cand = score[:, None] - full  # [from, to]
        back[w] = np.argmax(cand, axis=0)
        score = cand[back[w], np.arange(S)] + emit[w]
    path = [int(np.argmax(score))]
    for w in range(W - 1, 0, -1):
        path.append(int(back[w, path[-1]]))
    path.reverse()
    return [None if s == P else s for s in path]


def map_slides(lines: list[dict], pages: list[dict], embedder, window_sec: float = 60.0) -> list[dict]:
    """창별 매핑 결과: [{"start","end","first_line","last_line","page_no"|None,"score"}]"""
    windows = make_windows(lines, window_sec)
    usable = [p for p in pages if p["text"].strip()]
    if not windows or not usable:
        return [{"start": w.start, "end": w.end, "first_line": w.first_line, "last_line": w.last_line,
                 "page_no": None, "score": 0.0} for w in windows]
    wv = embedder.embed([w.text for w in windows])
    pv = embedder.embed([p["text"][:2000] for p in usable])
    sim = wv @ pv.T
    path = align(sim)
    out = []
    for w, j in zip(windows, path):
        out.append({"start": w.start, "end": w.end, "first_line": w.first_line, "last_line": w.last_line,
                    "page_no": None if j is None else usable[j]["page_no"],
                    "score": 0.0 if j is None else float(sim[w.idx, j])})
    return out


def slides_for_time(mapping: list[dict], start_sec: float, end_sec: float, *, limit: int = 8,
                    min_sec: float = 20.0, with_dur: bool = False) -> list[dict]:
    """구간(시각 범위)에 띄워져 있던 슬라이드를 처음 나온 시각 순서로 돌려준다: [{"page","start","end"}].

    mapping 은 map_slides 결과 또는 노트 meta 에 저장된 [{"start","page"}] (end 가 없으면 다음 창 시작으로 본다).
    같은 쪽이 여러 번 나오면 처음 나온 시각을 쓰고 머문 시간을 더한다. 너무 많으면 오래 머문 쪽부터 limit 개만 남긴다.
    """
    rows = []
    for i, m in enumerate(mapping):
        page = m.get("page_no", m.get("page"))
        s = float(m["start"])
        e = float(m["end"]) if m.get("end") is not None else (
            float(mapping[i + 1]["start"]) if i + 1 < len(mapping) else s + 60.0)
        rows.append((page, s, e))
    found: dict[int, dict] = {}
    for page, s, e in rows:
        if page is None:
            continue
        a, b = max(s, start_sec), min(e, end_sec)
        if b <= a:
            continue
        if page not in found:
            found[page] = {"page": int(page), "start": round(a, 1), "end": round(b, 1), "dur": 0.0}
        f = found[page]
        f["end"] = round(max(f["end"], b), 1)
        f["dur"] += b - a
    out = sorted(found.values(), key=lambda f: f["start"])
    if len(out) > 1:
        out = [f for f in out if f["dur"] >= min_sec] or out[:1]
    if len(out) > limit:
        keep = {id(f) for f in sorted(out, key=lambda f: -f["dur"])[:limit]}
        out = [f for f in out if id(f) in keep]
    keys = ("page", "start", "end", "dur") if with_dur else ("page", "start", "end")
    return [{k: f[k] for k in keys} for f in out]


def assign_slides(mapping: list[dict], secs: list[dict], **kw) -> list[list[dict]]:
    """구간마다 슬라이드를 고르되, 한 쪽은 한 구간에만 둔다.

    구간 경계에 걸쳐 띄워진 슬라이드는 양쪽 구간에 모두 잡히므로, 그 쪽이 가장 오래 띄워져 있던 구간에만 남긴다.
    secs 는 [{"start_sec", "end_sec"}], 돌려주는 값은 구간 순서대로의 슬라이드 목록이다.
    """
    per = [slides_for_time(mapping, s["start_sec"], s["end_sec"], with_dur=True, **kw) for s in secs]
    owner: dict[int, tuple[float, int]] = {}
    for i, slides in enumerate(per):
        for f in slides:
            if f["page"] not in owner or f["dur"] > owner[f["page"]][0]:
                owner[f["page"]] = (f["dur"], i)
    return [[{k: f[k] for k in ("page", "start", "end")} for f in slides if owner[f["page"]][1] == i]
            for i, slides in enumerate(per)]


def pages_for_range(mapping: list[dict], first_line: int, last_line: int, limit: int = 4) -> list[int]:
    """구간(줄 범위)과 겹치는 창들에 매핑된 쪽을 많이 나온 순서로 돌려준다."""
    counts: dict[int, int] = {}
    order: dict[int, int] = {}
    for m in mapping:
        if m["page_no"] is None or m["last_line"] < first_line or m["first_line"] > last_line:
            continue
        counts[m["page_no"]] = counts.get(m["page_no"], 0) + 1
        order.setdefault(m["page_no"], len(order))
    ranked = sorted(counts, key=lambda p: (-counts[p], order[p]))[:limit]
    return sorted(ranked)
