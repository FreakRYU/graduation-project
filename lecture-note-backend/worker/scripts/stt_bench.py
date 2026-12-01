"""faster-whisper 단일 패스 전사 테스트.

파일 전체를 한 번에 넣고(분할·병합 없음, 내장 VAD 필터만 사용) 타임스탬프가 붙은
세그먼트를 JSON Lines로 저장한다.

    python scripts/stt_bench.py <audio> <out.jsonl> [--model large-v3-turbo] [--device cuda] [--compute int8_float16]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path


def add_cuda_dll_dirs() -> None:
    """pip로 설치한 nvidia-cublas/cudnn DLL을 Windows 검색 경로에 넣는다."""
    if os.name != "nt":
        return
    import site

    for sp in site.getsitepackages():
        nv = Path(sp) / "nvidia"
        if not nv.is_dir():
            continue
        for bin_dir in nv.glob("*/bin"):
            os.add_dll_directory(str(bin_dir))
            os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ["PATH"]


def fmt(t: float) -> str:
    h, rem = divmod(int(t), 3600)
    m, s = divmod(rem, 60)
    return f"{h:d}:{m:02d}:{s:02d}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("out")
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--compute", default="int8_float16")
    ap.add_argument("--language", default="ko")
    args = ap.parse_args()

    add_cuda_dll_dirs()
    from faster_whisper import WhisperModel

    t0 = time.perf_counter()
    model = WhisperModel(args.model, device=args.device, compute_type=args.compute)
    t_load = time.perf_counter() - t0

    t1 = time.perf_counter()
    segments, info = model.transcribe(
        args.audio,
        language=args.language,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    print(f"[info] duration={info.duration:.1f}s ({fmt(info.duration)}) "
          f"after_vad={info.duration_after_vad:.1f}s load={t_load:.1f}s", flush=True)

    n = 0
    last_report = 0.0
    with open(args.out, "w", encoding="utf-8") as f:
        for seg in segments:
            n += 1
            f.write(json.dumps({"start": round(seg.start, 2), "end": round(seg.end, 2),
                                "text": seg.text.strip()}, ensure_ascii=False) + "\n")
            if seg.end - last_report >= 600:  # 10분 단위 진행 상황
                last_report = seg.end
                el = time.perf_counter() - t1
                print(f"[progress] {fmt(seg.end)} / {fmt(info.duration)}  elapsed={el:.0f}s", flush=True)

    el = time.perf_counter() - t1
    print(f"[done] segments={n} audio={info.duration:.0f}s transcribe={el:.0f}s "
          f"RTF={el / info.duration:.3f} (x{info.duration / el:.1f} realtime)", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
