"""한국어 토큰화 (키워드 검색용) 와 시간 표기 유틸."""
from __future__ import annotations

import re
from functools import lru_cache

_WORD = re.compile(r"[0-9A-Za-z가-힣]+")
# 검색에 쓸 품사: 일반·고유명사, 동사·형용사 어간, 외국어, 한자, 숫자, 어근
_KEEP_TAGS = ("NNG", "NNP", "VV", "VA", "SL", "SH", "SN", "XR")


@lru_cache(maxsize=1)
def _kiwi():
    try:
        from kiwipiepy import Kiwi

        return Kiwi()
    except Exception:  # kiwipiepy 가 없으면 정규식 토큰화로 대체
        return None


def tokenize(text: str) -> list[str]:
    """형태소 분석 기반 토큰. 결과는 Postgres to_tsvector('simple', ...) 에 그대로 넣는다."""
    kiwi = _kiwi()
    if kiwi is None:
        return [w.lower() for w in _WORD.findall(text)]
    out = []
    for tok in kiwi.tokenize(text):
        if tok.tag.startswith(_KEEP_TAGS):
            form = tok.form.lower()
            if _WORD.fullmatch(form):
                out.append(form)
    return out


def fmt_hms(sec: float) -> str:
    """노트 섹션 제목용: 항상 HH:MM:SS (예: 01:28:16)"""
    sec = max(0, int(sec))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}"


def parse_hms(text: str) -> float:
    parts = [int(p) for p in text.strip().split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]


def fmt_ts(sec: float) -> str:
    sec = max(0, int(sec))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"
