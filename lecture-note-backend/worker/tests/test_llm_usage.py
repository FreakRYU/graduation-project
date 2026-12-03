from types import SimpleNamespace

from app.jobs import Reporter
from app.llm import Usage, who_answered


def resp(headers=None, model=""):
    return SimpleNamespace(_hidden_params={"additional_headers": headers or {}}, model=model)


def test_routed_via_header_wins():
    r = resp({"llm_provider-x-routed-via": "groq/llama-3.3-70b-versatile"}, model="auto:smart")
    assert who_answered(r, "openai/auto:smart") == ("groq", "llama-3.3-70b-versatile")


def test_direct_deployment_uses_its_provider():
    assert who_answered(resp(model="gemini-2.5-flash"), "gemini/gemini-2.5-flash") == ("gemini", "gemini-2.5-flash")
    assert who_answered(resp(model="qwen3.5:4b"), "ollama_chat/qwen3.5:4b") == ("ollama", "qwen3.5:4b")


def test_cache_hit_falls_back_to_model_field():
    r = resp({"llm_provider-x-routed-via": "cache"}, model="google/gemini-2.5-flash")
    assert who_answered(r, "openai/auto:fast") == ("google", "gemini-2.5-flash")


def test_usage_counts_and_reporter_sends_only_when_changed():
    u = Usage()
    u.add("google", "gemini-2.5-flash")
    u.add("groq", "llama")
    u.add("google", "gemini-2.5-flash")
    assert u.as_list()[0] == {"provider": "google", "model": "gemini-2.5-flash", "calls": 2}

    s = SimpleNamespace(server_url="http://x", internal_token="t")
    rep = Reporter(s, 1, u)
    sent = []

    class C:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def patch(self, url, json, headers):
            sent.append(json)

    import asyncio

    import app.jobs as jobs
    orig = jobs.httpx.AsyncClient
    jobs.httpx.AsyncClient = lambda **k: C()
    try:
        asyncio.run(rep.send(progress=0.5))
        asyncio.run(rep.send(progress=0.501))  # 모델도 진행도 거의 그대로 → 생략
        u.add("groq", "llama")
        asyncio.run(rep.send(progress=0.502))  # 새 모델 호출 → 바로 보낸다
    finally:
        jobs.httpx.AsyncClient = orig
    assert len(sent) == 2
    assert sent[0]["models"][1] == {"provider": "groq", "model": "llama", "calls": 1}
    assert {"provider": "groq", "model": "llama", "calls": 2} in sent[1]["models"]


def test_retries_without_response_format_when_no_route_supports_it():
    import asyncio

    from app.llm import GatewayConfig, GatewayLLM

    cfg = GatewayConfig(model_list=[], fallbacks=[], tasks={"default": "fast"}, local_group=None)
    llm = GatewayLLM(cfg)
    llm.config.model_list.append({"model_name": "fast", "litellm_params": {"model": "openai/auto:fast"}})
    seen = []

    class Router:
        async def acompletion(self, model, messages, **kw):
            seen.append("response_format" in kw)
            if "response_format" in kw:
                raise RuntimeError("All models exhausted: 38 platform cannot honor response_format")
            msg = SimpleNamespace(content='{"ok": true}')
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)], model="m", _hidden_params={})

    llm._router = Router()
    out = asyncio.run(llm.chat("segment", [{"role": "user", "content": "x"}], json_mode=True))
    assert out == '{"ok": true}' and seen == [True, False]
