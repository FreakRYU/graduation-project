"""워커 설정. 환경변수 또는 worker/.env 로 덮어쓴다."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

WORKER_DIR = Path(__file__).resolve().parent.parent

# llm.yaml 의 os.environ/NAME 값(공급자 키 등)도 .env 에서 읽히도록 프로세스 환경에 올린다.
# 이미 설정된 환경변수가 우선한다.
load_dotenv(WORKER_DIR / ".env", override=False)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=WORKER_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql://lecturenote:lecturenote@127.0.0.1:5432/lecturenote"
    # Spring 서버의 app.storage-root 와 같은 디렉터리
    storage_root: Path = WORKER_DIR.parent / "data" / "storage"
    server_url: str = "http://localhost:8080"
    internal_token: str = "dev-internal-token"

    # ---- 음성 전사 ----
    # faster_whisper: 로컬에서 파일 전체를 한 번에 전사 (분할·병합 없음, 내장 VAD 필터)
    # api: OpenAI 호환 /audio/transcriptions (Groq, freellmapi 등). 25MB 제한 때문에 압축·분할한다
    # fake: 테스트용. <audio>.transcript.json 을 그대로 읽는다
    stt_provider: Literal["faster_whisper", "api", "fake"] = "faster_whisper"
    whisper_model: str = "large-v3-turbo"
    whisper_device: Literal["auto", "cuda", "cpu"] = "auto"
    whisper_compute_type: str = "auto"  # cuda → int8_float16, cpu → int8
    whisper_language: str = "ko"
    whisper_beam_size: int = 5
    # 0 보다 크면 VAD 로 자른 구간을 이만큼씩 묶어 GPU 에서 한꺼번에 전사한다 (BatchedInferencePipeline).
    # GTX 1660 SUPER, 10분 녹음: 순차 30.0초 → 배치 8 21.2초. 글자 일치율 94.6%, 틀리는 곳만 다르고 어느 쪽이 낫지 않았다.
    # 배치 결과는 30~60초 덩어리라 단어 시각으로 문장 단위(평균 8초 안팎)로 다시 자른다. 0 이면 예전 순차 방식.
    # -1(auto): 사용자 PC 마다 GPU 가 다르므로, CUDA 의 남은 메모리를 보고 8/4/0 을 고른다. CPU 는 0.
    # 배치 중 GPU 메모리가 모자라면 순차 방식으로 처음부터 다시 전사한다.
    whisper_batch_size: int = -1
    # 과목명·슬라이드 용어를 hotwords 로 넣을지. 3분 시험에서 고유명사는 일부 나아졌지만
    # 첫 세그먼트가 길게 뭉치는 부작용이 있어 기본은 끄고, 용어 교정은 LLM 정리 단계에서 한다.
    whisper_use_hotwords: bool = False
    stt_api_base: str = "https://api.groq.com/openai/v1"
    stt_api_key: str = ""
    stt_api_model: str = "whisper-large-v3-turbo"
    stt_api_max_mb: float = 24.0

    # ---- LLM 게이트웨이 (LiteLLM Router) ----
    llm_config: Path = WORKER_DIR / "llm.yaml"
    llm_timeout_sec: float = 180.0

    # ---- 임베딩 / 재순위 ----
    # hash: 의존성 없는 개발용 임베딩, bge_m3: 로컬 BAAI/bge-m3, api: OpenAI 호환 /embeddings
    embedder: Literal["hash", "bge_m3", "api"] = "hash"
    embed_dim: int = 1024
    embed_api_base: str = "http://localhost:3001/v1"
    embed_api_key: str = ""
    embed_api_model: str = "bge-m3"
    embed_model: str = "BAAI/bge-m3"  # 이름(HF 캐시) 또는 폴더 경로
    reranker: Literal["none", "bge"] = "none"
    rerank_model: str = "BAAI/bge-reranker-v2-m3"
    # bge 재순위 점수(시그모이드)가 이보다 낮으면 답변 보류. OT 강의 측정: 무관한 질문 최대 0.0015,
    # 관련 질문은 대부분 0.02 이상이었다 (0.05 로 두면 관련 질문 10개 중 3개를 보류했다)
    rerank_abstain_threshold: float = 0.01

    # ---- 데스크톱 앱이 받은 모델 ----
    # 앱이 첫 실행 뒤 받은 모델 폴더. <models_dir>/<whisper|cuda|embed|rerank>/.done 이 있는 항목은
    # whisper_model·embed_model·rerank_model 대신 그 폴더를 쓰고, CUDA DLL 도 그 폴더에서 찾는다 (app/models.py)
    models_dir: Path | None = None

    # ---- 파이프라인 ----
    mapping_window_sec: float = 60.0
    # pipeline: 5단계(시간대 분류 → 섹션별 정리 …), single: 수업 정리 프롬프트 원문으로 한 번에 생성
    note_mode: Literal["pipeline", "single"] = "pipeline"
    segment_min_sec: float = 180.0  # 40~60분 강의에 8~12개 섹션이 되도록
    # 시간대 분류 시 한 번에 넣는 전사 길이. 빠른 모델(fast)의 짧은 컨텍스트에도 들어가게 약 1만 토큰 이하로 자르고 블록끼리 병렬 호출한다
    segment_block_chars: int = 16000
    section_concurrency: int = 4  # 섹션별 정리 동시 호출 수 (무료 티어 분당 한도를 고려)
    max_fix_rounds: int = 3
    svg_enabled: bool = True
    # 시간대 제목 아래 그림: slides(그 시간에 띄운 PDF 슬라이드, 기본) / generated(도구로 그린 도식) / both / none.
    # 작업 옵션 figureMode 로 회차마다 바꿀 수 있다
    figure_mode: Literal["slides", "generated", "both", "none"] = "slides"
    # 섹션 그림 도구 (쉼표 구분): infographic(AntV), typst(CeTZ·fletcher), penrose(집합), code(코드 박스)
    figure_tools: str = "infographic,typst,penrose,code"
    # AntV 아이콘: 영어 키워드가 AntV 아이콘 검색 서비스(weavefox.cn)로 나간다. 외부 전송을 끈 강의는 항상 뺀다
    figure_icons: bool = True
    vision_min_chars: int = 30  # 쪽 텍스트가 이보다 짧으면 그림·스캔 쪽으로 보고 비전 모델로 읽는다

    # ---- RAG ----
    rag_candidates: int = 15  # 재순위할 후보 수. 30 → 15 로 줄여도 OT 질문 10개 정확도는 같았다
    rag_top_k: int = 6
    # 질문 캐시 (app/rag_cache.py). 같은 노트에 뜻이 같은 질문이면 저장해 둔 답을 쓴다
    rag_cache: bool = True
    rag_cache_sim: float = 0.93        # BGE-M3 같은 의미 임베딩일 때 같은 질문으로 볼 코사인 유사도
    rag_cache_sim_hash: float = 0.985  # 글자 해시 임베딩은 뜻을 모르므로 거의 같은 글일 때만
    chunk_chars: int = 900


@lru_cache
def get_settings() -> Settings:
    return Settings()
