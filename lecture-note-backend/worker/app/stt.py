"""음성 전사.

- faster_whisper: 1시간 이상 파일도 통째로 넣는다. 내부에서 30초 창을 이어 가며 전사하므로
  별도의 분할·병합 단계가 없다. 무음 구간 환각을 줄이려고 내장 VAD 필터만 켠다.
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

def _add_cuda_dll_dirs() -> None:
    """pip 로 설치한 nvidia-cublas / nvidia-cudnn DLL 을 Windows 검색 경로에 넣는다."""
    if os.name != "nt":
        return
    import site

    for sp in site.getsitepackages():
        for bin_dir in (Path(sp) / "nvidia").glob("*/bin"):
            os.add_dll_directory(str(bin_dir))
            os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")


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
        _add_cuda_dll_dirs()
        from faster_whisper import WhisperModel

        device = self.s.whisper_device
        if device == "auto":
            device = "cuda" if _cuda_available() else "cpu"
        compute = self.s.whisper_compute_type
        if compute == "auto":
            compute = "int8_float16" if device == "cuda" else "int8"
        key = (self.s.whisper_model, device, compute)
        with FasterWhisperSTT._lock:
            if FasterWhisperSTT._model_key != key:
                log.info("loading whisper model=%s device=%s compute=%s", *key)
                FasterWhisperSTT._model = WhisperModel(self.s.whisper_model, device=device, compute_type=compute)
                FasterWhisperSTT._model_key = key
        return FasterWhisperSTT._model

    def transcribe(self, wav: Path, *, hotwords: str | None = None, progress: ProgressFn | None = None) -> list[dict]:
        model = self._load()
        segments, info = model.transcribe(
            str(wav),
            language=self.s.whisper_language,
            beam_size=self.s.whisper_beam_size,
            vad_filter=True,
            # 앞 창의 문장을 조건으로 주지 않아 긴 녹음에서 반복·환각이 번지지 않게 한다
            condition_on_previous_text=False,
            # 과목명·슬라이드 핵심 용어. 고유명사 인식률을 높인다 (예: '신호및시스템')
            hotwords=hotwords or None,
        )
        out = []
        for seg in segments:  # 제너레이터: 여기서 실제 전사가 진행된다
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
