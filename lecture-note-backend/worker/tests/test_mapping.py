

def test_assign_slides_puts_each_page_in_one_section():
    from app.mapping import assign_slides
    # 2쪽은 0~100 구간에 40초, 100~200 구간에 70초 띄워져 있었다
    mapping = [{"start": 0, "end": 60, "page": 1}, {"start": 60, "end": 170, "page": 2}, {"start": 170, "end": 200, "page": 3}]
    secs = [{"start_sec": 0, "end_sec": 100}, {"start_sec": 100, "end_sec": 200}]
    a, b = assign_slides(mapping, secs)
    assert [f["page"] for f in a] == [1]
    assert [f["page"] for f in b] == [2, 3]
