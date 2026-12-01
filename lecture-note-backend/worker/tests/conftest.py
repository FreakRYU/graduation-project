import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.llm import FakeLLM, parse_json  # noqa: E402


def make_lines(n: int = 60, step: float = 20.0) -> list[dict]:
    """주제 A(0~)/B/C 가 차례로 나오는 가짜 전사. 줄 하나 = step 초."""
    topics = ["서브넷 마스크 개념", "AND 연산으로 네트워크 주소 구하기", "브로드캐스트 주소 계산"]
    lines = []
    for i in range(n):
        t = topics[min(i * len(topics) // n, len(topics) - 1)]
        lines.append({"line_no": i + 1, "start": i * step, "end": (i + 1) * step,
                      "text": f"{t} 설명 {i + 1}번째 문장입니다."})
    return lines


def note_handler(task: str, messages, json_mode: bool) -> str:
    """파이프라인 각 단계에 그럴듯한 응답을 주는 가짜 LLM."""
    user = messages[-1]["content"] if isinstance(messages[-1]["content"], str) else ""
    if task == "segment":
        nums = [int(x.split()[0]) for x in user.split("[L")[1:]]
        first = nums[0]
        third = len(nums) // 3
        return json.dumps({"sections": [
            {"start_line": first, "title": "서브넷 마스크"},
            {"start_line": first + third, "title": "네트워크 주소"},
            {"start_line": first + 2 * third, "title": "브로드캐스트 주소"}]}, ensure_ascii=False)
    if task == "section":
        # 일부러 Notion 비호환 제목(####)을 넣어 검증·수정 단계를 태운다
        return ("#### 핵심\n교수자는 먼저 개념을 설명했다.\n\n```python\nnet = ip & mask\nbc = net | ~mask\n```\n\n"
                "| a | b |\n|---|---|\n| 1 | 2 |")
    if task == "fix":
        md = user.split("[노트]\n", 1)[1]
        return md.replace("#### ", "### ")
    if task == "figure_plan":
        return json.dumps({"tool": "code", "idea": "AND 연산 코드"}, ensure_ascii=False)
    if task == "figure":
        return json.dumps({"language": "python", "title": "subnet.py",
                           "code": "net = ip & mask  # 네트워크 주소"}, ensure_ascii=False)
    if task == "summary":
        return "- 서브넷 마스크와 AND 연산\n- 브로드캐스트 주소"
    if task == "answer":
        return "서브넷 마스크와 IP 를 AND 연산하면 네트워크 주소가 나온다 [1]."
    return ""


@pytest.fixture
def fake_llm():
    return FakeLLM(note_handler)
