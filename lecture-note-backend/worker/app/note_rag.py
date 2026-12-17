"""노트 한 편 안에서 답하는 RAG (노트 화면의 챗봇).

과목 전체 RAG(app/rag.py)와 달리 DB 색인을 쓰지 않는다. 앱이 지금 보이는 노트(사용자가 고친 글 포함)를
소제목 단위 조각으로 잘라 보내면, 여기서 그 조각들만 찾는다.

- 조각: 대제목(구간) · 소제목 · 본문, 그리고 시각. 시각은 사용자가 고른 소제목 시각, 없으면 글 위치로 짐작한
  시각이고, 끝은 다음 소제목 시각(마지막이면 구간 끝)이다. 슬라이드·PDF 글은 넣지 않는다.
- 찾기: 의미 벡터(코사인) + 형태소 키워드(BM25) → RRF 결합 → (있으면) bge-reranker 재순위.
- "교수님이 강조한 것·중요한 것·시험" 같은 질문이면, 강조 표현이 있는 조각에 가산점을 주고
  받아쓴 글에서 교수님이 강조한 말(중요·시험·꼭 …)을 시각과 함께 근거로 더 붙인다.
- 조각 벡터는 글 해시로 기억해 두어, 같은 노트를 다시 물으면 다시 임베딩하지 않는다.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter, OrderedDict
from dataclasses import dataclass, field

import numpy as np

from .llm import LLM, Usage, current_usage
from .rag import ABSTAIN, RRF_K, normalize_refs
from .textproc import tokenize

# ------------------------------------------------------------ 질문 성격

_EMPHASIS_Q = re.compile(r"중요|강조|핵심|시험|출제|꼭|반드시|주의|포인트|기억해|외워|짚|놓치|위주|중점|교수님")
# 노트·받아쓴 글에서 교수님이 강조했다는 표시
_EMPHASIS_TEXT = re.compile(
    r"중요|강조|핵심|시험|출제|꼭|반드시|주의|기억하|외우|외워|잊지|조심|헷갈|실수|포인트|자주 나|많이 나|나올 수|나옵니다|나와요"
)


def wants_emphasis(question: str) -> bool:
    return bool(_EMPHASIS_Q.search(question))


# ------------------------------------------------------------ 조각

@dataclass
class Piece:
    ref_id: str
    section: str
    head: str
    start_sec: float | None
    end_sec: float | None
    text: str
    kind: str = "note"  # note | speech
    toks: list[str] = field(default_factory=list)

    def label(self) -> str:
        return f"{self.section} › {self.head}" if self.head and self.head != self.section else self.section

    def evidence(self) -> str:
        t = _clock(self.start_sec) if self.start_sec is not None else ""
        if self.kind == "speech":
            return f"(강의 녹음 {t}, 교수님 말) {self.text}"
        return f"({self.label()}{', ' + t if t else ''}) {self.text}"


def _clock(sec: float | None) -> str:
    s = max(0, int(round(sec or 0)))
    h, m = divmod(s, 3600)
    m, s = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def pieces_from(chunks: list[dict]) -> list[Piece]:
    out = []
    for i, c in enumerate(chunks):
        text = str(c.get("text") or "").strip()
        if not text:
            continue
        out.append(Piece(ref_id=str(c.get("id") or i), section=str(c.get("section") or "").strip(),
                         head=str(c.get("head") or "").strip(), start_sec=c.get("startSec"),
                         end_sec=c.get("endSec"), text=text[:2400]))
    return out


def version_of(chunks: list[dict]) -> str:
    """보낸 노트 조각의 지문. 노트를 고치거나 소제목 시각을 바꾸면 바뀐다 (캐시 무효화)"""
    raw = json.dumps([[c.get("section"), c.get("head"), c.get("startSec"), c.get("text")] for c in chunks],
                     ensure_ascii=False, sort_keys=True)
    return "note:" + hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


# ------------------------------------------------------------ 조각 벡터 기억

_VEC_MAX = 6000
_vecs: "OrderedDict[tuple[str, str], np.ndarray]" = OrderedDict()


def _embed_pieces(embedder, texts: list[str]) -> np.ndarray:
    name = type(embedder).__name__
    keys = [(name, hashlib.sha1(t.encode("utf-8")).hexdigest()) for t in texts]
    miss = [i for i, k in enumerate(keys) if k not in _vecs]
    if miss:
        new = np.asarray(embedder.embed([texts[i] for i in miss]), dtype=np.float32)
        for j, i in enumerate(miss):
            _vecs[keys[i]] = new[j]
            if len(_vecs) > _VEC_MAX:
                _vecs.popitem(last=False)
    for k in keys:
        _vecs.move_to_end(k)
    return np.stack([_vecs[k] for k in keys])


# ------------------------------------------------------------ 찾기

def _bm25(query_toks: list[str], docs: list[list[str]], k1: float = 1.4, b: float = 0.75) -> list[float]:
    n = len(docs)
    if not n or not query_toks:
        return [0.0] * n
    avg = sum(len(d) for d in docs) / n or 1.0
    df = Counter(t for d in docs for t in set(d))
    out = []
    for d in docs:
        tf = Counter(d)
        s = 0.0
        for t in set(query_toks):
            if t not in tf:
                continue
            idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
            s += idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * len(d) / avg))
        out.append(s)
    return out


def _rank(scores: list[float], keep_zero: bool) -> list[int]:
    idx = sorted(range(len(scores)), key=lambda i: -scores[i])
    return [i for i in idx if keep_zero or scores[i] > 0]


def search(question: str, pieces: list[Piece], embedder, reranker, qvec: np.ndarray, *,
           top_k: int = 6, candidates: int = 14) -> list[tuple[Piece, float | None]]:
    if not pieces:
        return []
    emph = wants_emphasis(question)
    vecs = _embed_pieces(embedder, [f"{p.label()}\n{p.text}" for p in pieces])
    cos = (vecs @ np.asarray(qvec, dtype=np.float32)).tolist()
    for p in pieces:
        if not p.toks:
            p.toks = tokenize(f"{p.label()} {p.text}")
    kw = _bm25(tokenize(question), [p.toks for p in pieces])
    fused: dict[int, float] = {}
    for ranked in (_rank(cos, True), _rank(kw, False)):
        for r, i in enumerate(ranked):
            fused[i] = fused.get(i, 0.0) + 1.0 / (RRF_K + r + 1)
    if emph:
        # 강조 표현이 많은 조각일수록 위로 (가산점은 RRF 한 칸 정도 크기)
        for i, p in enumerate(pieces):
            n = len(_EMPHASIS_TEXT.findall(p.text)) + p.text.count("**") // 2
            if n:
                fused[i] = fused.get(i, 0.0) + min(n, 4) * 0.004
    order = sorted(fused, key=lambda i: -fused[i])[:candidates]
    picked = [pieces[i] for i in order]
    scores = reranker.score(question, [f"{p.label()}\n{p.text}" for p in picked]) if picked else None
    if scores is not None:
        both = sorted(zip(picked, scores), key=lambda x: -x[1])
        return [(p, float(s)) for p, s in both[:top_k]]
    return [(p, None) for p in picked[:top_k]]


def emphasis_lines(lines: list[dict], limit: int = 8) -> list[Piece]:
    """받아쓴 글에서 교수님이 강조한 말. 앞뒤 한 줄을 붙여 뜻이 통하게 한다"""
    out: list[Piece] = []
    used: set[int] = set()
    for i, ln in enumerate(lines):
        text = str(ln.get("text") or "")
        if not _EMPHASIS_TEXT.search(text) or i in used:
            continue
        lo, hi = max(0, i - 1), min(len(lines), i + 2)
        used.update(range(lo, hi))
        joined = " ".join(str(x.get("text") or "").strip() for x in lines[lo:hi])
        out.append(Piece(ref_id=f"t{i}", section="강의 녹음", head="", start_sec=lines[lo].get("startSec"),
                         end_sec=lines[hi - 1].get("endSec") or lines[hi - 1].get("startSec"), text=joined[:400],
                         kind="speech"))
    # 강조 표현이 여러 번 나온 말을 먼저
    out.sort(key=lambda p: -len(_EMPHASIS_TEXT.findall(p.text)))
    return sorted(out[:limit], key=lambda p: p.start_sec or 0)


# ------------------------------------------------------------ 답

NOTE_SYSTEM = f"""너는 대학 강의 복습 도우미다. 학생이 지금 보고 있는 노트 한 편에 대해 묻는다.
아래 [근거] 안의 내용만 사용해 한국어로 답한다.
- 질문에 바로 답한다. "[1]에 따르면", "근거에 따르면" 같은 말로 시작하지 않는다.
- 뒷받침하는 근거 번호를 문장 끝에 [1], [2] 처럼 붙인다. 같은 번호를 한 문장에 두 번 쓰지 않는다.
- 짧은 목록과 **굵은 글씨**를 써도 된다. 굵은 글씨 안에는 괄호나 시각을 넣지 않는다.
- 시각·회차·쪽 번호를 본문에 직접 쓰지 않는다 (번호를 누르면 그 자리로 간다).
- 근거에 없는 내용은 추측하지 않는다. 근거로 답할 수 없으면 정확히 '{ABSTAIN}' 이라고만 출력한다."""

EMPHASIS_HINT = """
이 질문은 교수님이 무엇을 중요하게 여겼는지 묻는다.
- '(강의 녹음 …, 교수님 말)' 근거는 교수님이 실제로 한 말이다. 중요·시험·꼭·주의 같은 말로 강조한 내용을 먼저 꼽는다.
- 강조한 내용마다 무엇을 왜 봐야 하는지 한 줄로 정리하고, 노트 근거로 내용을 보충한다.
- 강조한 말이 근거에 없으면, 노트에서 핵심으로 정리된 개념을 꼽되 '노트 기준 핵심'이라고 밝힌다."""


async def answer(question: str, found: list[tuple[Piece, float | None]], speech: list[Piece], llm: LLM, *,
                 abstain_threshold: float, local_only: bool = False) -> dict:
    hits = [p for p, _ in found]
    if not hits and not speech:
        return {"answer": ABSTAIN, "abstained": True, "reason": "no_hits", "citations": [], "models": []}
    top = found[0][1] if found else None
    if top is not None and top < abstain_threshold and not speech:
        return {"answer": ABSTAIN, "abstained": True, "reason": "low_rerank_score", "citations": [], "models": []}
    items = hits + [s for s in speech if all(s.text != h.text for h in hits)]
    evidence = "\n\n".join(f"[{i}] {p.evidence()}" for i, p in enumerate(items, start=1))
    system = NOTE_SYSTEM + (EMPHASIS_HINT if speech else "")
    usage = Usage()
    tok = current_usage.set(usage)
    try:
        text = await llm.chat("answer", [{"role": "system", "content": system},
                                         {"role": "user", "content": f"[근거]\n{evidence}\n\n[질문]\n{question}"}],
                              local_only=local_only)
    finally:
        current_usage.reset(tok)
    models = usage.as_list()
    if ABSTAIN in text and len(text) < 40:
        return {"answer": ABSTAIN, "abstained": True, "reason": "model_abstained", "citations": [], "models": models}
    text = normalize_refs(text, len(items))
    used = sorted({int(n) for n in re.findall(r"\[(\d+)\]", text) if 1 <= int(n) <= len(items)})
    if not used:
        return {"answer": ABSTAIN, "abstained": True, "reason": "no_citation", "citations": [], "raw": text,
                "models": models}
    citations = [{"ref": n, "kind": items[n - 1].kind, "section": items[n - 1].section, "head": items[n - 1].head,
                  "label": items[n - 1].label(), "startSec": items[n - 1].start_sec, "endSec": items[n - 1].end_sec,
                  "quote": items[n - 1].text[:300]} for n in used]
    return {"answer": text, "abstained": False, "citations": citations, "models": models}
