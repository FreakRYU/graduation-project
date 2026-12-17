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
import wave
from pathlib import Path
from typing import Callable, Iterator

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


# 소리 변환은 faster-whisper 가 이미 쓰는 PyAV 로 한다. ffmpeg 실행 파일을 따로 깔지 않아도 된다.

def _pcm16k(src: Path) -> Iterator[bytes]:
    """첫 오디오 트랙을 16kHz 모노 16비트 PCM 조각으로 내준다. 깨진 조각은 건너뛴다."""
    import av

    with av.open(str(src), metadata_errors="ignore") as c:
        if not c.streams.audio:
            raise ValueError(f"오디오 트랙이 없음: {src.name}")
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for packet in c.demux(c.streams.audio[0]):
            try:
                frames = packet.decode()
            except av.error.InvalidDataError:
                continue
            for frame in frames:
                frame.pts = None
                for f in resampler.resample(frame):
                    yield f.to_ndarray().tobytes()
        for f in resampler.resample(None):
            yield f.to_ndarray().tobytes()


def to_wav16k(src: Path, dst: Path) -> Path:
    """16kHz 모노 WAV 로 변환 (영상 파일이면 오디오만 뽑는다)."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dst), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        for chunk in _pcm16k(src):
            w.writeframes(chunk)
    return dst


def wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / w.getframerate()


def wav_to_opus(wav: Path, out: Path, start: float = 0.0, dur: float | None = None) -> Path:
    """16kHz 모노 WAV 의 일부(또는 전체)를 24kbps opus(ogg)로 압축한다."""
    import av
    import numpy as np

    with wave.open(str(wav), "rb") as w, av.open(str(out), "w", format="ogg") as c:
        stream = c.add_stream("libopus", rate=16000, layout="mono")
        stream.bit_rate = 24000
        rate = w.getframerate()
        w.setpos(min(w.getnframes(), int(start * rate)))
        left = w.getnframes() - w.tell() if dur is None else int(dur * rate)
        while left > 0 and (buf := w.readframes(min(left, rate * 10))):
            pcm = np.frombuffer(buf, dtype=np.int16).reshape(1, -1)
            left -= pcm.shape[1]
            frame = av.AudioFrame.from_ndarray(pcm, format="s16", layout="mono")
            frame.sample_rate = rate
            c.mux(stream.encode(frame))
        c.mux(stream.encode(None))
    return out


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
    # 데스크톱 앱에는 CPU 판 torch 가 들어 있다. 그때는 드라이버와 함께 깔리는 nvidia-smi 로 잰다
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=10,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return int(r.stdout.splitlines()[0]) * 1024 ** 2
    except Exception:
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
            return FasterWhisperSTT._run_chunks(model, wav, common, progress)
        out = []
        for seg in segments:  # 제너레이터: 여기서 실제 전사가 진행된다
            if batch > 0 and seg.words:
                out.extend(split_words([(w.start, w.end, w.word) for w in seg.words]))
            else:
                out.append({"start": seg.start, "end": seg.end, "text": seg.text})
            if progress and info.duration:
                progress(min(1.0, seg.end / info.duration))
        return _number(out)


    @staticmethod
    def _run_chunks(model, wav: Path, common: dict, progress: ProgressFn | None) -> list[dict]:
        """순차 방식. faster-whisper 는 오디오 전체의 특징을 한 번에 만들어 52분이면 RAM 을 수 GB 쓰고
        16GB PC 에서 MemoryError 가 난다. 그래서 10분 안팎씩, 조용한 곳에서 잘라 차례로 받아쓴다."""
        from faster_whisper import decode_audio

        audio = decode_audio(str(wav), sampling_rate=SR)
        total = len(audio) / SR
        out = []
        for a, b in chunk_bounds(audio):
            segments, _ = model.transcribe(audio[a:b], vad_filter=True, **common)
            off = a / SR
            for seg in segments:
                out.append({"start": seg.start + off, "end": seg.end + off, "text": seg.text})
                if progress and total:
                    progress(min(1.0, (seg.end + off) / total))
        return _number(out)


SR = 16000


def chunk_bounds(audio, chunk_sec: float = 600.0, search_sec: float = 15.0) -> list[tuple[int, int]]:
    """오디오를 chunk_sec 안팎으로 나눌 표본 구간들. 경계마다 앞뒤 search_sec 안에서 가장 조용한 0.1초에서 자른다."""
    import numpy as np

    n = len(audio)
    step, frame = int(chunk_sec * SR), int(0.1 * SR)
    bounds, start = [], 0
    while n - start > step + step // 3:  # 마지막 조각이 너무 짧아지지 않게
        lo = start + step - int(search_sec * SR)
        hi = min(n - frame, start + step + int(search_sec * SR))
        win = np.asarray(audio[lo:hi + frame], dtype=np.float32)
        k = len(win) // frame
        energy = (win[: k * frame].reshape(k, frame) ** 2).mean(axis=1)
        cut = lo + int(energy.argmin()) * frame + frame // 2
        bounds.append((start, cut))
        start = cut
    bounds.append((start, n))
    return bounds


# ------------------------------------------------------------ OpenAI 호환 API

class ApiSTT:
    def __init__(self, s: Settings):
        self.s = s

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
        total = wav_duration(wav)
        with tempfile.TemporaryDirectory() as td:
            whole = wav_to_opus(wav, Path(td) / "all.ogg")
            size_mb = whole.stat().st_size / 1e6
            if size_mb <= self.s.stt_api_max_mb:
                parts = [(0.0, whole)]
            else:
                n = math.ceil(size_mb / (self.s.stt_api_max_mb * 0.9))
                step = total / n
                parts = [(i * step, wav_to_opus(wav, Path(td) / f"p{i}.ogg", i * step, step)) for i in range(n)]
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
