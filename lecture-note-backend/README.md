# 강의 노트 백엔드 (Spring Boot 서버 + FastAPI AI 워커)

중간보고서 4장 아키텍처의 백엔드 구현이다. 프론트(Next.js)와 Chainlit 챗 UI는 아직 포함하지 않았다.

```
클라이언트 ──JWT──▶ Spring Boot 서버 (8080) ──X-Internal-Token──▶ FastAPI AI 워커 (8000)
                     │  사용자·과목·회차·작업 상태        ◀── 진행 상황 콜백 ──┘ │
                     │  업로드 파일 저장                                      │ faster-whisper (GPU)
                     ▼                                                        │ LiteLLM → freellmapi / 유료 API / 로컬
                PostgreSQL + pgvector  ◀────────── 전사·노트·청크·벡터 ─────────┘
```

## 구성

| 위치 | 내용 |
|---|---|
| `server/` | Spring Boot 4.2 (Java 25). 인증(JWT), 과목·회차 CRUD, 녹음·PDF 업로드, 작업 생성·상태, 노트·전사 조회, 질의응답 중계 |
| `server/src/main/resources/db/migration/V1__init.sql` | 전체 DB 스키마 (Flyway). 워커 산출물 테이블과 `vector(1024)` HNSW 인덱스 포함 |
| `worker/app/stt.py` | 전사. faster-whisper 로 파일 전체를 한 번에 처리 (분할·병합 없음, 내장 VAD 필터만) / OpenAI 호환 API / 테스트용 fake |
| `worker/app/pdf.py` | PyMuPDF 쪽별 텍스트, 텍스트가 없는 쪽만 비전 모델로 읽기 |
| `worker/app/mapping.py` | 전사–슬라이드 매핑: 1분 창 × 쪽 유사도 행렬 + 순서 제약 동적 계획법 |
| `worker/app/notes/` | 노트 생성 5단계 파이프라인, 코드 검사기, 프롬프트 |
| `worker/app/notes/lecture_note_prompt.md` | **수업 정리 프롬프트 원문** (여기만 고치면 파이프라인 전 단계에 반영) |
| `worker/app/rag.py` | 청크 색인, 벡터 + 형태소 키워드 검색 → RRF → (선택) 재순위 → 근거 인용 답변 / 답변 보류 |
| `worker/app/llm.py`, `worker/llm.yaml` | LLM 게이트웨이 (LiteLLM Router). 환경변수가 없는 공급자는 자동으로 빠진다 |

## 수업 정리 프롬프트를 파이프라인에 적용한 방식

| 프롬프트 규칙 | 적용 위치 |
|---|---|
| 머리말 (극도로 상세하게, 개념·예시·논리·용어·단계·비교) | 2단계 섹션별 정리의 시스템 프롬프트 |
| 1. 시간대 병합 기준 | 1단계 시간대 분류 프롬프트. 슬라이드 첫 줄(제목) 목록을 함께 줘서 PDF 제목을 1차 기준으로 쓰게 함. 최소 섹션 길이 기본 180초 |
| 2. 디테일 보존 | 2단계 |
| 3. `## [HH:MM:SS ~ HH:MM:SS] 제목`, `###` 소제목, 섹션마다 `---` | 5단계에서 **코드가** 붙인다 (모델이 시각을 틀릴 수 없게). 3단계 검사기가 본문의 `#`·`##`·`---` 를 막는다 |
| 3. "전체를 코드 블록 하나에 담기" | 채팅에서 복사하기 위한 규칙이라 시스템에서는 적용하지 않는다. 모델이 코드 블록으로 감싸 보내면 자동으로 벗긴다 |
| 4. 표 안 `<br>` 금지 | 3단계 검사기 → LLM 수정, 실패 시 ` / ` 로 자동 치환 |
| 5. LaTeX 금지, 볼드-괄호 규칙 | 3단계 검사기 → LLM 수정, 실패 시 `\uparrow`→`↑` 변환, `**크기(Size)**`→`**크기**(Size)` 자동 보정 |
| 6. 문체 | 2단계 |

