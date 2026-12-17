"""코드로 하는 검사: 시간대 분류 결과, Notion 호환 마크다운, SVG."""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET

# ------------------------------------------------------------ 1단계: 구간 경계


def validate_sections(raw: list[dict], lines: list[dict], min_sec: float) -> tuple[list[dict], list[str]]:
    """LLM 이 낸 [{"start_line","title"}] 를 검사한다. (정규화 결과, 오류 목록)"""
    errors: list[str] = []
    if not lines:
        return [], ["empty transcript"]
    by_no = {l["line_no"]: l for l in lines}
    first, last = lines[0]["line_no"], lines[-1]["line_no"]
    secs = []
    for i, s in enumerate(raw or []):
        try:
            start = int(s["start_line"])
        except (KeyError, TypeError, ValueError):
            errors.append(f"구간 {i + 1}: start_line 이 정수가 아님")
            continue
        title = str(s.get("title", "")).strip()
        if start not in by_no:
            errors.append(f"구간 {i + 1}: 존재하지 않는 줄 번호 {start}")
            continue
        if not title:
            errors.append(f"구간 {i + 1}: 제목이 비어 있음")
        secs.append({"start_line": start, "title": title or "제목 없음"})
    if not secs:
        return [], errors or ["구간이 없음"]
    if secs[0]["start_line"] != first:
        errors.append(f"첫 구간은 줄 {first} 에서 시작해야 함 (현재 {secs[0]['start_line']})")
    for a, b in zip(secs, secs[1:]):
        if b["start_line"] <= a["start_line"]:
            errors.append(f"줄 번호가 증가하지 않음: {a['start_line']} -> {b['start_line']}")
    if errors:
        return secs, errors
    out = _with_bounds(secs, lines, last)
    for s in out[:-1]:  # 마지막 구간은 짧아도 허용
        if s["end_sec"] - s["start_sec"] < min_sec:
            errors.append(f"'{s['title']}' 구간이 {int(s['end_sec'] - s['start_sec'])}초로 최소 길이({int(min_sec)}초) 미만")
    return out, errors


def _with_bounds(secs: list[dict], lines: list[dict], last: int) -> list[dict]:
    by_no = {l["line_no"]: l for l in lines}
    out = []
    for i, s in enumerate(secs):
        end_line = secs[i + 1]["start_line"] - 1 if i + 1 < len(secs) else last
        out.append({"ord": i + 1, "title": s["title"], "start_line": s["start_line"], "end_line": end_line,
                    "start_sec": by_no[s["start_line"]]["start"], "end_sec": by_no[end_line]["end"]})
    return out


def repair_sections(secs: list[dict], lines: list[dict], min_sec: float) -> list[dict]:
    """재요청으로도 안 고쳐지면 코드로 고친다: 정렬·중복 제거, 첫 줄 고정, 짧은 구간은 앞 구간에 합친다."""
    first, last = lines[0]["line_no"], lines[-1]["line_no"]
    valid = {l["line_no"] for l in lines}
    uniq: dict[int, str] = {}
    for s in secs:
        if s["start_line"] in valid:
            uniq.setdefault(s["start_line"], s["title"])
    starts = sorted(uniq)
    if not starts:
        return fixed_sections(lines)
    if starts[0] != first:  # 첫 경계를 전사 첫 줄로 당긴다
        uniq[first] = uniq.pop(starts[0])
        starts = sorted(uniq)
    merged = [{"start_line": starts[0], "title": uniq[starts[0]]}]
    by_no = {l["line_no"]: l for l in lines}
    for st in starts[1:]:
        if by_no[st]["start"] - by_no[merged[-1]["start_line"]]["start"] < min_sec:
            continue  # 앞 구간이 아직 짧으면 경계를 버리고 합친다
        merged.append({"start_line": st, "title": uniq[st]})
    return merge_short_tail(_with_bounds(merged, lines, last), min_sec)


def merge_short_tail(out: list[dict], min_sec: float) -> list[dict]:
    """강의 전체의 마지막 구간이 너무 짧으면(끝인사 몇 초 등) 앞 구간에 붙인다."""
    if len(out) > 1 and out[-1]["end_sec"] - out[-1]["start_sec"] < min_sec / 2:
        out[-2]["end_line"], out[-2]["end_sec"] = out[-1]["end_line"], out[-1]["end_sec"]
        out.pop()
    return out


