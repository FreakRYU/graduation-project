"""그림 도구 기획에 넘기는 구간 신호.

LLM 기획자는 무난한 infographic 으로 쏠린다. 노트에서 코드·수식이 얼마나 나오는지 코드로 세어 권장 도구와 함께 넘기면
코드를 따라가며 설명한 구간은 code, 수식 관계가 핵심인 구간은 typst 를 고르게 된다.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

# 어셈블리 명령어 (강의 노트에서는 `cmp al, 0x48` 처럼 인라인 코드로 흩어져 나온다)
_ASM = re.compile(
    r"\b(mov|movzx|lea|cmp|test|jmp|je|jne|jz|jnz|jg|jl|ja|jb|call|ret|push|pop|add|sub|xor|and|or|inc|dec|"
    r"shl|shr|nop|int|syscall|leave)\b(?=\s+[\w\[%$]|\s*$|`)", re.I)
_REG = re.compile(r"\b([re]?[abcd]x|[re]?[sd]i|[re]?[sb]p|r\d{1,2}|[abcd][lh]|rip|eip)\b", re.I)
_SHELL = re.compile(r"`(disas|break|b|run|r|ni|si|x/|info|gdb|gcc|python|objdump|readelf|strace|ltrace|upx)\b[^`]*`")
_GREEK = re.compile(r"(오메가|파이|시그마|세타|람다|델타|omega|pi\b|sigma|theta|lambda|delta|[ωπσθλΔδ∑∫∞√])", re.I)
# 분기·반복이 있는 제어 흐름 (조건 분기, 루프, 성공/실패 갈림). 화살표(→)는 일정표에도 나와 세지 않는다
_BRANCH = re.compile(r"(분기|조건부|조건\s*(?:을|이|에)|반복|루프|\bloop\b|실패\s*시|실패하면|성공\s*시|성공하면|일치하면|불일치|"
                     r"다르면|같으면|그렇지 않으면|되돌아|다시 돌아|상태 전이|감지되면|감지 시)", re.I)
# 수식 줄: '기호 = 식' 꼴 (f = 1/T, ω = 2πf, y(t) = x(t) * h(t))
_FORMULA = re.compile(r"(?<![\w`])([A-Za-zωπσθλ][\w()']{0,8}|오메가|시그마|세타|람다|델타)\s*=\s*[^=\s,.][^,.。\n]{0,40}?[/*^+\-·×()]")


@dataclass
class FigureSignals:
    code_block_lines: int
    inline_code: int
    asm_mentions: int
    shell_commands: int
    formulas: int
    greek: int
    branches: int = 0

    @property
    def has_code(self) -> bool:
        """코드 박스로 보여 줄 만큼 강의에 코드가 나왔는지."""
        return self.code_block_lines >= 2 or self.inline_code >= 5

    @property
    def recommend(self) -> str | None:
        if self.code_block_lines >= 3 or (self.asm_mentions >= 3 and self.inline_code >= 8):
            return "code"
        if self.formulas >= 2 or (self.formulas >= 1 and self.greek >= 2):
            return "typst"
        if self.branches >= 3:
            return "typst"   # 분기 흐름도는 fletcher 로 (카드형 AntV 와 그림 모양을 나눈다)
        return None

    def describe(self) -> str:
        rec = self.recommend
        lines = [
            f"- 코드 블록 줄 수: {self.code_block_lines}",
            f"- 인라인 코드: {self.inline_code}개 (어셈블리 명령어 {self.asm_mentions}회, 셸·디버거 명령 {self.shell_commands}회)",
            f"- 수식 줄('기호 = 식' 꼴): {self.formulas}개, 그리스 문자·수학 기호: {self.greek}회",
            f"- 분기·반복 표현(조건, 실패 시, 루프 등): {self.branches}회",
            f"- 권장 도구: {rec}" if rec else "- 권장 도구: 없음 (내용 구조를 보고 고른다)",
        ]
        return "\n".join(lines)


def figure_signals(md: str) -> FigureSignals:
    fences = re.findall(r"```\w*\n(.*?)```", md, re.S)
    body = re.sub(r"```\w*\n.*?```", "", md, flags=re.S)
    inline = re.findall(r"`([^`\n]+)`", body)
    code_text = "\n".join(fences + inline)
    math_text = body + "\n" + "\n".join(re.findall(r"\$([^$\n]+)\$", md))
    return FigureSignals(
        code_block_lines=sum(len(b.strip().splitlines()) for b in fences),
        inline_code=len(inline),
        asm_mentions=len(_ASM.findall(code_text)) + (len(_REG.findall(code_text)) // 3),
        shell_commands=len(_SHELL.findall(body)),
        formulas=len(_FORMULA.findall(math_text)) + len(re.findall(r"\$[^$\n]*[=^_\\][^$\n]*\$", md)),
        greek=len(_GREEK.findall(body)),
        branches=len(_BRANCH.findall(body)),
    )