`NOTE_MODE=single`(또는 작업 옵션 `{"noteMode":"single"}`)을 쓰면 프롬프트 원문 전체에 녹음 스크립트를 붙여 한 번에 생성한다. 손으로 Gemini에 넣던 방식과 같고, 결과를 `## [시간] 제목` 기준으로 다시 나눠 3~5단계(검사·시각화·요약·색인)를 똑같이 적용한다. 두 방식의 품질을 비교하는 실험에 쓸 수 있다.

## 검증 결과 (2026-12-01, GTX 1660 SUPER 6GB)

**Whisper (faster-whisper large-v3-turbo, int8_float16, VAD 필터, 파일 통째로 입력)**

| 입력 | 처리 시간 | 비고 |
|---|---|---|
| 3분 클립 | 14초 (실시간의 12.7배) | 첫 실행 시 모델 다운로드 54초 |
| 신호및시스템 OT 50.5분을 두 번 이어 붙인 **101분** 파일 | **6분 43초 (실시간의 15배)** | 세그먼트 1,130개 |

- 타임스탬프가 자동으로 붙는다: 세그먼트마다 `시작~끝(초) + 문장`이 나온다.
- 1시간을 넘어도 시각이 밀리지 않는다: 101분 파일의 뒤쪽 절반 시각을 앞쪽 절반 + 3,028.88초와 비교했더니 같은 문장 146쌍의 시작 시각 오차 중앙값 0.00초, 97.9%가 ±1초 이내였다. 앞뒤 절반 전사문 유사도는 0.972였다.
- 과목명 오인식이 있었다 ("신호및시스템" → "신화시스템"). 과목명을 `hotwords`로 넣으면 "신호화시스템"으로 일부만 나아지고 첫 세그먼트가 25초로 뭉쳐서 기본값은 끈다(`WHISPER_USE_HOTWORDS`). 용어는 2단계 정리에서 PDF·과목명을 근거로 바로잡는다(프롬프트 규칙 6).

**E2E** (3분 실제 강의 + 오리엔테이션 슬라이드 4쪽, LLM 은 가짜 OpenAI 호환 서버로 LiteLLM 경로 그대로)
회원가입 → 업로드 → 전사(GPU) → 매핑 → 노트 5단계 → 색인 → 질의응답 인용 `1회차 00:00~02:59, 4쪽` 까지 34초에 통과했다.

**임베딩: hash → BGE-M3** (신호및시스템 OT 50분 + 영어 슬라이드 4쪽)

| | hash (개발용) | BGE-M3 (GPU fp16, VRAM 1.1GB) |
|---|---|---|
| 슬라이드 매핑, 1분 창 정확도 (노트 섹션 내용 기준 정답 40개 창) | 16/40 (40%) | **33/40 (82%)** |
| 한국어 발화 ↔ 영어 슬라이드 문장 3쌍 맞히기 | 1/3 | 3/3 |
| 검색 top-1 (질문 7개, 하이브리드) | 5/7 | 6/7 |

hash 는 강사 소개 구간을 3쪽(과목 정보)으로, 슬라이드가 없는 레이더 사례 구간을 2~3쪽으로 붙였다. BGE-M3 는 강사 2쪽 → 과목 정보 3쪽 → 성적 4쪽 순서를 따라가고 레이더 구간 앞부분을 "슬라이드 없음"으로 판정했다. 다만 레이더 구간 뒷부분 5분은 표지(1쪽)로 붙였다. 검색은 노트가 한국어라 hash 도 글자 겹침으로 꽤 맞아서 차이가 작다.

설치: `pip install torch --index-url https://download.pytorch.org/whl/cu126` 로 CUDA 판 torch 를 먼저 깔고 `pip install -e ".[bge]"`, 그다음 `EMBEDDER=bge_m3`. 첫 실행 때 모델(약 2.3GB)을 내려받는다. 임베더를 바꾸면 이전에 hash 로 색인한 회차는 다시 색인해야 검색된다(벡터 공간이 다르다).

**재순위: bge-reranker-v2-m3** (같은 OT 노트, BGE-M3 색인, 질문 10개 + 강의와 무관한 질문 4개)

| | 재순위 없음 | 재순위 |
|---|---|---|
| top-1 / top-3 정답 | 8/10 / 9/10 | 7/10 / **10/10** |
| 무관한 질문 답변 보류 | 못 함 (점수 없음) | **4/4 보류** (최고 점수 0.0015 < 기준 0.01) |
| 질문당 검색 시간 | 0.8초 | 약 2초 (후보 15개, fp32) |

