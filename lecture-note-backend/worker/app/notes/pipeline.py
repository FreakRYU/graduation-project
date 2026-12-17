"""노트 생성 파이프라인.

mode="pipeline" (기본, 5단계)
  1 시간대 분류 : 줄 번호 전사본 + 슬라이드 제목 → LLM 이 섹션 시작 줄 번호·제목을 JSON 으로 → 코드 검사, 실패 시 재요청
  2 구간별 정리 : 섹션 전사 + 매핑된 쪽 텍스트 → 섹션 노트 (병렬)
  3 검증·수정   : 코드가 Notion 호환·수업 정리 규칙(표 <br>, LaTeX, 볼드) 검사 → LLM 은 오류 부분만 수정 (최대 3회)
  4 시각화      : 구간마다 그림 도구(AntV Infographic·Typst·Penrose·코드 박스)를 고르고 그 문법으로 그린다
  5 합치기      : '## [HH:MM:SS ~ HH:MM:SS] 제목' + 본문 + '---' 를 코드로 병합, 전체 요약만 LLM

mode="single"
  수업 정리 프롬프트 원문 전체에 녹음 스크립트를 붙여 한 번에 생성한 뒤, '## [시간] 제목' 으로 섹션을 다시 나눠
  3~5단계를 똑같이 적용한다. (프롬프트·모델 비교 실험용)
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from dataclasses import dataclass, field
from typing import Callable

from ..figures import TOOLS as FIGURE_TOOLS
from ..figures import FigureError, render_figure
from ..llm import LLM, LLMError, parse_json
from ..mapping import assign_slides, pages_for_range
from ..textproc import fmt_hms, parse_hms
from . import prompts
from .signals import figure_signals
from .checks import (autofix_markdown, bulletize, fix_is_better, mathify, check_markdown, check_svg, fixed_sections, merge_short_tail,
                     repair_sections, strip_outer_fence, validate_sections)

log = logging.getLogger(__name__)

StageFn = Callable[[str, float], None]  # (stage, 0..1 within stage)


@dataclass
class NoteContext:
    course: str
    lecture_title: str
    session_no: int
    lines: list[dict]
    pages: list[dict]                 # [{"page_no","text"}]
    mapping: list[dict]               # mapping.map_slides 결과
    local_only: bool = False


@dataclass
class NoteOptions:
    mode: str = "pipeline"            # pipeline | single
    min_section_sec: float = 180.0
    block_chars: int = 16000
    concurrency: int = 4
    max_fix_rounds: int = 3
    svg_enabled: bool = True
    # 시간대 제목 아래에 무엇을 둘지: slides(그 시간에 띄운 슬라이드, 기본) / generated(도구로 그린 도식) / both / none
    figure_mode: str = "slides"
    figure_tools: tuple[str, ...] = FIGURE_TOOLS   # 쓸 그림 도구 (app/figures)
    figure_fix_rounds: int = 3                   # 도구 오류를 LLM 에 돌려줘 고치는 횟수
    figure_icons: bool = True                    # AntV 아이콘 (키워드가 아이콘 검색 서비스로 나감)
    segment_retries: int = 2


@dataclass
class NoteResult:
    sections: list[dict]
    summary_md: str
    full_md: str
    meta: dict = field(default_factory=dict)


def slide_markdown(slides: list[dict]) -> str:
    """시간대 제목 아래에 둘 슬라이드 이미지 줄. 주소 'slide:{쪽}' 은 화면·내보내기에서 실제 이미지 주소로 바꾼다."""
    return "\n".join(f"![{s['page']}쪽 · {fmt_hms(s['start'])}](slide:{s['page']})" for s in slides)


def _numbered(lines: list[dict]) -> str:
    return "\n".join(f"[L{l['line_no']} {fmt_hms(l['start'])}] {l['text']}" for l in lines)


def _timed(lines: list[dict]) -> str:
    return "\n".join(f"[{fmt_hms(l['start'])}] {l['text']}" for l in lines)


def slide_titles(pages: list[dict]) -> str:
    """쪽마다 첫 줄(대개 슬라이드 제목). 섹션 경계의 1차 기준."""
    out = []
    for p in pages:
        first = next((ln.strip() for ln in p["text"].splitlines() if ln.strip()), "")
        if first:
            out.append(f"{p['page_no']}쪽: {first[:60]}")
    return "\n".join(out) or "(강의자료 없음)"


def _blocks(lines: list[dict], max_chars: int) -> list[list[dict]]:
    blocks, cur, size = [], [], 0
    for l in lines:
        n = len(l["text"]) + 20
        if cur and size + n > max_chars:
            blocks.append(cur)
            cur, size = [], 0
        cur.append(l)
        size += n
    if cur:
        blocks.append(cur)
    return blocks


_SECTION_HEAD = re.compile(r"^##\s*\[\s*(\d{1,2}(?::\d{2}){1,2})\s*~\s*(\d{1,2}(?::\d{2}){1,2})\s*\]\s*(.+?)\s*$", re.M)


def split_single_output(md: str, lines: list[dict]) -> list[dict]:
    """single 모드 결과를 '## [시작 ~ 끝] 제목' 기준으로 섹션으로 나누고 줄 번호 범위를 붙인다."""
    md = strip_outer_fence(md)
    heads = list(_SECTION_HEAD.finditer(md))
    secs = []
    for i, h in enumerate(heads):
        body = md[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(md)].strip()
        body = re.sub(r"\n?^---\s*$", "", body, flags=re.M).strip()
        start, end = parse_hms(h.group(1)), parse_hms(h.group(2))
        secs.append({"title": h.group(3), "start_sec_hint": start, "end_sec_hint": end, "markdown": body})
    if not secs:
        return []
    # 시각 → 가장 가까운 줄 번호. 시작 줄은 증가하도록 보정
    out, prev = [], 0
    for i, s in enumerate(secs):
        line = min(lines, key=lambda l: abs(l["start"] - s["start_sec_hint"]))["line_no"]
        line = lines[0]["line_no"] if i == 0 else max(line, prev + 1)
        prev = line
        out.append({**s, "start_line": min(line, lines[-1]["line_no"])})
    by_no = {l["line_no"]: l for l in lines}
    result = []
    for i, s in enumerate(out):
        end_line = out[i + 1]["start_line"] - 1 if i + 1 < len(out) else lines[-1]["line_no"]
        if end_line < s["start_line"]:
            continue
        result.append({"ord": len(result) + 1, "title": s["title"], "start_line": s["start_line"],
                       "end_line": end_line, "start_sec": by_no[s["start_line"]]["start"],
                       "end_sec": by_no[end_line]["end"], "markdown": s["markdown"]})
    return result


class NotePipeline:
    def __init__(self, llm: LLM, opts: NoteOptions | None = None, on_stage: StageFn | None = None,
                 render: Callable[[str, str], str] | None = None):
        self.llm = llm
        self.render_figure = render or render_figure
        self.o = opts or NoteOptions()
        self.on_stage = on_stage or (lambda stage, p: None)
        self.meta: dict = {"mode": self.o.mode, "segment_attempts": 0, "fix_rounds": {}, "svg": {},
                           "fallbacks": []}

    async def _chat(self, task: str, system: str | None, user: str, ctx: NoteContext, *, json_mode=False) -> str:
        msgs = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": user}]
        return await self.llm.chat(task, msgs, json_mode=json_mode, local_only=ctx.local_only)

    # ------------------------------------------------------------ 1
    async def segment(self, ctx: NoteContext) -> list[dict]:
        self.on_stage("segment", 0.0)
        blocks = _blocks(ctx.lines, self.o.block_chars)
        sem = asyncio.Semaphore(self.o.concurrency)
        done = 0

        async def one(block: list[dict]) -> list[dict]:
            nonlocal done
            async with sem:
                out = await self._segment_block(ctx, block)
            done += 1
            self.on_stage("segment", done / len(blocks))
            return out

        # 블록끼리는 독립적이라 병렬로 보낸다. 블록 경계에서 잘린 주제는 아래 보정 단계에서 합쳐진다
        raw = [s for part in await asyncio.gather(*(one(b) for b in blocks)) for s in part]
        self.meta["segment_blocks"] = len(blocks)
        secs, errors = validate_sections(raw, ctx.lines, self.o.min_section_sec)
        if errors:
            log.info("segment validation after blocks: %s", errors[:3])
            secs = repair_sections(secs or raw, ctx.lines, self.o.min_section_sec) if (secs or raw) else []
            if not secs:
                self.meta["fallbacks"].append("fixed_sections")
                secs = fixed_sections(ctx.lines)
        # 블록 안에서는 마지막 구간이 짧아도 허용했지만, 강의 전체의 마지막 구간은 여기서 합친다
        return merge_short_tail(secs, self.o.min_section_sec)

    async def _segment_block(self, ctx: NoteContext, block: list[dict]) -> list[dict]:
        system = prompts.segment_system(block[0]["line_no"])
        user = (f"과목: {ctx.course}\n회차 제목: {ctx.lecture_title}\n\n[강의자료 쪽별 제목]\n{slide_titles(ctx.pages)}"
                f"\n\n[녹음 스크립트]\n{_numbered(block)}")
        feedback = ""
        last: list[dict] = []
        for attempt in range(self.o.segment_retries + 1):
            self.meta["segment_attempts"] += 1
            try:
                out = await self._chat("segment", system, user + feedback, ctx, json_mode=True)
                data = parse_json(out)
                raw = data.get("sections", data) if isinstance(data, dict) else data
                if not isinstance(raw, list):
                    raise ValueError("sections 가 배열이 아님")
            except (ValueError, LLMError) as e:
                if isinstance(e, LLMError) and attempt == self.o.segment_retries:
                    raise
                feedback = f"\n\n[이전 출력 오류] {e}. 지정한 JSON 형식으로만 다시 출력하라."
                continue
            secs, errors = validate_sections(raw, block, self.o.min_section_sec)
            last = raw
            if not errors:
                return [{"start_line": s["start_line"], "title": s["title"]} for s in secs]
            feedback = "\n\n[이전 출력의 문제]\n- " + "\n- ".join(errors[:10]) + "\n문제를 고쳐 JSON 을 다시 출력하라."
        return last  # 검사를 통과하지 못한 결과는 segment() 에서 코드로 보정한다

    def _page_text(self, ctx: NoteContext, pages: list[int], limit: int = 1500) -> str:
        by_no = {p["page_no"]: p for p in ctx.pages}
        return "\n\n".join(f"<{p}쪽>\n{by_no[p]['text'][:limit]}" for p in pages if p in by_no) or "(없음)"

    # ------------------------------------------------------------ 2
    async def write_sections(self, ctx: NoteContext, secs: list[dict]) -> list[dict]:
        sem = asyncio.Semaphore(self.o.concurrency)
        system = prompts.section_system()
        done = 0

        async def one(sec: dict) -> dict:
            nonlocal done
            pages = pages_for_range(ctx.mapping, sec["start_line"], sec["end_line"])
            seg_lines = [l for l in ctx.lines if sec["start_line"] <= l["line_no"] <= sec["end_line"]]
            user = prompts.SECTION_USER.format(course=ctx.course, lecture_title=ctx.lecture_title,
                                               start=fmt_hms(sec["start_sec"]), end=fmt_hms(sec["end_sec"]),
                                               title=sec["title"], pages=self._page_text(ctx, pages),
                                               transcript=_timed(seg_lines))
            async with sem:
                md = await self._chat("section", system, user, ctx)
            done += 1
            self.on_stage("sections", done / len(secs))
            return {**sec, "pages": pages, "markdown": strip_outer_fence(md)}

        self.on_stage("sections", 0.0)
        out = list(await asyncio.gather(*(one(s) for s in secs)))
        for s, slides in zip(out, assign_slides(ctx.mapping, out)):
            s["slides"] = slides
        return out

    async def write_single(self, ctx: NoteContext) -> list[dict]:
        self.on_stage("sections", 0.0)
        all_pages = [p["page_no"] for p in ctx.pages]
        out = await self._chat("section", None, prompts.single_prompt(
            ctx.course, ctx.lecture_title, self._page_text(ctx, all_pages, 1200), _timed(ctx.lines)), ctx)
        secs = split_single_output(out, ctx.lines)
        if not secs:
            raise LLMError("single 모드 출력에서 '## [시작 ~ 끝] 제목' 형식의 섹션을 찾지 못했습니다")
        for s in secs:
            s["pages"] = pages_for_range(ctx.mapping, s["start_line"], s["end_line"])
        for s, slides in zip(secs, assign_slides(ctx.mapping, secs)):
            s["slides"] = slides
        self.on_stage("sections", 1.0)
        return secs

    # ------------------------------------------------------------ 3
    async def verify(self, ctx: NoteContext, secs: list[dict]) -> list[dict]:
        self.on_stage("verify", 0.0)

        async def one(sec: dict) -> dict:
            md = mathify(bulletize(sec["markdown"]))
            rounds = 0
            errors = check_markdown(md, section_body=True)
            while errors and rounds < self.o.max_fix_rounds:
                rounds += 1
                try:
                    fixed = strip_outer_fence(await self._chat(
                        "fix", prompts.FIX_SYSTEM,
                        prompts.FIX_USER.format(errors="\n".join(f"- {e}" for e in errors[:30]), markdown=md), ctx))
                except LLMError as e:
                    # 고치기는 덤이다. 무료 AI 가 막혀도 노트 전체를 버리지 않고 아래 기계 보정으로 넘어간다
                    log.warning("fix call failed for section %s, using autofix: %s", sec["ord"], e)
                    break
                fixed = bulletize(fixed)
                fixed_errors = check_markdown(fixed, section_body=True)
                if not fix_is_better(md, fixed, errors, fixed_errors):
                    # 더 나빠진 고침은 버리고 처음 글을 기계 보정한다
                    log.info("fix for section %s rejected (%d → %d chars)", sec["ord"], len(md), len(fixed))
                    break
                md, errors = fixed, fixed_errors
            if errors:
                md = autofix_markdown(md, section_body=True)
            md = mathify(bulletize(md))
            self.meta["fix_rounds"][str(sec["ord"])] = {"rounds": rounds,
                                                        "remaining": check_markdown(md, section_body=True)}
            return {**sec, "markdown": md}

        out = list(await asyncio.gather(*(one(s) for s in secs)))
        self.on_stage("verify", 1.0)
        return out

    # ------------------------------------------------------------ 4
    async def visualize(self, ctx: NoteContext, secs: list[dict]) -> list[dict]:
        """구간마다 그림 도구 하나를 고르고(기획), 그 도구의 문법으로 원본을 쓰게 한 뒤 도구가 SVG 로 그린다.
        도구가 오류를 내면 오류 메시지를 돌려줘 원본을 고치게 한다 (최대 figure_fix_rounds 회)."""
        if not self.o.svg_enabled or self.o.figure_mode not in ("generated", "both"):
            return secs
        sem = asyncio.Semaphore(self.o.concurrency)
        self.on_stage("visualize", 0.0)
        self.meta.setdefault("figures", {})

        async def one(sec: dict) -> dict:
            key = str(sec["ord"])
            md = sec["markdown"][:4000]
            signals = figure_signals(md)
            async with sem:
                try:
                    plan = parse_json(await self._chat(
                        "figure_plan", prompts.FIGURE_PLAN_SYSTEM,
                        f"구간 제목: {sec['title']}\n\n[구간 신호]\n{signals.describe()}\n\n[구간 노트]\n{md}", ctx))
                    # json_mode 는 쓰지 않는다: 무료 경로의 절반이 response_format 을 못 받아 한도가 빨리 찬다.
                    # 프롬프트가 JSON 만 내게 하고, parse_json 이 앞뒤 설명·코드 블록을 걷어 낸다
                except (ValueError, LLMError) as e:
                    self.meta["svg"][key] = f"error: {e}"
                    return sec
            tool = plan.get("tool") if isinstance(plan, dict) else None
            if tool == "code" and not signals.has_code:
                # 노트에 코드가 거의 없는데 code 를 고르면 코드를 지어낸다 (시험 안내에 GDB 예시 등)
                tool = "infographic"
            if tool not in self.o.figure_tools:
                self.meta["svg"][key] = "skipped" if tool in (None, "none") else f"skipped: tool {tool} disabled"
                return sec
            base = prompts.FIGURE_USER.format(title=sec["title"], idea=plan.get("idea", ""), markdown=md)
            user, source, error = base, "", ""
            for attempt in range(1 + self.o.figure_fix_rounds):
                async with sem:
                    try:
                        source = strip_outer_fence(await self._chat(
                            "figure", prompts.FIGURE_SYSTEMS[tool], user, ctx))
                    except LLMError as e:
                        error = str(e)
                        break
                if tool == "infographic" and (ctx.local_only or not self.o.figure_icons):
                    # 아이콘 키워드는 AntV 아이콘 검색 서비스로 나가므로, 외부 전송을 끈 강의에서는 뺀다
                    source = re.sub(r"^\s*icon\s.*\n?", "", source, flags=re.M)
                try:
                    svg = await asyncio.to_thread(self.render_figure, tool, source)
                    errors = check_svg(svg, trusted_renderer=True)
                    if errors:
                        raise FigureError(f"SVG 검사 실패: {errors[:3]}")
                except FigureError as e:
                    error = str(e)
                    user = base + "\n\n" + prompts.FIGURE_FIX_USER.format(source=source[:6000], error=error)
                    continue
                self.meta["svg"][key] = f"ok: {tool}" + (f" (고침 {attempt}회)" if attempt else "")
                self.meta["figures"][key] = {"tool": tool, "idea": plan.get("idea", ""), "source": source}
                return {**sec, "svg": svg}
            self.meta["svg"][key] = f"failed: {tool}: {error[:300]}"
            return sec

        out = list(await asyncio.gather(*(one(s) for s in secs)))
        self.on_stage("visualize", 1.0)
        return out

    # ------------------------------------------------------------ 5
    async def merge(self, ctx: NoteContext, secs: list[dict]) -> tuple[str, str]:
        self.on_stage("merge", 0.0)
        digest = "\n\n".join(f"[{fmt_hms(s['start_sec'])} ~ {fmt_hms(s['end_sec'])}] {s['title']}\n"
                             f"{s['markdown'][:2500]}" for s in secs)
        summary = strip_outer_fence(await self._chat(
            "summary", prompts.SUMMARY_SYSTEM,
            f"과목: {ctx.course}\n회차: {ctx.session_no}회차 {ctx.lecture_title}\n\n{digest}", ctx))
        if check_markdown(summary, section_body=True):
            summary = autofix_markdown(summary, section_body=True)
        parts = [f"# {ctx.session_no}회차 {ctx.lecture_title}", "", "## 전체 요약", "", summary, "", "---", ""]
        for s in secs:
            # 수업 정리 규칙 3: '## [HH:MM:SS ~ HH:MM:SS] 제목', 섹션 끝마다 '---'
            parts += [f"## [{fmt_hms(s['start_sec'])} ~ {fmt_hms(s['end_sec'])}] {s['title']}", ""]
            # 그림은 시간대 제목 바로 아래에 둔다: 본문을 읽기 전에 구간 전체 구조를 먼저 보게 한다
            if self.o.figure_mode in ("slides", "both") and s.get("slides"):
                parts += [slide_markdown(s["slides"]), ""]
            if s.get("svg"):
                parts += ["*(그림: 웹 화면에서 표시)*", ""]
            parts += [s["markdown"], "", "---", ""]
        self.on_stage("merge", 1.0)
        return summary, "\n".join(parts).strip() + "\n"

    async def run(self, ctx: NoteContext) -> NoteResult:
        if self.o.mode == "single":
            secs = await self.write_single(ctx)
        else:
            secs = await self.segment(ctx)
            secs = await self.write_sections(ctx, secs)
        secs = await self.verify(ctx, secs)
        secs = await self.visualize(ctx, secs)
        summary, full = await self.merge(ctx, secs)
        self.meta["sections"] = len(secs)
        return NoteResult(sections=secs, summary_md=summary, full_md=full, meta=json.loads(json.dumps(self.meta)))
