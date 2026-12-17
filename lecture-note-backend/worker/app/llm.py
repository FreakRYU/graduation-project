"""LLM 게이트웨이.

모든 LLM 호출은 OpenAI 호환 chat 형식으로 통일하고 LiteLLM Router 를 거친다.
파이프라인 코드는 `LLM.chat(task, messages)` 만 알고, 어떤 공급자를 쓸지는 llm.yaml 이 정한다.
"""
from __future__ import annotations

import json
import logging
import os
import re
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Protocol

import yaml

log = logging.getLogger(__name__)

Messages = list[dict[str, Any]]


class LLMError(RuntimeError):
    pass


class LLM(Protocol):
    async def chat(self, task: str, messages: Messages, *, json_mode: bool = False,
                   temperature: float = 0.2, local_only: bool = False) -> str: ...


# ---------------------------------------------------------------- 어떤 모델이 답했나

class Usage:
    """작업 하나에서 답한 모델과 횟수. run_job 이 ContextVar 로 걸어 두면 chat() 이 채운다."""

    def __init__(self):
        self._calls: dict[tuple[str, str], int] = {}
        self.version = 0  # 바뀔 때마다 1씩 늘어 보고할 때가 됐는지 알 수 있다

    def add(self, provider: str, model: str) -> None:
        k = (provider or "unknown", model or "unknown")
        self._calls[k] = self._calls.get(k, 0) + 1
        self.version += 1

    def as_list(self) -> list[dict]:
        rows = sorted(self._calls.items(), key=lambda kv: (-kv[1], kv[0]))
        return [{"provider": p, "model": m, "calls": n} for (p, m), n in rows]


current_usage: ContextVar[Usage | None] = ContextVar("llm_usage", default=None)


def who_answered(resp: Any, deployment_model: str) -> tuple[str, str]:
    """응답에서 실제로 답한 공급자·모델을 꺼낸다.

    freellmapi 는 X-Routed-Via: <platform>/<model> 헤더로 알려 준다(LiteLLM 은 llm_provider- 를 붙여 넘긴다).
    헤더가 없으면 응답의 model, 그것도 없으면 배포 설정의 "공급자/모델" 을 쓴다.
    """
    hidden = getattr(resp, "_hidden_params", None) or {}
    headers = hidden.get("additional_headers") or hidden.get("headers") or {}
    via = ""
    for k, v in (headers.items() if isinstance(headers, dict) else []):
        if str(k).lower().endswith("x-routed-via"):
            via = str(v)
            break
    if via and "/" in via and via not in ("cache", "idempotency"):
        provider, model = via.split("/", 1)
        # "openrouter/free" 처럼 라우터가 모델을 고르는 경우, 응답의 model 이 실제로 답한 모델이다
        actual = str(getattr(resp, "model", "") or "")
        if re.search(r"(^|/)(free|auto)$", model) and "/" in actual and actual != model:
            model = actual
        return provider, model
    model = str(getattr(resp, "model", "") or "")
    if "/" in deployment_model and not deployment_model.startswith("openai/auto"):
        provider = deployment_model.split("/", 1)[0].replace("ollama_chat", "ollama")
        return provider, model.split("/", 1)[-1] or deployment_model.split("/", 1)[1]
    if "/" in model:
        provider, model = model.split("/", 1)
        return provider, model
    return "freellmapi", model or "auto"


# ---------------------------------------------------------------- LiteLLM

def _resolve_env(value: Any) -> tuple[Any, list[str]]:
    """'os.environ/NAME' 값을 실제 값으로 바꾼다. 없는 환경변수 이름 목록도 돌려준다."""
    missing: list[str] = []
    if isinstance(value, str) and value.startswith("os.environ/"):
        name = value.split("/", 1)[1]
        v = os.environ.get(name)
        if not v:
            missing.append(name)
        return v, missing
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            out[k], m = _resolve_env(v)
            missing += m
        return out, missing
    return value, missing


@dataclass
class GatewayConfig:
    model_list: list[dict]
    fallbacks: list[dict]
    tasks: dict[str, str]
    local_group: str | None
    router_settings: dict = field(default_factory=dict)
    disabled: dict[str, list[str]] = field(default_factory=dict)  # 그룹 -> 빠진 이유(없는 환경변수)

    @property
    def groups(self) -> set[str]:
        return {m["model_name"] for m in self.model_list}

    @classmethod
    def load(cls, path: Path) -> "GatewayConfig":
        raw = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
        models, disabled = [], {}
        for m in raw.get("model_list", []):
            params, missing = _resolve_env(m.get("litellm_params", {}))
            if missing:
                disabled.setdefault(m["model_name"], []).extend(missing)
                continue
            models.append({"model_name": m["model_name"], "litellm_params": params})
        groups = {m["model_name"] for m in models}
        rs = dict(raw.get("router_settings") or {})
        fallbacks = []
        for fb in rs.pop("fallbacks", []) or []:
            for src, dsts in fb.items():
                dsts = [d for d in dsts if d in groups]
                if src in groups and dsts:
                    fallbacks.append({src: dsts})
        local = raw.get("local_group")
        return cls(model_list=models, fallbacks=fallbacks, tasks=raw.get("tasks") or {},
                   local_group=local if local in groups else None, router_settings=rs, disabled=disabled)