소프트웨어보안 54분 녹음(슬라이드 없음, 리버싱 실습)에서도 같은 질문 형식으로 쟀다 (관련 10개 + 다른 과목·무관 4개).

| | hash | BGE-M3 | BGE-M3 + 재순위 |
|---|---|---|---|
| top-1 / top-3 | 9/10 / 10/10 | 8/10 / 10/10 | **10/10 / 10/10** |
| 관련 질문 1순위 점수 | - | - | 0.62 ~ 0.99 |
| 무관한 질문 1순위 점수 | - | - | 0.0000 ~ 0.0013 (4/4 보류) |

슬라이드가 없고 노트·질문이 모두 한국어라 hash 도 잘 맞는다. 재순위는 여기서 1순위를 모두 바로잡았고, 관련·무관 점수가 크게 벌어져 보류 기준 0.01 이 안정적으로 동작했다.

재순위의 실제 효과는 정답 순위보다 **답변 보류 신호**에 있다. 관련 질문의 1순위 점수는 대부분 0.02 이상, 무관한 질문은 0.0015 이하라 기준을 0.01 로 두었다(0.05 로 두면 관련 질문 3개를 보류했다). 상위 6개를 모두 LLM 에 넘기므로 top-3 에 정답이 들어가는 것이 top-1 보다 중요하다.

GPU 메모리: Whisper + BGE-M3(fp16) + 재순위(fp32)를 한 프로세스에 올려 5.6GB / 6GB. GTX 16xx 는 텐서 코어가 없어 fp16 이 fp32 보다 약 5배 느렸다. 그래서 질문마다 도는 재순위는 fp32, 회차당 한 번 도는 색인용 임베딩은 VRAM 을 아끼려고 fp16 으로 둔다.

**시간대별 슬라이드(기본 그림)**: 그림 방식 기본값은 `slides` 다. PDF 를 쪽별 JPEG(가로 1280px)로 `lectures/{id}/slides/{쪽}.jpg` 에 렌더링하고, 전사–슬라이드 매핑(1분 창 DP)에서 구간 시각 범위와 겹치는 쪽을 처음 나온 시각 순서로 고른다(같은 쪽이 여러 번 나오면 한 번만, 20초 미만으로 스친 쪽은 빼고, 많으면 오래 머문 8장까지). 노트에는 시간대 제목 바로 아래 `![3쪽 · 00:12:30](slide:3)` 줄로 들어가고 `note_sections.slides` 에 `[{"page","start","end"}]` 로 저장된다. 서버는 서명이 붙은 `/public/lectures/{id}/slides/{쪽}.jpg?sig=…` 주소로 로그인 없이 이미지를 내려준다(img 태그, 내보낸 글에서도 보이게). 도구로 그린 도식은 선택 사항이 됐다: 업로드의 `figureMode` 또는 작업 옵션 `{"figureMode": "generated" | "both" | "none"}`, 워커 기본값은 `FIGURE_MODE`. PDF 없이 만든 노트는 슬라이드 자리가 비고, 나중에 PDF 를 붙인 뒤 노트를 다시 만들면 된다. 이미 만든 노트는 `scripts/attach_slides.py <lecture_id>` 로 저장된 매핑을 써서 슬라이드만 붙인다.

