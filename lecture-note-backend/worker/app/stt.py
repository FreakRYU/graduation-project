"""음성 전사.

- faster_whisper: 1시간 이상 파일도 통째로 넣는다. 기본은 VAD 로 자른 구간을 묶어 GPU 에서 한꺼번에
  전사하는 배치 방식이고(whisper_batch_size), 결과를 단어 시각으로 문장 단위 구간으로 다시 자른다.
  whisper_batch_size=0 이면 30초 창을 이어 가는 순차 방식. 어느 쪽이든 별도의 분할·병합 단계는 없다.
- api: OpenAI 호환 /audio/transcriptions. 업로드 제한(기본 25MB)이 있어 opus 로 압축하고,
  그래도 크면 일정 길이로 나눠 보낸 뒤 시각을 오프셋만큼 더한다. (외부 API 경로에서만 필요)
- fake: 테스트용. 오디오 옆의 <name>.transcript.json 을 읽는다.

반환 형식: [{"line_no": 1, "start": 0.24, "end": 7.78, "text": "..."}, ...]
"""
from __future__ import annotations

import json
import logging
import math
import os
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Callable

import httpx

from .config import Settings
from .models import cuda_bin_dirs, whisper_source

log = logging.getLogger(__name__)

ProgressFn = Callable[[float], None]  # 0..1


def _number(segments: list[dict]) -> list[dict]:
    out = []
    for s in segments:
        text = s["text"].strip()
        if not text:
            continue
        out.append({"line_no": len(out) + 1, "start": round(float(s["start"]), 2),
                    "end": round(float(s["end"]), 2), "text": text})
    return out


def split_words(words: list[tuple[float, float, str]], *, min_sec: float = 4.0, max_sec: float = 15.0,
                pause: float = 0.6) -> list[dict]:
    """(start, end, word) 목록을 자막 같은 구간으로 묶는다.

    4초를 넘긴 뒤 문장부호(. ? !)나 0.6초 이상 쉼이 오면 끊고, 15초를 넘거나 2초 넘게 쉬면 무조건 끊는다.
    배치 전사는 30~60초 덩어리를 돌려주는데, 슬라이드 시간 매핑과 출처 표시에는 이보다 잘게 나뉜 구간이 필요하다.
    """
    out: list[dict] = []
    cur: list[tuple[float, float, str]] = []
    for i, w in enumerate(words):
        cur.append(w)
        nxt = words[i + 1][0] if i + 1 < len(words) else None
        length = w[1] - cur[0][0]
        gap = (nxt - w[1]) if nxt is not None else 0.0
        sentence_end = w[2].strip()[-1:] in (".", "?", "!")
        if (nxt is None or gap > 2.0 or length > max_sec
                or (length > min_sec and (sentence_end or gap > pause))):
            out.append({"start": cur[0][0], "end": cur[-1][1], "text": "".join(x[2] for x in cur)})
            cur = []
    return out


