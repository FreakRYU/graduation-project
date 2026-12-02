"""강의 PDF 처리: PyMuPDF 로 쪽별 텍스트를 뽑고, 텍스트가 거의 없는 쪽(그림·스캔)만 렌더링해 비전 모델로 읽는다."""
from __future__ import annotations

import base64
import logging
from pathlib import Path

import pymupdf as fitz

from .llm import LLM, LLMError

log = logging.getLogger(__name__)

VISION_PROMPT = ("이 강의 슬라이드에 적힌 글자, 수식, 그림이 설명하는 내용을 한국어로 빠짐없이 옮겨 적어라. "
                 "설명이나 인사말 없이 내용만 출력한다.")


def extract_text(pdf: Path) -> list[dict]:
    pages = []
    with fitz.open(pdf) as doc:
        for i, page in enumerate(doc, start=1):
            text = page.get_text("text").strip()
            pages.append({"page_no": i, "text": text, "source": "text" if text else "empty"})
    return pages


def render_png(pdf: Path, page_no: int, zoom: float = 1.6) -> bytes:
    with fitz.open(pdf) as doc:
        pix = doc[page_no - 1].get_pixmap(matrix=fitz.Matrix(zoom, zoom))
        return pix.tobytes("png")


def render_slides(pdf: Path, out_dir: Path, width: int = 1280, quality: int = 82) -> int:
    """모든 쪽을 가로 width 픽셀 JPEG 로 저장한다 (out_dir/{쪽}.jpg). 노트의 시간대별 슬라이드로 쓴다."""
    out_dir.mkdir(parents=True, exist_ok=True)
    with fitz.open(pdf) as doc:
        for i, page in enumerate(doc, start=1):
            zoom = width / max(page.rect.width, 1)
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            (out_dir / f"{i}.jpg").write_bytes(pix.tobytes("jpg", jpg_quality=quality))
        return doc.page_count


async def process_pdf(pdf: Path, llm: LLM | None, *, min_chars: int = 30, local_only: bool = False) -> list[dict]:
    pages = extract_text(pdf)
    if llm is None:
        return pages
    for p in pages:
        if len(p["text"]) >= min_chars:
            continue
        b64 = base64.b64encode(render_png(pdf, p["page_no"])).decode()
        msgs = [{"role": "user", "content": [
            {"type": "text", "text": VISION_PROMPT},
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
        ]}]
        try:
            text = await llm.chat("vision", msgs, local_only=local_only)
        except LLMError as e:  # 비전 모델이 없거나 실패하면 해당 쪽은 텍스트 없이 둔다
            log.warning("vision failed for page %d: %s", p["page_no"], e)
            continue
        if text.strip():
            p["text"] = (p["text"] + "\n" + text.strip()).strip()
            p["source"] = "vision"
    return pages