**섹션 그림(4단계, 선택)**: 시간대마다 그림 하나를 시간대 제목 바로 아래에 둔다. LLM 이 좌표를 직접 찍지 않고, 구간마다 그릴 도구를 하나 고른 뒤 그 도구의 문법만 쓴다. 도구: AntV Infographic(대부분의 개념 도식. 흐름·단계·비교·계층·분류), Typst + CeTZ/fletcher(수식·파형·블록 다이어그램), Penrose(집합 관계), Carbon 모양 코드 박스(CS 강의에서 줄 단위로 설명한 코드. Carbon 웹은 코드를 외부로 보내므로 Pygments 로 같은 모양을 직접 그린다). 도구 선택은 코드가 구간 노트에서 코드 조각·수식·분기 표현을 세어 권장 도구를 함께 넘긴다(코드를 따라간 구간 → code, 수식 관계·분기·반복이 있는 흐름·블록도 → Typst, 분기 없는 단계·나열·비교·분류 → AntV). 노트에 코드가 거의 없는데 code 를 고르면 AntV 로 바꿔 코드를 지어내지 않게 한다. 그림은 가로로 뻗게 한다(세로로 쌓이는 템플릿 금지, 높이가 폭보다 크면 되돌림). 렌더러가 오류를 내면 오류 문장을 LLM 에 돌려줘 고치게 한다(최대 3회). AntV 쪽은 렌더 전에 data 필드 이름·항목 수를 검사하고(틀리면 AntV 가 10초 제한까지 멈춘다), 렌더 뒤 노트 폭 720px 기준으로 너무 넓거나(글자 10px 미만) 길면, 또는 항목 글자가 그려지지 않으면 돌려보낸다. 글꼴은 Pretendard(코드는 JetBrains Mono, 둘 다 SIL OFL)를 그림에 쓰인 글자만 부분 글꼴(woff2)로 SVG 안에 넣어 보는 PC 와 상관없이 같게 보이고, AntV 의 글자 폭 측정도 같은 Pretendard 폭 표를 써서 쓸데없는 줄바꿈을 없앴다. 한국어는 어절 단위로만 줄을 바꾼다. 설치: `cd worker/render; npm install; ../.venv/Scripts/python make_font_metrics.py` (폭 표 `render/fonts/*.mjs` 생성). AntV 아이콘 키워드는 외부 검색 서비스(weavefox.cn)로 나가므로 외부 전송을 끈 작업에서는 아이콘을 빼고, `FIGURE_ICONS=false` 로 항상 끌 수 있다. 사용할 도구는 `FIGURE_TOOLS` 로 고른다. 웹 노트 페이지에서 움직이는 그림(Motion Canvas)은 웹 서비스 단계의 과제로 남겼다. 이미 만든 노트는 `scripts/redraw_svg.py <lecture_id>` 로 그림만 다시 그린다.