def fixed_sections(lines: list[dict], every_sec: float = 600.0) -> list[dict]:
    """최후 수단: 일정 시간마다 자른다."""
    secs, t0 = [], None
    for l in lines:
        if t0 is None or l["start"] - t0 >= every_sec:
            secs.append({"start_line": l["line_no"], "title": f"{int(l['start'] // 60)}분부터"})
            t0 = l["start"]
    return _with_bounds(secs, lines, lines[-1]["line_no"])


# ------------------------------------------------------------ 3단계: Notion 호환 마크다운

_HTML = re.compile(r"</?(div|span|p|br|img|table|tr|td|th|font|b|i|u|sup|sub|details|summary)\b[^>]*>", re.I)
_TABLE_SEP = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$")


_LATEX_CMD = re.compile(r"\\(uparrow|downarrow|leftarrow|rightarrow|Leftarrow|Rightarrow|leftrightarrow|"
                        r"times|cdot|le|ge|leq|geq|neq|approx|infty|pi|alpha|beta|theta|lambda|mu|sigma|omega|"
                        r"sum|int|frac|sqrt|mathrm|text|subset|supset|in|to)\b")
_INLINE_MATH = re.compile(r"(?<![\\$])\$(?!\s)([^$\n]{1,200}?)(?<!\s)\$(?!\d)")
_ARROW_ONLY = re.compile(r"^\s*\\(uparrow|downarrow|leftarrow|rightarrow|Leftarrow|Rightarrow|leftrightarrow|to)\s*$")
_BOLD = re.compile(r"\*\*([^*\n]+?)\*\*")
_EDGE_PUNCT = "()[]\"'“”‘’「」『』<>"


def strip_outer_fence(md: str) -> str:
    """모델이 전체를 ```markdown ... ``` 로 감싸 보낸 경우 벗긴다."""
    t = md.strip()
    m = re.match(r"^```[a-zA-Z]*\n(.*)\n```$", t, re.S)
    return m.group(1).strip() if m else t


def check_markdown(md: str, *, section_body: bool = False) -> list[str]:
    """Notion 호환 + 수업 정리 규칙(4·5번) 검사. section_body=True 면 #·## 제목과 --- 도 금지."""
    errors: list[str] = []
    if not md.strip():
        return ["노트가 비어 있음"]
    lines = md.splitlines()
    in_code = False
    fence_line = 0
    table: list[tuple[int, str]] = []

    def flush_table():
        if len(table) < 2:
            table.clear()
            return
        n0, head = table[0]
        if not _TABLE_SEP.match(table[1][1]):
            errors.append(f"{n0}행: 표의 두 번째 줄에 구분선(|---|)이 없음")
        cols = _cols(head)
        for n, row in table[1:]:
            if _cols(row) != cols:
                errors.append(f"{n}행: 표 열 개수가 머리글({cols})과 다름({_cols(row)})")
        table.clear()

    for n, line in enumerate(lines, start=1):
        if line.strip().startswith("```"):
            in_code, fence_line = (not in_code), n
            continue
        if in_code:
            continue
        if line.strip().startswith("|"):
            table.append((n, line))
            continue
        flush_table()
        _check_line(n, line, errors, section_body)
    flush_table()
    for n, line in table_lines(lines):
        _check_line(n, line, errors, section_body, in_table=True)
    if in_code:
        errors.append(f"{fence_line}행: 코드 블록(```)이 닫히지 않음")
    if sum(1 for l in lines if l.strip() == "$$") % 2:
        errors.append("블록 수식($$)이 닫히지 않음")
    return errors


def table_lines(lines: list[str]):
    in_code = False
    for n, line in enumerate(lines, start=1):
        if line.strip().startswith("```"):
            in_code = not in_code
        elif not in_code and line.strip().startswith("|"):
            yield n, line


