"""E2E 테스트용 가짜 OpenAI 호환 LLM 서버 (freellmapi 자리에 둔다).

    uvicorn scripts.fake_llm_server:app --port 3001
    FREELLMAPI_BASE=http://127.0.0.1:3001/v1  FREELLMAPI_KEY=test

실제 모델 대신, 시스템 프롬프트를 보고 파이프라인 단계를 알아낸 뒤 형식에 맞는 응답을 돌려준다.
LiteLLM 라우터 → HTTP → 응답 파싱까지 실제 경로를 그대로 검증하는 용도다.
"""
import json
import re
import time

from fastapi import FastAPI, Request

app = FastAPI()
calls: list[str] = []


def _text(content) -> str:
    if isinstance(content, str):
        return content
    return " ".join(p.get("text", "") for p in content if isinstance(p, dict))


def respond(system: str, user: str) -> tuple[str, str]:
    if "섹션으로 나누는 조교" in system:
        nums = [int(n) for n in re.findall(r"\[L(\d+) ", user)]
        first = int(re.search(r"start_line 은 (\d+)", system).group(1))
        half = nums[len(nums) // 2] if len(nums) > 4 else None
        secs = [{"start_line": first, "title": "온라인 분반 운영 방식"}]
        if half and half > first:
            secs.append({"start_line": half, "title": "수업 진행과 소통 방법"})
        return "segment", json.dumps({"sections": secs}, ensure_ascii=False)
    if "마크다운 교정기" in system:
        return "fix", user.split("[노트]\n", 1)[1]
    if "그림을 기획하는 조교" in system:
        return "figure_plan", json.dumps({"tool": "code", "idea": "수업 운영 방식을 코드 박스로"}, ensure_ascii=False)
    if "코드 박스로 보여 주는 조교" in system:
        return "figure", json.dumps({"language": "python", "title": "예시", "code": "mode = 'online'  # 예시"},
                                    ensure_ascii=False)
    if "요약하는 조교" in system:
        return "summary", "- 신호및시스템 온라인 분반 운영 방식 소개함\n- 다음 시간 전에 확인할 것: 강의계획서"
    if "복습 도우미" in system:
        if "[1]" not in user:
            return "answer", "근거 부족"
        return "answer", "온라인 분반은 실험과목 등 일정 조정을 돕기 위해 열림 [1]."
    if "녹음 스크립트" in user:  # 섹션 정리 (수업 정리 프롬프트)
        lines = re.findall(r"^\[\d{2}:\d{2}:\d{2}\] (.+)$", user, re.M)[:6]
        body = "### 핵심 내용\n" + "\n".join(f"- {l.strip()}" for l in lines)
        # 일부러 규칙 위반(LaTeX, 볼드-괄호)을 넣어 검증·수정 루프를 태운다
        return "section", body + "\n- 비중 $\\uparrow$ **강의(Lecture)** 중심임 (강조)"
    return "other", "OK"


@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    msgs = body.get("messages", [])
    system = next((_text(m["content"]) for m in msgs if m["role"] == "system"), "")
    user = _text(msgs[-1]["content"]) if msgs else ""
    task, content = respond(system, user)
    calls.append(task)
    return {"id": f"fake-{len(calls)}", "object": "chat.completion", "created": int(time.time()),
            "model": "fake-model",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": len(user) // 2, "completion_tokens": len(content) // 2,
                      "total_tokens": (len(user) + len(content)) // 2}}


@app.get("/calls")
def get_calls():
    return {"calls": calls}
