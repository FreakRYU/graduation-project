from app.stt import split_words


def w(start, end, text):
    return (start, end, text)


def test_split_words_cuts_at_sentence_end_after_min_length():
    words = [w(0, 1, " 오늘은"), w(1, 2, " 입출력"), w(2, 3, " 장치를"), w(3, 4.5, " 봅니다."),
             w(4.6, 5.5, " 먼저"), w(5.5, 6, " 버스.")]
    segs = split_words(words)
    assert [s["text"] for s in segs] == [" 오늘은 입출력 장치를 봅니다.", " 먼저 버스."]
    assert (segs[0]["start"], segs[0]["end"]) == (0, 4.5)


def test_split_words_keeps_short_sentences_together_and_caps_length():
    # 4초가 안 된 문장 끝에서는 끊지 않는다
    segs = split_words([w(0, 1, " 네."), w(1.1, 2, " 좋아요."), w(2.1, 5, " 시작합니다.")])
    assert len(segs) == 1
    # 쉼 없이 이어지는 말은 15초를 넘으면 끊는다
    long = [w(i, i + 1, " 말") for i in range(20)]
    assert [round(s["end"] - s["start"]) for s in split_words(long)] == [16, 4]


def test_split_words_breaks_on_long_silence():
    segs = split_words([w(0, 1, " 질문"), w(4, 5, " 있나요")])
    assert [s["text"] for s in segs] == [" 질문", " 있나요"]


def test_auto_batch_size_depends_on_device_and_free_memory():
    from app.stt import auto_batch_size
    gb = 1024 ** 3
    assert auto_batch_size("cpu", None) == 0
    assert auto_batch_size("cuda", None) == 0
    assert auto_batch_size("cuda", 4 * gb) == 8
    assert auto_batch_size("cuda", 2 * gb) == 4
    assert auto_batch_size("cuda", gb // 2) == 0


def test_chunk_bounds_cut_long_audio_at_quiet_points():
    import numpy as np
    from app.stt import SR, chunk_bounds

    a = (np.random.default_rng(0).standard_normal(SR * 3130) * 0.1).astype(np.float32)
    a[SR * 605:SR * 606] = 0  # 10분 근처의 조용한 1초
    b = chunk_bounds(a)
    assert b[0][0] == 0 and b[-1][1] == len(a)
    assert all(b[i][1] == b[i + 1][0] for i in range(len(b) - 1))
    assert abs(b[0][1] / SR - 605.5) < 1
    assert all((y - x) / SR < 900 for x, y in b)
    assert chunk_bounds(np.zeros(SR * 100, np.float32)) == [(0, SR * 100)]