def _check_line(n: int, line: str, errors: list[str], section_body: bool, in_table: bool = False) -> None:
    m = re.match(r"^(#{1,6})\s", line)
    if m and len(m.group(1)) > 3:
        errors.append(f"{n}행: Notion 은 제목을 ### 까지만 지원함 ({m.group(1)})")
    if m and section_body and len(m.group(1)) < 3:
        errors.append(f"{n}행: 섹션 본문에서는 #·## 제목을 쓰지 말고 ### 만 쓸 것")
    if section_body and line.strip() == "---":
        errors.append(f"{n}행: 섹션 구분선(---)은 시스템이 붙이므로 본문에 쓰지 말 것")
    if re.search(r"<br\s*/?>", line, re.I):
        errors.append(f"{n}행: <br> 태그 금지. 표 안 구분은 ' / ' 로 한 줄에 쓸 것")
    elif _HTML.search(line):
        errors.append(f"{n}행: HTML 태그 사용 금지")
    outside = _INLINE_MATH.sub("", line.replace("$$", ""))
    if _LATEX_CMD.search(outside):
        errors.append(f"{n}행: LaTeX 명령은 $…$ 안에만 쓸 것 (수식이 아니면 ↑ ← → 같은 일반 기호로)")
    for m in _INLINE_MATH.finditer(line):
        if _ARROW_ONLY.match(m.group(1)):
            errors.append(f"{n}행: 화살표 하나는 수식 없이 → ← ↑ 기호로 쓸 것 ({m.group(0)})")
    for b in _BOLD.finditer(line):
        inner = b.group(1)
        if inner[0] in _EDGE_PUNCT or inner[-1] in _EDGE_PUNCT:
            errors.append(f"{n}행: 볼드가 괄호·따옴표와 맞닿음 ({b.group(0)}). 안쪽 단어만 볼드 처리할 것")
    if in_table and "```" in line:
        errors.append(f"{n}행: 표 안 코드 블록 지양")


def _cols(row: str) -> int:
    r = row.strip()
    if r.startswith("|"):
        r = r[1:]
    if r.endswith("|"):
        r = r[:-1]
    return len(r.split("|"))


_LATEX_MAP = {"uparrow": "↑", "downarrow": "↓", "leftarrow": "←", "rightarrow": "→", "Leftarrow": "⇐",
              "Rightarrow": "⇒", "leftrightarrow": "↔", "times": "×", "cdot": "·", "le": "≤", "leq": "≤",
              "ge": "≥", "geq": "≥", "neq": "≠", "approx": "≈", "infty": "∞", "pi": "π", "alpha": "α",
              "beta": "β", "theta": "θ", "lambda": "λ", "mu": "μ", "sigma": "σ", "omega": "ω", "sum": "Σ",
              "int": "∫", "subset": "⊂", "supset": "⊃", "in": "∈", "to": "→"}


