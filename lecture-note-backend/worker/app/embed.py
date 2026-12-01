"""임베딩과 재순위화.

- hash: 의존성 없는 개발·테스트용. 형태소 토큰과 글자 2-gram 을 특성 해싱해 고정 차원 벡터로 만든다.
- bge_m3: BAAI/bge-m3 (sentence-transformers 필요, 1024차원)
- api: OpenAI 호환 /embeddings (예: freellmapi). 차원이 embed_dim 과 같아야 한다.
"""
from __future__ import annotations

import hashlib
import logging
from functools import lru_cache
from typing import Protocol

import httpx
import numpy as np

from .config import Settings, get_settings
from .textproc import tokenize

log = logging.getLogger(__name__)


class Embedder(Protocol):
    dim: int

    def embed(self, texts: list[str]) -> np.ndarray: ...


def _normalize(m: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(m, axis=1, keepdims=True)
    n[n == 0] = 1.0
    return (m / n).astype(np.float32)


class HashEmbedder:
    def __init__(self, dim: int = 1024):
        self.dim = dim

    def _features(self, text: str) -> list[str]:
        toks = tokenize(text)
        compact = "".join(text.split())
        grams = [compact[i:i + 2] for i in range(len(compact) - 1)]
        return toks + toks + grams  # 형태소 토큰에 가중치 2

    def embed(self, texts: list[str]) -> np.ndarray:
        m = np.zeros((len(texts), self.dim), dtype=np.float32)
        for i, t in enumerate(texts):
            for f in self._features(t):
                h = int.from_bytes(hashlib.blake2b(f.encode(), digest_size=8).digest(), "little")
                m[i, h % self.dim] += 1.0 if (h >> 63) & 1 else -1.0
        return _normalize(m)


class BgeM3Embedder:
    def __init__(self, dim: int = 1024):
        import torch
        from sentence_transformers import SentenceTransformer

        # GPU 가 있으면 fp16 으로 올린다 (6GB VRAM 에서 Whisper 와 같이 쓰기 위해, 약 1.1GB)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model = SentenceTransformer("BAAI/bge-m3", device=device)
        if device == "cuda":
            self.model.half()
        self.dim = self.model.get_sentence_embedding_dimension()
        if self.dim != dim:
            raise ValueError(f"bge-m3 dim {self.dim} != embed_dim {dim}")

    def embed(self, texts: list[str]) -> np.ndarray:
        return self.model.encode(texts, batch_size=16, normalize_embeddings=True, convert_to_numpy=True)


class ApiEmbedder:
    def __init__(self, s: Settings):
        self.s = s
        self.dim = s.embed_dim

    def embed(self, texts: list[str]) -> np.ndarray:
        headers = {"Authorization": f"Bearer {self.s.embed_api_key}"} if self.s.embed_api_key else {}
        out = []
        for i in range(0, len(texts), 64):
            r = httpx.post(f"{self.s.embed_api_base.rstrip('/')}/embeddings", headers=headers, timeout=120,
                           json={"model": self.s.embed_api_model, "input": texts[i:i + 64]})
            r.raise_for_status()
            out += [d["embedding"] for d in sorted(r.json()["data"], key=lambda d: d["index"])]
        m = np.asarray(out, dtype=np.float32)
        if m.shape[1] != self.dim:
            raise ValueError(f"embedding API returned dim {m.shape[1]}, expected {self.dim}")
        return _normalize(m)


@lru_cache(maxsize=1)
def get_embedder() -> Embedder:
    s = get_settings()
    if s.embedder == "bge_m3":
        return BgeM3Embedder(s.embed_dim)
    if s.embedder == "api":
        return ApiEmbedder(s)
    return HashEmbedder(s.embed_dim)


# ------------------------------------------------------------ 재순위

class Reranker(Protocol):
    def score(self, query: str, docs: list[str]) -> list[float] | None: ...


class NoReranker:
    def score(self, query: str, docs: list[str]) -> list[float] | None:
        return None  # 점수 없음 → RRF 순서를 그대로 쓴다


class BgeReranker:
    def __init__(self):
        from sentence_transformers import CrossEncoder

        self.model = CrossEncoder("BAAI/bge-reranker-v2-m3", max_length=1024)

    def score(self, query: str, docs: list[str]) -> list[float] | None:
        import math

        raw = self.model.predict([(query, d) for d in docs])
        return [1 / (1 + math.exp(-float(x))) for x in raw]  # 0..1 로 맞춘다


@lru_cache(maxsize=1)
def get_reranker() -> Reranker:
    return BgeReranker() if get_settings().reranker == "bge" else NoReranker()