class GatewayLLM:
    def __init__(self, config: GatewayConfig, timeout: float = 180.0):
        self.config = config
        self.timeout = timeout
        self._router = None
        if config.model_list:
            import litellm
            from litellm import Router

            litellm.drop_params = True  # 공급자가 지원하지 않는 옵션(response_format 등)은 버린다
            litellm.suppress_debug_info = True
            self._router = Router(model_list=config.model_list, fallbacks=config.fallbacks,
                                  num_retries=config.router_settings.get("num_retries", 1),
                                  timeout=config.router_settings.get("timeout", timeout))

    def _deployment_model(self, group: str) -> str:
        for m in self.config.model_list:
            if m["model_name"] == group:
                return str(m["litellm_params"].get("model", ""))
        return ""

    def describe(self) -> dict:
        return {"groups": sorted(self.config.groups), "fallbacks": self.config.fallbacks,
                "tasks": self.config.tasks, "local_group": self.config.local_group,
                "disabled": self.config.disabled}

    def _group_for(self, task: str, local_only: bool) -> str:
        if local_only:
            if not self.config.local_group:
                raise LLMError("외부 전송이 꺼져 있지만 사용할 수 있는 로컬 모델 그룹이 없습니다 (OLLAMA_BASE 확인)")
            return self.config.local_group
        group = self.config.tasks.get(task) or self.config.tasks.get("default")
        if group not in self.config.groups:
            # 설정된 그룹이 비활성이면 fallback 체인의 첫 활성 그룹을 쓴다
            for fb in self.config.fallbacks:
                if group in fb:
                    return fb[group][0]
            if self.config.groups:
                return sorted(self.config.groups)[0]
            raise LLMError("활성화된 LLM 배포가 없습니다. llm.yaml 의 환경변수를 설정하세요: "
                           + json.dumps(self.config.disabled, ensure_ascii=False))
        return group

    async def chat(self, task: str, messages: Messages, *, json_mode: bool = False,
                   temperature: float = 0.2, local_only: bool = False) -> str:
        if self._router is None:
            self._group_for(task, local_only)  # 친절한 오류 메시지
        group = self._group_for(task, local_only)
        kwargs: dict[str, Any] = {"temperature": temperature}
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if local_only:
            kwargs["fallbacks"] = []  # 외부 그룹으로 넘어가지 않게 한다
        try:
            try:
                resp = await self._router.acompletion(model=group, messages=messages, **kwargs)
            except Exception as e:
                # 키 없이 쓰는 무료 공급자는 대부분 response_format 을 못 받는다. 그 때문에 막혔으면
                # 옵션 없이 한 번 더 묻는다(응답의 JSON 은 parse_json 이 글 속에서 찾아낸다)
                if "response_format" not in kwargs or "response_format" not in str(e):
                    raise
                log.info("llm task=%s: response_format 을 받는 모델이 없어 옵션 없이 다시 묻는다", task)
                kwargs.pop("response_format")
                resp = await self._router.acompletion(model=group, messages=messages, **kwargs)
        except Exception as e:  # litellm 예외 종류가 많아 한 번에 감싼다
            raise LLMError(f"LLM call failed (task={task}, group={group}): {e}") from e
        content = resp.choices[0].message.content or ""
        hidden = getattr(resp, "_hidden_params", None) or {}
        deployment = str((hidden.get("litellm_model_name") or hidden.get("model") or ""))
        provider, used = who_answered(resp, deployment or self._deployment_model(group))
        usage = current_usage.get()
        if usage is not None:
            usage.add(provider, used)
        log.info("llm task=%s group=%s via=%s/%s chars=%d", task, group, provider, used, len(content))
        return strip_think(content)


# ---------------------------------------------------------------- 테스트용

class FakeLLM:
    """테스트용. handler(task, messages, json_mode) -> str"""

    def __init__(self, handler: Callable[[str, Messages, bool], str]):
        self.handler = handler
        self.calls: list[tuple[str, bool]] = []

    async def chat(self, task: str, messages: Messages, *, json_mode: bool = False,
                   temperature: float = 0.2, local_only: bool = False) -> str:
        self.calls.append((task, local_only))
        return self.handler(task, messages, json_mode)


# ---------------------------------------------------------------- 유틸

_THINK = re.compile(r"<think>.*?</think>", re.S)


def strip_think(text: str) -> str:
    """추론 모델(Qwen 등)의 <think> 블록을 지운다."""
    return _THINK.sub("", text).strip()


def parse_json(text: str) -> Any:
    """모델 응답에서 JSON 을 꺼낸다. ```json 코드 블록이나 앞뒤 설명문이 있어도 처리한다."""
    text = strip_think(text)
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    for open_, close in (("{", "}"), ("[", "]")):
        i, j = text.find(open_), text.rfind(close)
        if i != -1 and j > i:
            try:
                return json.loads(text[i:j + 1])
            except json.JSONDecodeError:
                continue
    raise ValueError("no JSON object found in model output")


_gateway: GatewayLLM | None = None


def get_llm() -> GatewayLLM:
    global _gateway
    if _gateway is None:
        from .config import get_settings

        s = get_settings()
        _gateway = GatewayLLM(GatewayConfig.load(s.llm_config), timeout=s.llm_timeout_sec)
    return _gateway
