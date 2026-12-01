"""섹션 그림 렌더러.

LLM 이 SVG 좌표를 직접 그리지 않고, 섹션마다 도구 하나를 골라 그 도구의 짧은 문법만 쓴다. 배치·글자 폭·화살표는
도구가 계산한다.

- infographic: AntV Infographic (개념 도식, 흐름, 비교, 계층, 관계. 기본값)
- typst      : Typst + CeTZ / fletcher (수식이 들어가는 그림, 그래프 개형, 신호·회로·상태도 같은 이공계 도식)
- penrose    : Penrose (집합 관계를 오일러 다이어그램으로)
- code       : Carbon 스타일 코드 박스 (코드가 핵심인 구간)

Motion Canvas(움직이는 그림)는 웹 노트 화면을 만들 때 붙인다. 지금은 정적 SVG 만 만든다.
"""
from __future__ import annotations

from .base import FigureError, render_figure

TOOLS = ("infographic", "typst", "penrose", "code")

__all__ = ["FigureError", "TOOLS", "render_figure"]