**LLM 호출 한도 확인**: `python scripts/llm_status.py` (주기적으로는 `--watch 60`) 가 freellmapi 의 `/v1/providers`·`/v1/quota-forecast` 를 읽어 공급자별 상태(정상·한도 초과·키 오류), 한도가 풀리는 시각(KST), 추적되는 일일 한도 잔량을 보여 준다. `redraw_svg.py` 는 LLM 호출이 실패하면 이 상태를 함께 출력한다. 요청별 오류·지연·모델별 사용량은 freellmapi 대시보드(http://localhost:3001)의 Analytics·Logs 에서 본다.

**단위 테스트**: `worker/tests` 39개 통과 (구간 검사·보정, 마크다운/LaTeX/볼드/`<br>` 검사·자동 보정, SVG 검사, 그림 도구 검사(코드 박스, AntV 필드·항목 수·가로 배치, 도구 권장 신호, 오류 되먹임), DP 매핑, 시간대별 슬라이드 선택·배치, RRF, 인용·답변 보류, single 모드 분할, 게이트웨이 설정). `server` 는 `.\gradlew test` 로 12개 (노션 블록 변환, Canvas 모의 서버로 PDF 수집·쪽 넘기기·리다이렉트 토큰 누출 방지, 내보내기 마크다운). DB 가 필요한 1개는 `DB_URL` 이 있을 때만 돈다.

## LMS 연동과 내보내기

**Canvas LMS (경희대 e-campus 등)**: 학생이 Canvas 의 계정 → 설정 → "새 액세스 토큰"으로 만든 토큰과 학교 LMS 주소를 `PUT /api/integrations/canvas` 로 넣으면, 서버가 `/api/v1/users/self` 로 확인한 뒤 토큰을 AES-GCM 으로 암호화해 `integrations` 테이블에 둔다(화면에는 끝 4자리만). PDF 는 주차학습(모듈의 File 항목) → 공지(첨부파일, 본문에 걸린 `/files/{id}` 링크) → 게시판(토론 주제, 같은 방식) → 파일 메뉴(학생에게 숨겨진 과목이 많아 403 은 건너뜀) 순서로 모으고 같은 파일은 처음 찾은 곳으로 한 번만 보여 준다. 내려받을 때 Canvas 가 파일 저장소로 리다이렉트하면 직접 따라가며, 토큰은 LMS 호스트에만 보내고 사설·루프백 주소로는 가지 않는다(200MB 제한, `%PDF-` 확인). 학교가 학생 토큰 발급을 막아 두었으면 쓸 수 없다.

**노션**: 노션 "내 통합"에서 내부 통합을 만들고, 노트를 넣을 상위 페이지의 `… → 연결`에 그 통합을 추가한 뒤 토큰과 페이지 링크를 `PUT /api/integrations/notion` 으로 넣는다. 내보내기는 상위 페이지 아래에 `과목 · N회차 제목` 페이지를 새로 만든다. 마크다운을 commonmark 로 읽어 노션 블록(제목, 문단, 목록 2단계 중첩, 코드, 인용, 구분선, 표, 블록·인라인 수식, 굵게·기울임·코드·링크)으로 바꾸고, 슬라이드·도식 이미지는 노션 File Upload API 로 직접 올려 서버가 공개 주소가 아니어도 보인다. 블록은 100개(중첩 포함 900개) 단위로 나눠 붙이고 429 면 `Retry-After` 만큼 쉬었다 다시 한다.

**velog**: 공식 글쓰기 API 가 없어 붙여넣기용 마크다운을 준다(`target=velog` 는 제목 줄을 빼고 velog 제목 칸에 넣을 제목을 `X-Note-Title` 헤더로 준다). 이미지는 `PUBLIC_BASE_URL` 기준 서명 주소라, velog 독자에게 보이려면 서버가 공개 주소로 배포되어 있어야 한다.

## LLM: freellmapi 를 기본 경로로

이 PC 에서 로컬 9B 모델은 무리라서(6GB VRAM), 기본 경로를 [freellmapi](https://github.com/tashfeenahmed/freellmapi)로 둔다.

- MIT 라이선스. 무료 LLM 공급자 87곳을 OpenAI 호환 `/v1` 하나(`localhost:3001`)로 묶고, 429/5xx 가 나면 다음 모델로 넘어가며 키별 RPM·RPD 를 추적한다.
- Windows 데스크톱 앱 또는 Docker 로 설치한다. 대시보드 Keys 화면에서 공급자 키(Gemini, Groq, OpenRouter 등)를 넣고 통합 키를 `FREELLMAPI_KEY` 에 넣는다.
- `/v1/embeddings`, `/v1/audio/transcriptions` 도 있어 임베딩(`EMBEDDER=api`)과 전사(`STT_PROVIDER=api`)의 대안으로도 쓸 수 있다.
- 한계: 개인 실험용 전제, SLA 없음, 좋은 모델부터 일일 한도가 차서 하루 후반에 품질이 떨어질 수 있음, 각 공급자 약관 준수는 사용자 책임. `llm.yaml` 은 단계별로 모델 등급을 나눈다: 시간대 분류·마크다운 수정은 `auto:fast`(속도 우선), 섹션별 정리(병렬)·전체 요약·그림 기획과 그림 원본 작성·RAG 답변은 `auto:smart`(지능 순위 우선). 한쪽이 실패하면 다른 쪽 → paid → local 순서로 폴백하고, 외부 전송을 끈 작업(`allowExternalLlm=false`)은 local 그룹만 쓴다.
- `llm.yaml` 의 `openai/auto:vision` 프로필 이름은 freellmapi 대시보드에서 만든 이미지 입력용 체인 이름과 맞춰야 한다.

## 실행

```powershell
# 1) DB. Docker Desktop 은 tools\start-docker.ps1 로 켠다 (아래 참고)
powershell -ExecutionPolicy Bypass -File ..\tools\start-docker.ps1
docker compose up -d
# Docker 가 안 되면 (pgvector 포함 Postgres 를 pip 로):
worker\.venv\Scripts\python worker\scripts\dev_postgres.py    # 출력된 포트를 DB_URL/DATABASE_URL 에 넣는다

# 2) 서버
cd server; .\gradlew bootRun

# 3) 워커
cd worker
python -m venv .venv; .venv\Scripts\pip install -e ".[cuda,dev]"
copy .env.example .env    # FREELLMAPI_BASE/KEY 등 채우기
.venv\Scripts\uvicorn app.main:app --port 8000

# 4) 점검
.venv\Scripts\python -m pytest
.venv\Scripts\python scripts\e2e.py <녹음파일> <강의자료.pdf>
.venv\Scripts\python scripts\stt_bench.py <녹음파일> out.jsonl     # 전사만 따로 측정
```

이 개발 PC(Windows Insider 26300)에서는 Docker 가 만든 유닉스 소켓 파일(`%LOCALAPPDATA%\Docker\run\*`, `docker-secrets-engine\engine.sock`)을 다음 실행 때 지우지 못해 Docker Desktop 이 "The file cannot be accessed by the system" 으로 멈춘다. `tools\start-docker.ps1` 은 시작 전에 그 폴더를 옆으로 옮기고 Docker 를 켠 뒤 엔진이 뜰 때까지 기다린다. Docker 에는 Windows "가상 머신 플랫폼" 기능과 `hypervisorlaunchtype auto` 도 필요하다. DB 주소는 `localhost` 대신 `127.0.0.1` 을 쓴다 (`localhost` 가 IPv6 로 먼저 풀리면 Docker 포트에서 연결이 멈춘다).

`dev_postgres.py`(pgserver)로 띄운 DB 는 시간대 데이터가 없어서 서버를 `$env:JAVA_TOOL_OPTIONS="-Duser.timezone=GMT"` 로 실행해야 한다.

## API 요약 (서버)

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/auth/signup`, `/api/auth/login` | JWT 발급 |
| GET/POST | `/api/courses` | 과목 목록·생성 |
| POST | `/api/courses/{id}/lectures` | multipart: `sessionNo`, `title`, `audio`, `pdf?`, `autoStart`, `allowExternalLlm`, `figureMode`(slides 기본 / generated / both / none) |
| GET | `/api/lectures/{id}` · `/note` · `/transcript` · `/jobs` | 회차, 노트(전체 + 섹션 + 시간대별 슬라이드 `slides[{page,startSec,endSec,imageUrl}]` + 도식 `figureUrl`), 전사, 작업 이력 |
| POST | `/api/lectures/{id}/pdf` | multipart `pdf`: 이미 만든 회차에 강의자료를 붙이거나 바꾼다 (반영은 작업 재실행) |
| POST | `/api/lectures/{id}/jobs` | 노트 재생성. 옵션 예: `{"figureMode":"both","noteMode":"single","sttProvider":"api"}` |
| GET | `/public/lectures/{id}/slides/{쪽}.jpg?sig=` · `/figures/{구간}.svg?sig=` | 서명된 이미지 (로그인 불필요) |
| GET/PUT/DELETE | `/api/integrations` · `/canvas` · `/notion` | 연동 목록·연결(`{baseUrl, token}` / `{token, parentPage}`)·해제 |
| GET | `/api/lms/canvas/courses` · `/courses/{canvasId}/materials` | Canvas 수강 과목, 과목의 강의자료 PDF·PPT·PPTX (출처: module·announcement·discussion·board·files. LearningX 주차학습·게시판 포함) |
| POST | `/api/lectures/{id}/pdf/canvas` | `{"ref"}`: 목록의 자료를 받아 회차 강의자료로. PPT·PPTX 는 LibreOffice(`app.office.soffice`)로 PDF 변환 |
| GET | `/api/lectures/{id}/export/markdown` | `target=velog`(기본)·`markdown`, `slides`, `figures`, `download=true` 면 .md 파일 |
| POST | `/api/lectures/{id}/export/notion` | `{"parentPage?", "slides?", "figures?"}` → `{pageId, url, blocks, images}` |
| GET | `/api/jobs/{id}` | 상태·단계·진행률 |
| POST | `/api/courses/{id}/ask` | `{"question", "lectureIds?", "topK?"}` → 답변 + 인용(회차·시간·쪽) 또는 보류 |

## 남은 일

- freellmapi 설치 후 실제 모델로 1시간 강의 노트를 생성해 pipeline 과 single 방식의 결과를 비교한다.
- 웹 프론트엔드 (화면·플로우 정리: `../docs/service-spec-for-figma.md`).
- 실제 Canvas 토큰·노션 통합으로 연동 확인 (지금은 모의 서버 테스트만).
- 강의 중 슬라이드가 바뀐 시각에 맞춰 본문 문단 사이에 슬라이드를 끼우기 (지금은 시간대 제목 아래에 모아 둔다).