def _delatex(s: str) -> str:
    s = re.sub(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", s)
    s = re.sub(r"\\sqrt\{([^{}]*)\}", r"√(\1)", s)
    s = re.sub(r"\\(?:mathrm|text)\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\([A-Za-z]+)\b", lambda m: _LATEX_MAP.get(m.group(1), m.group(1)), s)
    s = re.sub(r"\^\{([^{}]*)\}", r"^\1", s)
    s = re.sub(r"_\{([^{}]*)\}", r"_\1", s)
    return s


def _fix_bold(line: str) -> str:
    def repl(m: re.Match) -> str:
        inner = m.group(1)
        lead = re.match(rf"^[{re.escape(_EDGE_PUNCT)}]*", inner).group(0)
        trail = re.search(rf"[{re.escape(_EDGE_PUNCT)}]*$", inner).group(0)
        core = inner[len(lead):len(inner) - len(trail)] if trail else inner[len(lead):]
        # **크기(Size)** → **크기**(Size): 첫 괄호·따옴표 앞까지만 볼드
        k = next((i for i, ch in enumerate(core) if ch in _EDGE_PUNCT), None)
        if trail and k is not None and k > 0:
            return f"{lead}**{core[:k]}**{core[k:]}{trail}"
        return f"{lead}**{core}**{trail}" if core else inner

    return _BOLD.sub(repl, line)


def autofix_markdown(md: str, *, section_body: bool = False) -> str:
    """LLM 수정이 끝내 실패했을 때의 기계적 보정."""
    out = []
    for line in strip_outer_fence(md).splitlines():
        line = re.sub(r"^#{4,6}\s", "### ", line)
        if section_body:
            line = re.sub(r"^#{1,2}\s", "### ", line)
            if line.strip() == "---":
                continue
        line = re.sub(r"\s*<br\s*/?>\s*", " / ", line, flags=re.I)
        line = _HTML.sub("", line)
        # 수식($…$)은 두고, 화살표 하나뿐인 수식과 $ 밖에 나온 LaTeX 명령만 일반 기호로 바꾼다
        line = _INLINE_MATH.sub(lambda m: _delatex(m.group(1)) if _ARROW_ONLY.match(m.group(1)) else m.group(0), line)
        parts = re.split(r"(\$\$|(?<![\\$])\$(?!\s)[^$\n]{1,200}?(?<!\s)\$(?!\d))", line)
        line = "".join(p if p.startswith("$") else (_delatex(p) if _LATEX_CMD.search(p) else p) for p in parts)
        out.append(_fix_bold(line))
    text = "\n".join(out)
    if sum(1 for l in out if l.strip().startswith("```")) % 2:
        text += "\n```"
    return text


_BLOCK_START = re.compile(r"^(#{1,6}\s|[-*+]\s|\d+[.)]\s|\||>|```|---\s*$|!\[)")


# 문장으로 끝나는 줄: "~임/함/됨/음/다/요" 나 마침표·쌍점 (끝의 "(강조)" 는 떼고 본다)
_SENTENCE_END = re.compile(r"([.:!?。]|[임함됨음다요])$")


def _looks_like_title(s: str) -> bool:
    core = re.sub(r"\s*\((강조|중요)\)\s*$", "", s).strip()
    return 0 < len(core) <= 40 and "**" not in core and ":" not in core and not _SENTENCE_END.search(core)


def bulletize(md: str) -> str:
    """글머리표 없이 쓴 줄글을 글머리표로 바꾼다 (규칙 7). 모델마다 줄글로 쓰는 섹션이 섞여
    화면에서 줄이 한 문단으로 붙어 보이는 것을 막는다. 들여쓴 줄(목록 이어짐)·표·코드는 그대로 둔다.
    "### " 를 빼먹은 소제목(짧고 문장으로 끝나지 않으며 뒤에 내용이 오는 줄)은 소제목으로 돌려 놓는다."""
    out: list[str] = []
    in_code = False
    lines = md.splitlines()
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith("```"):
            in_code = not in_code
            out.append(line)
            continue
        if in_code or not s or line[:1] in (" ", "\t") or _BLOCK_START.match(s):
            out.append(line)
            continue
        has_body = any(l.strip() for l in lines[i + 1:])
        if has_body and _looks_like_title(s):
            if out and out[-1].strip():
                out.append("")
            out.append("### " + s)
            continue
        out.append("- " + s)
    return "\n".join(out)


# ------------------------------------------------------------ 4단계: SVG

_FORBIDDEN_TAGS = {"script", "foreignObject", "iframe", "object", "embed"}


_FOREIGN_OK = {"span", "div", "p", "br", "b", "strong", "i", "em", "code"}


def check_svg(svg: str, max_bytes: int = 60_000, trusted_renderer: bool = False) -> list[str]:
    """그림 도구가 만든 SVG 의 안전 검사. trusted_renderer 이면 AntV Infographic 처럼 글자를
    <foreignObject> 안 HTML 로 넣는 경우를 허용하되, 그 안에는 글자용 요소만 있어야 한다."""
    errors = []
    if trusted_renderer:
        max_bytes = 600_000   # 글꼴 경로(Typst)·아이콘이 들어가 커진다
    if len(svg.encode()) > max_bytes:
        errors.append("SVG 가 너무 큼")
    try:
        root = ET.fromstring(svg)
    except ET.ParseError as e:
        return [f"XML 파싱 실패: {e}"]
    if not root.tag.endswith("svg"):
        errors.append("루트 요소가 svg 가 아님")
    if "viewBox" not in root.attrib and not ("width" in root.attrib and "height" in root.attrib):
        errors.append("viewBox 또는 width/height 가 없음")
    if len(root) == 0:
        errors.append("그릴 요소가 없음")
    for el in root.iter():
        tag = el.tag.split("}")[-1]
        if tag == "foreignObject" and trusted_renderer:
            bad = {c.tag.split("}")[-1] for c in el.iter()} - _FOREIGN_OK - {"foreignObject"}
            if bad:
                errors.append(f"foreignObject 안에 허용하지 않는 요소 {sorted(bad)[:3]}")
        elif tag in _FORBIDDEN_TAGS:
            errors.append(f"금지된 요소 <{tag}>")
        for k, v in el.attrib.items():
            key = k.split("}")[-1]
            if key.startswith("on"):
                errors.append(f"이벤트 속성 {key} 금지")
            if key == "href" and not v.startswith("#") and not (trusted_renderer and v.startswith("data:image/")):
                errors.append("외부 링크 금지")
    return errors


def fix_is_better(before: str, after: str, errors_before: list[str], errors_after: list[str]) -> bool:
    """LLM 이 고친 결과를 받을지 정한다.

    고치기는 무료 경로에서 작은 모델(8~12B)이 맡기도 해서, 잘 쓴 구간을 줄글로 바꾸거나 중간에서 끊기도 한다.
    오류가 줄었고, 길이가 크게 줄지 않았고, 소제목(###)·굵은 용어가 사라지지 않았을 때만 받는다.
    """
    if not after.strip():
        return False
    if len(errors_after) >= len(errors_before):
        return False
    if len(after) < 0.8 * len(before):
        return False
    h3 = lambda s: len(re.findall(r"^###\s", s, re.M))
    bold = lambda s: len(re.findall(r"\*\*[^*\n]+\*\*", s))
    if h3(after) < h3(before) or bold(after) < bold(before) // 2:
        return False
    return True


# ------------------------------------------------------------ 수식 자동 변환 (확실한 경우만)

# 대문자 한 글자 + 첨자(숫자 1~2자리 또는 i j k n m, 뒤에 ±1 이 붙을 수 있음). 앞뒤가 영문·숫자면 낱말의 일부다
_VAR = re.compile(r"(?<![A-Za-z0-9_$\\{])([A-Z])_?(\d{1,2}|[ijknm])(?:([+-])(1))?(?![A-Za-z0-9_])")
# {T1, T2, ..., Tn} 같은 집합
_SET = re.compile(r"\{\s*([A-Z])_?(\d)\s*,\s*\1_?(\d)\s*,\s*(?:\.\.\.|…|⋯|\.{3})\s*,\s*\1_?([a-z]|\d{1,2})\s*\}")
_PROTECT = re.compile(r"(`[^`\n]*`|\$\$|(?<![\\$])\$(?!\s)[^$\n]{1,200}?(?<!\s)\$(?!\d)|https?://\S+|!\[[^\]]*\]\([^)]*\))")


def _sub(idx: str) -> str:
    return idx if len(idx) == 1 else "{" + idx + "}"


def mathify(md: str) -> str:
    """첨자 변수와 집합을 LaTeX($…$)로 바꾼다. 어색한 변환을 막으려고 아주 확실한 경우만 바꾼다.

    한 기호가 i·n 같은 문자 첨자(Ti, Tn, Ti+1)와 숫자 첨자(T0, T1)로 함께 쓰였거나 {T1, T2, ..., Tn} 집합으로 쓰였을 때만
    그 기호를 변수로 보고 바꾼다. 번호로만 부르는 이름표(P0, R1), 약어(CPU), 숫자·시각은 그대로 둔다.
    코드, 이미 쓴 수식, 링크 안은 건드리지 않는다.
    """
    lines = md.splitlines()
    text_only = []
    code = False
    for line in lines:
        if line.strip().startswith("```"):
            code = not code
            continue
        if not code:
            text_only.append(_PROTECT.sub(" ", line))
    plain = "\n".join(text_only)
    letters_idx: dict[str, set[str]] = {}
    for m in _VAR.finditer(plain):
        letters_idx.setdefault(m.group(1), set()).add("letter" if m.group(2).isalpha() else "digit")
    family = {x for x, kinds in letters_idx.items() if kinds == {"letter", "digit"}}
    family |= {m.group(1) for m in _SET.finditer(plain)}
    if not family:
        return md

    def conv(seg: str) -> str:
        seg = _SET.sub(lambda m: (f"$\\{{{m.group(1)}_{m.group(2)}, {m.group(1)}_{m.group(3)}, \\dots, "
                                  f"{m.group(1)}_{_sub(m.group(4))}\\}}$") if m.group(1) in family else m.group(0), seg)

        def var(m: re.Match) -> str:
            x, idx, sign, one = m.groups()
            if x not in family:
                return m.group(0)
            return f"${x}_{{{idx}{sign}{one}}}$" if sign else f"${x}_{_sub(idx)}$"

        # 집합으로 바꾼 $…$ 안은 다시 건드리지 않는다
        parts = _PROTECT.split(seg)
        return "".join(p if i % 2 else _VAR.sub(var, p) for i, p in enumerate(parts))

    out = []
    code = False
    for line in lines:
        if line.strip().startswith("```"):
            code = not code
            out.append(line)
            continue
        if code:
            out.append(line)
            continue
        parts = _PROTECT.split(line)
        out.append("".join(p if i % 2 else conv(p) for i, p in enumerate(parts)))
    return "\n".join(out)