def probe_duration(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def to_wav16k(src: Path, dst: Path) -> Path:
    """ffmpeg 로 16kHz 모노 WAV 변환 (영상 파일이면 오디오만 뽑는다)."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", str(dst)],
                   check=True)
    return dst


# ------------------------------------------------------------ faster-whisper

_dll_dirs_added: set[str] = set()


def _add_cuda_dll_dirs(extra: list[Path] | None = None) -> None:
    """cuBLAS / cuDNN DLL 을 Windows 검색 경로에 넣는다.

    데스크톱 앱이 받아 둔 CUDA 묶음(extra)을 먼저 보고, 다음으로 pip 로 설치한 nvidia-* 패키지를 본다.
    """
    if os.name != "nt":
        return
    import site

    dirs = list(extra or [])
    for sp in site.getsitepackages():
        dirs += sorted((Path(sp) / "nvidia").glob("*/bin"))
    for bin_dir in dirs:
        key = str(bin_dir)
        if key in _dll_dirs_added or not bin_dir.is_dir():
            continue
        _dll_dirs_added.add(key)
        os.add_dll_directory(key)
        os.environ["PATH"] = key + os.pathsep + os.environ.get("PATH", "")


def _cuda_free_bytes() -> int | None:
    """현재 CUDA 장치의 남은 메모리. 알 수 없으면 None"""
    try:
        import torch

        if torch.cuda.is_available():
            return torch.cuda.mem_get_info()[0]
    except Exception:
        pass
    return None


def auto_batch_size(device: str, free_bytes: int | None) -> int:
    """모델을 올린 뒤 남은 GPU 메모리로 배치 크기를 고른다.

    GTX 1660 SUPER(6GB)에서 large-v3-turbo int8_float16 + 배치 8 이 모델 외에 1.5GB 안팎을 더 썼다.
    여유를 두어 2.5GB 이상이면 8, 1.2GB 이상이면 4, 그보다 적거나 CPU 면 순차(0).
    """
    if device != "cuda" or free_bytes is None:
        return 0
    gb = free_bytes / 1024 ** 3
    return 8 if gb >= 2.5 else 4 if gb >= 1.2 else 0


def _is_oom(e: Exception) -> bool:
    msg = str(e).lower()
    return "out of memory" in msg or "cuda_error_out_of_memory" in msg or "cublas_status_alloc_failed" in msg


def _cuda_available() -> bool:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


class FasterWhisperSTT:
    _model = None
    _model_key = None
    _lock = threading.Lock()

    def __init__(self, s: Settings):
        self.s = s

    def _load(self):
        _add_cuda_dll_dirs(cuda_bin_dirs(self.s))
        from faster_whisper import WhisperModel

        device = self.s.whisper_device
        if device == "auto":
            device = "cuda" if _cuda_available() else "cpu"
        compute = self.s.whisper_compute_type
        if compute == "auto":
            compute = "int8_float16" if device == "cuda" else "int8"
        key = (whisper_source(self.s), device, compute)
        with FasterWhisperSTT._lock:
            if FasterWhisperSTT._model_key != key:
                log.info("loading whisper model=%s device=%s compute=%s", *key)
                FasterWhisperSTT._model = WhisperModel(key[0], device=device, compute_type=compute)
                FasterWhisperSTT._model_key = key
        self.device = device
        return FasterWhisperSTT._model

    def transcribe(self, wav: Path, *, hotwords: str | None = None, progress: ProgressFn | None = None) -> list[dict]:
        model = self._load()
        common = dict(
            language=self.s.whisper_language,
            beam_size=self.s.whisper_beam_size,
            # 앞 창의 문장을 조건으로 주지 않아 긴 녹음에서 반복·환각이 번지지 않게 한다
            condition_on_previous_text=False,
            # 과목명·슬라이드 핵심 용어. 고유명사 인식률을 높인다 (예: '신호및시스템')
            hotwords=hotwords or None,
        )
        batch = self.s.whisper_batch_size
        if batch < 0:
            batch = auto_batch_size(self.device, _cuda_free_bytes() if self.device == "cuda" else None)
        log.info("whisper device=%s batch_size=%d", self.device, batch)
        if batch > 0:
            try:
                return self._run(model, wav, batch, common, progress)
            except RuntimeError as e:
                if not _is_oom(e):
                    raise
                log.warning("whisper batch %d ran out of GPU memory, retrying sequentially", batch)
        return self._run(model, wav, 0, common, progress)

    @staticmethod
    def _run(model, wav: Path, batch: int, common: dict, progress: ProgressFn | None) -> list[dict]:
        if batch > 0:
            from faster_whisper import BatchedInferencePipeline

            segments, info = BatchedInferencePipeline(model=model).transcribe(
                str(wav), batch_size=batch, word_timestamps=True, **common)  # 배치 방식은 VAD 가 항상 켜져 있다
        else:
            segments, info = model.transcribe(str(wav), vad_filter=True, **common)
        out = []
        for seg in segments:  # 제너레이터: 여기서 실제 전사가 진행된다
            if batch > 0 and seg.words:
                out.extend(split_words([(w.start, w.end, w.word) for w in seg.words]))
            else:
                out.append({"start": seg.start, "end": seg.end, "text": seg.text})
            if progress and info.duration:
                progress(min(1.0, seg.end / info.duration))
        return _number(out)


# ------------------------------------------------------------ OpenAI 호환 API

class ApiSTT:
    def __init__(self, s: Settings):
        self.s = s

    def _compress(self, wav: Path, out: Path, start: float | None = None, dur: float | None = None) -> Path:
        cmd = ["ffmpeg", "-v", "error", "-y"]
        if start is not None:
            cmd += ["-ss", f"{start:.2f}"]
        if dur is not None:
            cmd += ["-t", f"{dur:.2f}"]
        cmd += ["-i", str(wav), "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "24k", str(out)]
        subprocess.run(cmd, check=True)
        return out

    def _call(self, path: Path) -> list[dict]:
        headers = {"Authorization": f"Bearer {self.s.stt_api_key}"} if self.s.stt_api_key else {}
        with open(path, "rb") as f:
            r = httpx.post(f"{self.s.stt_api_base.rstrip('/')}/audio/transcriptions", headers=headers,
                           data={"model": self.s.stt_api_model, "language": self.s.whisper_language,
                                 "response_format": "verbose_json", "timestamp_granularities[]": "segment"},
                           files={"file": (path.name, f, "audio/ogg")}, timeout=600)
        r.raise_for_status()
        body = r.json()
        segs = body.get("segments")
        if not segs:  # 세그먼트를 안 주는 공급자: 전체를 한 줄로
            return [{"start": 0.0, "end": body.get("duration", 0.0), "text": body.get("text", "")}]
        return [{"start": s["start"], "end": s["end"], "text": s["text"]} for s in segs]

    def transcribe(self, wav: Path, *, hotwords: str | None = None, progress: ProgressFn | None = None) -> list[dict]:
        total = probe_duration(wav)
        with tempfile.TemporaryDirectory() as td:
            whole = self._compress(wav, Path(td) / "all.ogg")
            size_mb = whole.stat().st_size / 1e6
            if size_mb <= self.s.stt_api_max_mb:
                parts = [(0.0, whole)]
            else:
                n = math.ceil(size_mb / (self.s.stt_api_max_mb * 0.9))
                step = total / n
                parts = [(i * step, self._compress(wav, Path(td) / f"p{i}.ogg", i * step, step)) for i in range(n)]
            out: list[dict] = []
            for i, (offset, p) in enumerate(parts):
                for seg in self._call(p):
                    out.append({"start": seg["start"] + offset, "end": seg["end"] + offset, "text": seg["text"]})
                if progress:
                    progress((i + 1) / len(parts))
        return _number(out)


# ------------------------------------------------------------ 테스트용

class FakeSTT:
    def __init__(self, s: Settings, source: Path | None = None):
        self.source = source

    def transcribe(self, wav: Path, *, hotwords: str | None = None, progress: ProgressFn | None = None) -> list[dict]:
        src = self.source or wav.with_suffix(".transcript.json")
        segs = json.loads(Path(src).read_text(encoding="utf-8"))
        if progress:
            progress(1.0)
        return _number(segs)


def make_stt(s: Settings, provider: str | None = None, fake_source: Path | None = None):
    provider = provider or s.stt_provider
    if provider == "faster_whisper":
        return FasterWhisperSTT(s)
    if provider == "api":
        return ApiSTT(s)
    if provider == "fake":
        return FakeSTT(s, fake_source)
    raise ValueError(f"unknown stt provider: {provider}")
