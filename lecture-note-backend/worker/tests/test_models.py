"""데스크톱 앱이 받아 둔 모델 폴더를 쓰는지"""
from pathlib import Path

from app import models
from app.config import Settings


def _done(root: Path, item: str) -> Path:
    d = root / item
    d.mkdir(parents=True)
    (d / ".done").write_text("{}")
    return d


def test_without_models_dir_keeps_names():
    s = Settings(models_dir=None)
    assert models.whisper_source(s) == s.whisper_model
    assert models.embed_source(s) == "BAAI/bge-m3"
    assert models.rerank_source(s) == "BAAI/bge-reranker-v2-m3"
    assert models.cuda_bin_dirs(s) == []


def test_uses_finished_folders_only(tmp_path):
    w = _done(tmp_path, "whisper")
    (tmp_path / "embed").mkdir()  # 받는 중: .done 없음
    s = Settings(models_dir=tmp_path)
    assert models.whisper_source(s) == str(w)
    assert models.embed_source(s) == "BAAI/bge-m3"
    assert models.describe(s) == {"dir": str(tmp_path), "whisper": True, "cuda": False, "embed": False, "rerank": False}


def test_cuda_bin_dirs_lists_each_library(tmp_path):
    c = _done(tmp_path, "cuda")
    for lib in ("cublas", "cudnn"):
        (c / "nvidia" / lib / "bin").mkdir(parents=True)
    (c / "nvidia" / "cublas" / "include").mkdir()
    s = Settings(models_dir=tmp_path)
    assert [p.parent.name for p in models.cuda_bin_dirs(s)] == ["cublas", "cudnn"]
