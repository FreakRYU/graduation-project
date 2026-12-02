"""데스크톱 앱이 받아 둔 모델 찾기.

데스크톱 앱은 설정을 마친 뒤 필요한 모델을 `<models_dir>/<항목>/` 에 받고, 다 받아 해시까지 맞으면
`.done` 표시 파일을 남긴다. 항목: whisper(faster-whisper 변환본), cuda(cuBLAS·cuDNN DLL),
embed(BGE-M3), rerank(bge-reranker-v2-m3).

다 받은 항목은 그 폴더를 쓰고, 아니면 원래 이름을 그대로 넘겨 Hugging Face 캐시(개발 PC)에서 찾게 한다.
"""
from __future__ import annotations

from pathlib import Path

from .config import Settings

ITEMS = ("whisper", "cuda", "embed", "rerank")


def local_dir(s: Settings, item: str) -> Path | None:
    """다 받은 항목의 폴더. 없거나 받는 중이면 None"""
    if not s.models_dir:
        return None
    d = Path(s.models_dir) / item
    return d if (d / ".done").is_file() else None


def whisper_source(s: Settings) -> str:
    d = local_dir(s, "whisper")
    return str(d) if d else s.whisper_model


def embed_source(s: Settings) -> str:
    d = local_dir(s, "embed")
    return str(d) if d else s.embed_model


def rerank_source(s: Settings) -> str:
    d = local_dir(s, "rerank")
    return str(d) if d else s.rerank_model


def cuda_bin_dirs(s: Settings) -> list[Path]:
    """앱이 받은 CUDA 묶음의 DLL 폴더들 (nvidia/<라이브러리>/bin)"""
    d = local_dir(s, "cuda")
    return sorted(p for p in (d / "nvidia").glob("*/bin") if p.is_dir()) if d else []


def describe(s: Settings) -> dict:
    """/health 에 보여 줄 요약: 항목마다 앱이 받은 폴더를 쓰는지"""
    return {"dir": str(s.models_dir) if s.models_dir else None,
            **{item: local_dir(s, item) is not None for item in ITEMS}}
