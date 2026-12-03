"""PyAV 로 하는 소리 변환 (ffmpeg 실행 파일 없이)."""
import wave

import numpy as np

from app.stt import to_wav16k, wav_duration, wav_to_opus


def _tone(path, rate=44100, sec=3.0):
    t = np.arange(int(rate * sec)) / rate
    pcm = (np.sin(2 * np.pi * 440 * t) * 12000).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(np.repeat(pcm, 2).tobytes())


def test_to_wav16k_and_opus_parts(tmp_path):
    _tone(tmp_path / "src.wav")
    wav = to_wav16k(tmp_path / "src.wav", tmp_path / "work" / "a.wav")
    with wave.open(str(wav)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    assert abs(wav_duration(wav) - 3.0) < 0.05
    assert 440 == round(np.argmax(np.abs(np.fft.rfft(pcm))) * 16000 / len(pcm))
    # 일부만 압축해도 길이와 소리가 맞아야 한다
    part = to_wav16k(wav_to_opus(wav, tmp_path / "p.ogg", 1.0, 1.5), tmp_path / "p.wav")
    assert abs(wav_duration(part) - 1.5) < 0.1
