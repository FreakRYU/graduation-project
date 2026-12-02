# 데스크톱 배포 설계: 학생 PC 에서 도는 강의 노트 서비스

작성일 2026-12-03. 설계 문서이며 코드는 아직 바꾸지 않았다.

## 0. 목표와 전제

- 학생이 설치 파일 하나를 받아 **자기 Windows PC**(보조 대상: macOS)에서 실행한다. 서버를 따로 운영하지 않는다.
- PC 마다 하드웨어가 다르다. NVIDIA GPU 가 있을 수도, 2GB 짜리 GPU 만 있을 수도, 내장 그래픽뿐일 수도 있다.
- Docker 는 쓰지 않는다. 이 개발 PC 에서도 BIOS 가상화(SVM)가 계속 꺼져 Docker 가 자주 멈췄다. 학생에게 BIOS 설정을 요구할 수는 없다.
- 관리자 권한 없이 사용자 단위로 설치·업데이트·삭제할 수 있어야 한다.
- 사용자는 한 명이다. 지금의 회원가입·JWT 구조는 남겨 두되, 껍데기 앱이 로컬 계정을 자동으로 만들고 로그인시킨다.

### 지금 개발 환경 (코드에서 확인한 사실)

| 구성 | 현재 | 데스크톱에서 걸리는 점 |
|---|---|---|
| 서버 | Spring Boot 4.2, Java 25, Flyway, JPA `ddl-auto: validate`, 소스 약 3,300줄 | JVM 이 필요하다. `server.address` 를 지정하지 않아 **모든 인터페이스(0.0.0.0:8080)에서 듣는다** |
| 워커 | FastAPI, faster-whisper(CTranslate2), BGE-M3·bge-reranker(sentence-transformers → torch), PyMuPDF, LiteLLM, kiwipiepy, typst | 의존성이 크다. torch CUDA 판만 4GB 다 |
| 그림 렌더러 | `worker/render` Node 스크립트(AntV Infographic, Penrose, jsdom), `node_modules` 192MB | `node` 실행 파일이 필요하다 (`figures/base.py` 의 `run_node`) |
| 오디오 | `stt.py` 가 `ffmpeg`/`ffprobe` CLI 를 부른다 | 지금은 winget 으로 깐 GPL 빌드를 쓴다. 배포하려면 동봉해야 한다 |
| DB | `pgvector/pgvector:pg17` Docker. 대안으로 `scripts/dev_postgres.py`(pgserver) | Docker 의존. pgserver 는 시간대 데이터가 없어 `-Duser.timezone=GMT` 우회가 필요했다 |
| LLM | LiteLLM Router → freellmapi(`localhost:3001`, Node + better-sqlite3, 자체 Electron 앱 있음) | 학생이 freellmapi 를 따로 설치하고 키를 넣어야 한다 |
| PPTX | `SlideConverter` 가 LibreOffice `soffice --headless` 를 흔한 설치 경로·PATH 에서 찾는다 | 대부분의 학생 PC 에는 LibreOffice 가 없다 |
| 비밀값 | `JWT_SECRET` 기본값 `dev-only-secret-…`, `INTERNAL_TOKEN` 기본값 `dev-internal-token`, `INTEGRATION_SECRET` 비면 JWT 비밀에서 파생 | 모든 설치본이 같은 키를 쓰게 된다 |
| 이미지 주소 | `NoteAssets.absolute()` = `PUBLIC_BASE_URL`(기본 `http://localhost:8080`) + 서명된 `/public/...` | 내보낸 velog 글의 이미지가 그 PC 에서만, 앱이 켜져 있을 때만 보인다 |

이 PC 의 개발 venv 에서 잰 크기 (2026-12-03):

| 항목 | 크기 |
|---|---|
| worker `site-packages` 전체 | 7,369MB |
| └ `torch` 2.14.1+cu126 | 4,050MB |
| └ `nvidia/cudnn` | 1,035MB |
| └ `nvidia/cublas` | 736MB |
| └ `nvidia/cuda_nvrtc` (torch 용) | 178MB |
| └ `litellm` 207, `scipy` 132, `transformers` 112, `pymupdf` 105, `kiwipiepy_model` 104, `av` 74, `sympy` 72, `ctranslate2` 66, `typst` 60, `onnxruntime` 52 | |
| HF 캐시: faster-whisper-large-v3-turbo | 1,547MB |
| HF 캐시: bge-m3 | 4,353MB (필요 없는 파일까지 받은 상태. 실제 필요한 가중치는 약 2.3GB) |
| HF 캐시: bge-reranker-v2-m3 | 2,187MB |

torch 와 CUDA DLL 만 6GB 다. **설치 파일에서 torch 를 빼고, CUDA DLL 은 NVIDIA GPU 가 있을 때만 따로 받게 하는 것**이 크기 문제의 핵심이다.

---

## 1. 권장 구조 한눈에 보기

```mermaid
flowchart LR
    subgraph Installer["설치 파일 (사용자 단위 NSIS, 약 0.4~0.6GB 추정)"]
        Shell["Electron 껍데기<br/>main 프로세스"]
        UI["UI (Next.js 정적 빌드)<br/>renderer"]
        JRE["jlink 런타임 + server.jar"]
        PY["독립 실행형 Python<br/>+ 워커 site-packages (torch 없음)"]
        FF["ffmpeg (LGPL) 또는 PyAV"]
        RENDER["render/*.mjs + node_modules"]
    end

    subgraph Data["%LOCALAPPDATA%\\LectureNote"]
        DB[("DB<br/>1단계: 내장 Postgres + pgvector<br/>최종: SQLite + FTS5 + sqlite-vec")]
        Storage["storage/ 녹음·PDF·슬라이드 JPEG"]
        Models["models/ Whisper·BGE-M3·재순위 (ONNX)"]
        Cuda["runtime/cuda/ cuBLAS·cuDNN<br/>(NVIDIA 일 때만)"]
        Bench["hardware.json 벤치 결과"]
    end

    Keychain["OS 키체인<br/>Windows DPAPI / macOS Keychain<br/>(Electron safeStorage)"]

    Shell -- "자식 프로세스, 127.0.0.1:임의 포트<br/>비밀값은 환경변수로 전달" --> JRE
    Shell -- "자식 프로세스" --> PY
    Shell -- "ELECTRON_RUN_AS_NODE" --> RENDER
    Shell -- "ELECTRON_RUN_AS_NODE<br/>freellmapi 서버 번들" --> LLMGW["freellmapi<br/>(무료 공급자 묶음)"]
    UI -- "HTTP + JWT (자동 로그인)" --> JRE
    JRE -- "X-Internal-Token (실행마다 새로)" --> PY
    PY -- "진행 상황 콜백" --> JRE
    JRE --> DB
    PY --> DB
    PY --> Models
    PY --> Cuda
    Shell --> Keychain
    PY -- "LiteLLM" --> LLMGW
    PY -- "LiteLLM (사용자 키)" --> Cloud["Gemini·Groq 등 외부 API"]
```

요약:

1. **껍데기: Electron.** 워커가 Node 를 이미 쓰고(그림 렌더러) freellmapi 도 Node 라서, Electron 바이너리를 `ELECTRON_RUN_AS_NODE=1` 로 돌리면 `node.exe` 를 따로 넣을 필요가 없다.
2. **워커: 독립 실행형 Python(python-build-standalone) + 미리 설치한 site-packages.** PyInstaller 는 쓰지 않는다. 설치 뒤에 CUDA 묶음·선택 패키지를 내려받아 붙여야 하기 때문이다.
3. **서버: jlink 로 줄인 Java 25 런타임 + 기존 jar.** 서버를 Python 으로 옮기는 일은 DB 를 SQLite 로 바꿀 때 함께 검토한다(4단계, 선택).
4. **DB: 1단계는 내장 Postgres(+pgvector) 바이너리로 코드 변경 없이 Docker 를 떼고, 최종적으로는 SQLite + FTS5 + sqlite-vec 로 옮긴다.**
5. **임베딩·재순위는 torch 대신 ONNX Runtime.** onnxruntime 은 faster-whisper 의 VAD 때문에 이미 들어 있다(52MB).
6. **모델·CUDA DLL·LibreOffice 는 첫 실행 때 받는다.** 이어받기, 해시 검증, 디스크 공간 확인을 한다.
7. **비밀값은 설치마다 새로 만들어 OS 키체인에 둔다.** 내부 토큰은 실행할 때마다 새로 만든다.
8. **내보내기 이미지는 zip(마크다운 + images/) 을 기본으로** 하고, velog 용으로는 붙여넣기 도우미를 둔다.
9. **배포는 서비스 소개 웹페이지 + 설치 파일 다운로드 버튼**(9장). 설치 파일은 GitHub Releases 에 두고 페이지는 정적 호스팅.
10. **첫 실행 설정 화면**에서 LLM(무료 freellmapi / 내 키), 전사 방식(이 PC 의 GPU·CPU / 외부 API), LMS·노션 연동을 몇 분 안에 끝내게 한다(10장).

---

## 2. 앱 껍데기와 런타임 묶기

### 2.1 껍데기: Tauri vs Electron

| | Electron | Tauri 2 | 브라우저 + 트레이 아이콘만 (웹앱을 localhost 로 열기) |
|---|---|---|---|
| 껍데기 크기 | 설치 약 150~200MB (Chromium 포함) | 약 5~15MB (Windows 는 WebView2 사용, Windows 11 에 기본 탑재) | 트레이 실행기만 수 MB |
| 유휴 메모리 | 150~300MB | 50~100MB | 사용자 브라우저 탭 하나 |
| Node 런타임 | **내장**. 그림 렌더러·freellmapi 를 `ELECTRON_RUN_AS_NODE` 로 실행 가능 | 없음. `node.exe`(약 80MB)를 사이드카로 넣거나 렌더러를 포기해야 함 | 없음 |
| 자식 프로세스 관리 | `child_process`, 익숙함 | `tauri-plugin-shell` 사이드카, Rust 로 작성 | 실행기가 직접 |
| 자동 업데이트 | electron-updater (NSIS 차등 업데이트, GitHub Releases) | tauri-plugin-updater (서명 필수) | 직접 구현 |
| 단일 인스턴스 | `app.requestSingleInstanceLock()` | `tauri-plugin-single-instance` | 직접 구현 |
| 키체인 | `safeStorage` (DPAPI/Keychain) 내장 | `keyring` 크레이트 / stronghold 플러그인 | 직접 구현 |
| 개발 언어 | TypeScript 만 | TypeScript + Rust | 아무거나 |
| 렌더링 차이 | 모든 PC 에서 같은 Chromium | Windows=WebView2(Chromium), macOS=WKWebView(Safari 계열) — CSS·SVG 차이 확인 필요 | 브라우저마다 다름 |

모델·CUDA 가 수 GB 라서 껍데기 150MB 차이는 전체에서 작다. 반면 Node 를 따로 넣지 않아도 되는 점, freellmapi 가 이미 Electron 앱이라 서버 번들(`desktop/scripts/bundle-server.mjs`)을 같은 방식으로 띄울 수 있는 점, 팀이 Rust 를 새로 익히지 않아도 되는 점이 크다.

**권장: Electron.** 메모리를 아끼는 것이 더 중요해지면 UI 는 그대로 두고 Tauri 로 갈아탈 수 있게, UI 는 껍데기 API 를 `window.desktop.*` 한 곳으로만 쓴다.

### 2.2 Python 워커 묶기

| | 독립 실행형 Python (python-build-standalone, uv 로 설치) | PyInstaller `--onedir` | Nuitka |
|---|---|---|---|
| 방식 | CPython 배포본(압축 약 30MB) 폴더에 site-packages 를 미리 깔아 그대로 싣는다 | 의존성을 분석해 실행 파일 + `_internal/` 로 묶는다 | C 로 컴파일 |
| 설치 뒤 패키지 추가 | **가능** (`python -m pip install` 또는 wheel 풀기). CUDA 묶음·선택 기능을 나중에 붙이기 쉽다 | 사실상 불가능. 다시 빌드해야 한다 | 불가능 |
| 숨은 import 문제 | 없음 (그냥 Python) | litellm·transformers·kiwipiepy 처럼 동적 import 가 많아 hook 을 계속 손봐야 한다 | 비슷하게 있음 |
| 백신 오탐 | 낮음 (서명된 python.exe) | 높음. 특히 `--onefile` 은 실행마다 수백 MB 를 임시 폴더에 푼다 | 중간 |
| 크기 | torch 를 빼면 약 0.9GB, 압축 약 0.3~0.4GB (추정) | 비슷 | 약간 작음 |
| 빌드 재현성 | `uv pip install --target` + 잠금 파일 | spec 파일 관리 | 느린 빌드 |

**권장: 독립 실행형 Python.** `uv` 로 `pyproject.toml` 잠금 파일을 그대로 써서 Windows x64 / macOS arm64 용 폴더를 CI 에서 만든다. 실행은 `python.exe -I -m uvicorn app.main:app --host 127.0.0.1 --port <임의>`.

함께 줄일 것:

- **torch 빼기 (−4GB).** `embed.py` 의 BGE-M3·재순위가 sentence-transformers → torch 를 쓴다. 대안:

  | | torch CUDA (지금) | torch CPU 판 | ONNX Runtime (권장) |
  |---|---|---|---|
  | 런타임 크기 | 4,050MB + nvrtc 178MB | 약 0.5~1GB (추정) | onnxruntime 52MB 는 **이미 있음** (faster-whisper VAD). GPU 는 `onnxruntime-gpu`(cuBLAS·cuDNN 를 Whisper 와 공유) 또는 Windows 의 `onnxruntime-directml`(AMD·Intel GPU 도 됨) |
  | 모델 | safetensors fp32/fp16 | 같음 | BGE-M3·재순위를 ONNX 로 내보낸 파일. int8 양자화 시 각각 약 0.6GB (추정) |
  | 추가 작업 | 없음 | 없음 | 내보내기 스크립트, 토크나이저를 `tokenizers` 로, 점수 동일성 확인(README 의 OT 질문 10개 + 무관 4개 재측정, 보류 기준 0.01 재조정) |

  `stt.py` 의 `_cuda_free_bytes()` 도 torch 로 남은 VRAM 을 잰다. torch 를 빼면 NVML(`nvidia-ml-py`, 수백 KB)로 바꾼다. 지금도 torch 가 없으면 `None` → 배치 0 으로 떨어지므로 깨지지는 않지만 배치 속도 이득(20배 → 28배)을 잃는다.
- **scipy·sklearn·sympy·networkx·transformers 빼기 (약 −350MB).** sentence-transformers 를 없애면 같이 빠진다.
- **ffmpeg CLI → PyAV.** faster-whisper 가 이미 PyAV(`av`, 74MB, LGPL ffmpeg 라이브러리 포함)로 오디오를 읽는다. `to_wav16k`·`probe_duration` 을 PyAV 로 바꾸면 ffmpeg 실행 파일을 넣지 않아도 된다. 지금 PC 의 ffmpeg 는 **GPL 빌드**라 그대로 배포하면 앱 전체에 GPL 조건이 걸릴 수 있다.
- **pgserver** 는 DB 를 SQLite 로 옮기면 뺀다(39MB).

### 2.3 Java 서버 묶기

| | jlink 런타임 + jar (jpackage 앱 이미지) | GraalVM native-image (Spring AOT) | 서버를 워커(FastAPI)로 합치기 |
|---|---|---|---|
| 크기 | 런타임 약 50~70MB(`jdeps --print-module-deps` 로 모듈만) + fat jar 약 60~80MB (추정) | 실행 파일 약 100MB | JVM 0, Python 쪽 약간 증가 |
| 시작 시간 | 3~8초 (Flyway 포함). Java 25 의 AOT 캐시(JEP 483/514/515)로 줄일 수 있다 | 0.1~0.5초 | 워커 시작 시간에 포함 |
| 메모리 | 250~400MB | 80~150MB | 워커 프로세스 하나 |
| 코드 변경 | 없음 | JPA·Flyway·Spring Security 리플렉션 설정, 빌드 시간 수 분 | **약 3,300줄을 Python 으로 옮김** (인증, CRUD, 업로드, Canvas·LearningX, 노션 블록 변환, 내보내기, 공개 이미지 서명). 테스트 12개도 옮김 |
| 프로세스 수 | 3 (껍데기·서버·워커) | 3 | 2 |
| 위험 | 낮음 | 중간 (Spring Boot 4 + Hibernate 7 AOT 호환 확인 필요) | 졸업 일정 안에 회귀 위험 |

**권장: 지금은 jlink.** 코드 변경 없이 Docker 만 떼는 1~2단계에 맞다. 서버 병합은 DB 를 SQLite 로 옮기는 4단계에서, 그때 남은 시간과 프론트엔드가 서버 API 에 얼마나 묶였는지를 보고 정한다(병합하면 DB 를 두 언어에서 동시에 쓰는 문제도 같이 사라진다).

jlink 메모: `-Xmx` 를 512MB 로 묶고, `JAVA_TOOL_OPTIONS` 에 `-Duser.timezone` 을 지정한다(내장 Postgres 시간대 문제와 별개로 PC 시간대에 덜 흔들리게). jar 는 `bootJar` 를 그대로 싣는다.

### 2.4 그림 렌더러와 freellmapi

- 그림 렌더러: `run_node()` 가 `shutil.which("node")` 를 쓴다. 환경변수 `NODE_BINARY` 를 먼저 보게 바꾸고, 껍데기가 Electron 실행 파일 경로 + `ELECTRON_RUN_AS_NODE=1` 을 넘긴다. `render/node_modules`(192MB)는 그대로 싣되 `jsdom` 등 개발 전용 의존성을 정리한다. 기본 그림 방식이 `slides` 라서 렌더러가 없으면 `generated` 만 꺼지면 된다.
- freellmapi: 세 가지 길이 있다.

  | | 앱에 번들 (Electron-as-Node 로 서버만 실행) | 학생이 freellmapi 데스크톱 앱을 따로 설치 | freellmapi 없이 LiteLLM 에 사용자 키 직접 |
  |---|---|---|---|
  | 사용성 | 설치 한 번 | 설치 두 번, 키는 freellmapi 대시보드에서 | 앱 설정 화면에서 Gemini·Groq 키 입력 |
  | 크기 | +수십 MB, better-sqlite3 를 Electron ABI 로 다시 빌드 | 0 | 0 |
  | 공급자 폴백·한도 추적 | 있음 | 있음 | LiteLLM Router 의 폴백만 (`llm.yaml` 이 이미 단계별 폴백을 가짐) |
  | 유지보수 | freellmapi 버전 추적 | 없음 | 없음 |

  **권장 (2026-12-03 수정): freellmapi 를 앱에 번들하고 "무료로 시작"의 기본 경로로 쓴다.** 목표가 "학생이 각자 자기 PC 에서 무료로"이므로, 무료 공급자 여러 곳을 묶고 한도가 차면 다음 공급자로 넘어가는 freellmapi 가 핵심이다. 학생에게 두 번째 설치나 freellmapi 대시보드 조작을 요구하지 않도록 껍데기가 서버 번들만 띄우고, 키 입력은 우리 설정 화면에서 받아 freellmapi 관리 API(`POST /api/keys {platform, key}`, `x-dashboard-token` 인증)로 넣는다. freellmapi 에는 키 없이 쓰는 공급자(`/api/keys/keyless-available`)도 있어, 키를 하나도 넣지 않아도 바로 시험해 볼 수 있다. 유료 키 직접 입력과 "이미 쓰는 freellmapi 주소 연결"은 같은 화면의 다른 선택지로 둔다(10.4).
  freellmapi 대시보드는 숨기지 않고 "고급 설정 열기"로 연결한다(Analytics·Logs 로 한도 확인).

---

## 3. Docker 없는 DB

### 3.1 지금 실제로 쓰는 Postgres 기능

코드에서 찾은 것 전부:

| 기능 | 위치 | SQLite 로 옮길 때 |
|---|---|---|
| `vector(1024)`, HNSW 인덱스, `ORDER BY embedding <=> %s` | `V1__init.sql` `chunks`, `rag.py` `vector_search` | sqlite-vec `vec0` 가상 테이블(정확 KNN) 또는 numpy 로 직접 코사인 |
| `tsvector GENERATED ... to_tsvector('simple', tokens)`, GIN, `to_tsquery('simple', 'a \| b')`, `ts_rank` | `chunks.tsv`, `rag.py` `keyword_search` | FTS5 가상 테이블 + `bm25()`. 토큰은 kiwipiepy 가 미리 잘라 공백으로 이어 두므로(`chunks.tokens`) `unicode61` 토크나이저로 충분하다. OR 질의는 FTS5 `a OR b` |
| `JSONB` 열과 기본값 `'{}'::jsonb` | `jobs.options`, `lecture_notes.meta`, `note_sections.slides`, `integrations.extra` | `TEXT` + JSON1 |
| `jsonb_array_elements(...) WITH ORDINALITY`, `->>`, `::int`, `::float8` | `NoteQueryService.slides()` | `json_each(slides)` (`key` 가 순번), `json_extract` |
| `jsonb_build_object('target', ?::text)` | `IntegrationService` | `json_object('target', ?)` |
| `INT[]` 와 JDBC `getArray()` | `note_sections.pages`, `NoteQueryService.intList` | JSON 배열 텍스트 |
| `= ANY(%s)` (배열 파라미터) | `rag.py` `_filter` | `IN (?, ?, …)` 를 동적으로 |
| `ON CONFLICT ... DO UPDATE`, `EXCLUDED` | `db.py save_note` 등, `IntegrationService` | SQLite 3.24+ 가 같은 문법 지원 |
| `BIGSERIAL`, `TIMESTAMPTZ`, `now()` | 모든 테이블 | `INTEGER PRIMARY KEY`, ISO 문자열 또는 epoch, `CURRENT_TIMESTAMP` |
| Flyway + Hibernate `ddl-auto: validate` | 서버 | Flyway 는 SQLite 지원. Hibernate 는 `hibernate-community-dialects` 의 `SQLiteDialect` |

동시성: 서버(Java)와 워커(Python) **두 프로세스가 같은 DB 에 쓴다.** SQLite 는 WAL 모드 + `busy_timeout` 으로 감당할 수 있는 수준이다(쓰기는 작업 진행 콜백과 회차 단위 산출물 저장 정도).

데이터 규모: `chunk_chars=900` 기준 회차당 노트·쪽 청크가 수십~100개 남짓이다. 한 학기 6과목 × 15회 ≈ 90회차 ≈ 1만 청크 × 1024차원 float32 ≈ 40MB. **HNSW 없이 전수 비교해도 수 ms~수십 ms** 라 근사 인덱스가 필요 없다.

### 3.2 선택지

| | A. 내장 Postgres + pgvector | B. SQLite + FTS5 + sqlite-vec | C. SQLite(관계·FTS5) + 벡터는 numpy 파일 |
|---|---|---|---|
| 내용 | Postgres 바이너리(pgserver 가 쓰는 것, 또는 공식 zip 에서 필요한 것만) + Windows 용 pgvector DLL 을 싣고, 첫 실행 때 `initdb` | 파일 하나 (`lecturenote.db`). 확장 두 개를 로드 | B 에서 벡터만 회차별 `.npy` 로 |
| 크기 | 약 40~60MB (pgserver 39MB) | sqlite-vec 수백 KB, SQLite 는 Python·JDBC 에 내장 | 0 |
| 코드 변경 | **없음** | 마이그레이션 새로 작성, 위 표의 쿼리 약 10곳, Hibernate 방언, 두 언어에서 확장 로드 | B 와 같고 벡터 저장·삭제를 파일로 직접 관리 |
| 실행 | 별도 프로세스, 포트, 비정상 종료 뒤 `postmaster.pid` 정리, 관리자 계정으로 실행하면 거부 | 프로세스 없음 | 같음 |
| 업그레이드 | Postgres 메이저 버전을 올리면 `pg_upgrade` 필요 | 파일 형식 안정 | 같음 |
| 백업·이동 | `pg_dump` | 파일 복사 | 파일 + 폴더 복사 |
| 알려진 문제 | pgserver 판은 시간대 데이터가 없어 서버에 `-Duser.timezone=GMT` 가 필요했다 | sqlite-vec 이 아직 0.x. `vec0` 는 정확 KNN 만(이 규모엔 충분). Java 에서 확장 로드는 `sqlite-jdbc` 의 `enable_load_extension` 설정 필요 | 트랜잭션 밖에서 벡터와 행이 어긋날 수 있음 |

**권장: 1단계 A, 최종 B.**

- A 는 `dev_postgres.py` 로 이미 이 PC 에서 돌려 봤고 코드 변경이 없어서, Docker 를 떼는 첫 단계로 가장 빠르다. 데이터 폴더는 `%LOCALAPPDATA%\LectureNote\pg`, `127.0.0.1` 의 임의 포트, 설치마다 만든 무작위 비밀번호. 시간대 문제는 `TZ`/`PGTZ=UTC` 와 JDBC 쪽 시간대 지정으로 해결해 두고, pgserver 대신 시간대 데이터가 있는 바이너리 묶음을 직접 만드는 것도 검토한다.
- B 는 학생 PC 에서 별도 DB 프로세스·포트·버전 업그레이드를 없앤다. 서버를 Python 으로 합친다면(2.3) 그때 같이 하는 것이 가장 싸다. 합치지 않더라도 SQL 변경 범위가 위 표 정도라 할 만하다.
- C 는 sqlite-vec 이 문제를 일으킬 때의 대비책으로만 둔다.

---

## 4. 하드웨어 차이

### 4.1 이미 되어 있는 것

- `whisper_device=auto`: CTranslate2 가 CUDA 장치를 보면 GPU, 아니면 CPU.
- `whisper_compute_type=auto`: CUDA → `int8_float16`, CPU → `int8`.
- `whisper_batch_size=-1`: 모델을 올린 뒤 남은 VRAM 이 2.5GB 이상이면 배치 8, 1.2GB 이상이면 4, 아니면 순차(0). 배치 중 메모리가 모자라면 순차로 처음부터 다시 전사한다.
- 측정값 (GTX 1660 SUPER 6GB, large-v3-turbo, 10분 녹음): 순차 30.0초(실시간 20배), 배치 8 21.2초(28배). 101분 파일 순차 6분 43초(15배, 배치 도입 전).
- Whisper + BGE-M3(fp16) + 재순위(fp32)를 한 프로세스에 모두 올리면 5.6GB / 6GB.

### 4.2 하드웨어 등급별 기본값 (제안)

| 등급 | 판정 | 전사 | 임베딩·재순위 | 비고 |
|---|---|---|---|---|
| G1. NVIDIA 6GB 이상 | NVML 로 VRAM·드라이버 확인 | 로컬 GPU, 배치 auto | GPU (ONNX CUDA) | 개발 PC 수준 |
| G2. NVIDIA 2~4GB | 같음 | 로컬 GPU, 배치 4 또는 0. **전사가 끝나면 Whisper 를 내리고** 임베딩 모델을 올린다 | CPU 또는 GPU 순차 사용 | 모델 동시 상주 금지 |
| G3. NVIDIA 지만 드라이버가 CUDA 12 미만 / 너무 오래된 GPU | 드라이버 버전, `ctranslate2.get_supported_compute_types("cuda")` | CPU 로 내리고 드라이버 업데이트 안내 | CPU | `int8_float16` 을 못 쓰는 GPU 는 지원 목록에서 고른다 |
| G4. GPU 없음 / AMD·Intel 내장 | NVIDIA 없음 | 벤치 결과에 따라 로컬 CPU(int8) 또는 API | CPU, Windows 는 DirectML 선택 가능 | CTranslate2 는 AMD·Intel GPU 가속이 없다 |
| G5. macOS Apple Silicon | arm64 | CTranslate2 는 Metal 미지원 → CPU int8 또는 API. 나중에 mlx-whisper / whisper.cpp(Metal) 백엔드를 `STT_PROVIDER` 로 추가 | CPU 또는 CoreML(ONNX Runtime EP) | 보조 대상 |

공통: RAM 8GB PC 를 위해 모델은 필요할 때 올리고 작업이 끝나면 내린다(지금은 프로세스 수명 동안 붙잡는다). `compute_type=auto` 는 하드코딩 대신 CTranslate2 의 지원 목록에서 고르도록 바꾼다.

### 4.3 CUDA DLL 크기와 받는 방법

- 지금 venv: `nvidia/cublas` 736MB + `nvidia/cudnn` 1,035MB = **1.77GB** (Whisper 용). torch 를 빼면 `cuda_nvrtc` 178MB 는 필요 없다.
- CTranslate2 는 cuDNN 전부가 아니라 일부 하위 라이브러리만 쓴다. 실제로 불리는 DLL 만 남기는 실험으로 줄일 여지가 있다(검증 필요, 추정 1GB 안팎).
- **설치 파일에 넣지 않는다.** NVIDIA GPU 가 있을 때만 첫 실행에서 `runtime/cuda/` 로 받고, `_add_cuda_dll_dirs()` 가 site-packages 대신 그 폴더도 보게 한다. 받기 전에도 CPU 로 바로 쓸 수 있다.
- NVIDIA 재배포 조건: cuBLAS·cuDNN 은 CUDA EULA 의 재배포 가능 목록에 있으나, 직접 호스팅할지 NVIDIA PyPI wheel 을 받아 풀지 정해야 한다. **PyPI wheel(`nvidia-cublas-cu12`, `nvidia-cudnn-cu12`)을 그대로 받아 푸는 쪽**이 호스팅 비용·재배포 판단 둘 다 가볍다.

### 4.4 첫 실행 벤치마크로 로컬/API 고르기

1. 앱에 직접 녹음한 60초 한국어 강의 샘플(저작권 문제 없는 것)을 넣어 둔다.
2. 모델을 받은 뒤 `stt_bench.py` 와 같은 경로로 샘플을 전사해 실시간 배율(RTF)을 잰다. GPU 면 auto 배치로 한 번, 순차로 한 번 재고 OOM 여부도 기록한다. 모델 로딩 시간은 따로 잰다.
3. 75분 강의 기준 예상 시간을 보여 주고 기본값을 정한다.

   | 측정 배율 | 75분 강의 예상 | 기본 선택 |
   |---|---|---|
   | 10배 이상 | 7.5분 이하 | 로컬 |
   | 2~10배 | 7.5~37분 | 로컬 (진행률 표시, 절전 막기) |
   | 0.7~2배 | 37분~1시간 47분 | 사용자에게 선택: 로컬(밤새 돌리기) / API |
   | 0.7배 미만 | 1시간 47분 이상 | API 권장 (Groq `whisper-large-v3-turbo` 등, 이미 `STT_PROVIDER=api` 경로가 있다) |

4. 결과는 `hardware.json` 에 GPU 이름·드라이버·VRAM·배율과 함께 저장하고, GPU·드라이버가 바뀌면 다시 잰다. 설정 화면에서 언제든 다시 잴 수 있다.
5. API 를 고르면 녹음이 외부로 나간다는 점을 분명히 알린다. 작업 옵션 `allowExternalLlm=false` 인 회차는 STT 도 로컬로 강제한다(지금은 LLM 만 막는다 → 같은 규칙을 STT 에도 적용).

CPU 전사 속도는 이 PC 에서 아직 재지 않았다. 4단계 전에 노트북 CPU 1~2종에서 large-v3-turbo int8 의 배율을 재서 표의 경계값을 조정한다. CPU 에서 너무 느리면 `small`/`medium` 모델을 선택지로 추가하되, 정확도 차이는 README 의 OT 강의로 비교한 뒤에 기본값을 정한다.

---

## 5. 첫 실행 다운로드

### 5.1 받을 것

| 항목 | 크기 | 필수 여부 |
|---|---|---|
| Whisper large-v3-turbo (CTranslate2 변환본) | 1.55GB | 로컬 전사를 쓸 때 |
| BGE-M3 | ONNX int8 약 0.6GB (추정) / 지금 방식 약 2.3GB | 로컬 임베딩을 쓸 때 (`EMBEDDER=api` 면 불필요) |
| bge-reranker-v2-m3 | ONNX int8 약 0.6GB (추정) / 지금 fp32 약 2.2GB | 답변 보류를 쓰려면 권장 |
| CUDA 묶음 (cuBLAS + cuDNN) | 약 1.0~1.8GB | NVIDIA GPU 일 때만 |
| LibreOffice | 설치 파일 약 350MB, 설치 후 약 1GB | PPT·PPTX 자료를 쓸 때만 |
| kiwipiepy 모델 | 104MB | 설치 파일에 포함 |

최악의 경우(GPU, 전부 로컬, 지금 형식) 약 8GB, ONNX 로 바꾸면 약 4GB.

### 5.2 다운로더 요구사항

- **목록 고정.** `models.json` 에 항목별 HF 저장소·`revision`(커밋 해시)·파일 목록·크기·sha256 을 적는다. 지금 HF 캐시의 bge-m3 가 4.35GB 인 것처럼 필요 없는 파일까지 받지 않도록 `allow_patterns` 로 필요한 파일만 받는다.
- **이어받기.** HTTP `Range` 로 `파일.part` 에 이어 쓰고, 끝나면 sha256 확인 후 이름을 바꾼다. 실패하면 3회 지수 백오프 뒤 사용자에게 "다시 시도". `huggingface_hub` 의 이어받기를 써도 되지만 진행률·검증을 앱이 직접 쥐는 편이 낫다.
- **디스크 공간.** 시작 전에 `shutil.disk_usage` 로 (남은 항목 합계 × 1.1 + 작업 여유 2GB)를 확인한다. 작업 여유는 1시간 녹음의 16kHz 모노 WAV(약 115MB)와 업로드 원본·슬라이드 JPEG 를 고려한 값이다. 모자라면 무엇을 빼면 되는지(예: API 임베딩) 보여 준다.
- **진행률.** 워커가 `/internal/downloads` SSE(또는 서버 경유 폴링)로 항목별 바이트·속도·남은 시간을 내보내고, UI 는 항목별 막대를 보여 준다. 받는 중에도 앱의 다른 화면(과목 만들기, Canvas 연결)은 쓸 수 있게 한다.
- **순서.** 벤치마크에 필요한 Whisper(+CUDA) → 임베딩 → 재순위 순. 첫 노트 생성은 Whisper 만 있으면 시작할 수 있고, 임베딩은 색인 단계 전에만 있으면 된다.
- **오프라인·학교망.** 받은 `models/` 폴더를 zip 으로 가져오는 "모델 가져오기" 메뉴. HF 가 막힌 망을 위해 미러 주소를 설정으로 둔다.
- **위치.** `%LOCALAPPDATA%\LectureNote\models` (macOS `~/Library/Application Support/LectureNote/models`). 앱 업데이트·재설치에도 남는다.

### 5.3 PPTX 변환 (LibreOffice 는 선택)

| | PowerPoint COM 자동화 (Windows, Office 있을 때) | LibreOffice 설치 안내/자동 설치 | 변환 없이 PDF 만 받기 |
|---|---|---|---|
| 추가 다운로드 | 0 (학교 Microsoft 365 라이선스로 Office 가 깔린 학생이 많다) | 약 350MB | 0 |
| 품질 | 원본과 같음 | 글꼴·레이아웃이 조금 다를 수 있음 | - |
| 구현 | PowerShell/`comtypes` 로 `Presentations.Open` → `SaveAs(..., ppSaveAsPDF)` | 지금 `SlideConverter` 그대로 + MSI 를 사용자 동의 후 실행 | 안내 문구 |

**권장: PowerPoint 가 있으면 COM, 없으면 LibreOffice 설치를 제안**(처음 PPTX 를 고를 때 한 번 물어본다). `SlideConverter` 에 변환기 목록을 두고 앞에서부터 시도한다. macOS 는 Keynote/PowerPoint 의 AppleScript 내보내기 → LibreOffice 순.

---

## 6. 비밀값

### 6.1 앱이 만드는 비밀값

| 값 | 지금 | 데스크톱 |
|---|---|---|
| `JWT_SECRET` | 기본값 `dev-only-secret-change-me-…` | 첫 실행 때 32바이트 무작위, 키체인에 저장 |
| `INTEGRATION_SECRET` | 비면 JWT 비밀에서 파생 | 별도 32바이트 무작위, 키체인에 저장. **비어 있으면 서버가 시작을 거부**하도록 바꾼다 |
| `INTERNAL_TOKEN` | 기본값 `dev-internal-token` | **실행할 때마다** 껍데기가 새로 만들어 두 자식 프로세스에 넘긴다. 저장하지 않는다 |
| DB 비밀번호 (내장 Postgres 일 때) | `lecturenote` | 설치마다 무작위, 키체인에 저장 |

저장 방식 비교:

| | Electron `safeStorage` + 앱 데이터 폴더의 암호문 파일 | OS 키체인에 직접 (`keytar` 등) | 평문 `.env` |
|---|---|---|---|
| Windows | DPAPI (현재 사용자에 묶임) | 자격 증명 관리자 | 누구나 읽음 |
| macOS | Keychain 의 앱 키로 암호화 | Keychain | 같음 |
| 의존성 | Electron 내장 | `keytar` 는 보관(archived) 상태, 네이티브 모듈 | 없음 |

**권장: `safeStorage`.** 껍데기가 복호화해 자식 프로세스의 환경변수로만 넘긴다(같은 사용자의 다른 프로세스는 환경변수를 읽을 수 있지만, 같은 사용자 권한이면 키체인도 열 수 있으므로 위협 모델상 차이가 작다). 키를 잃으면(윈도우 재설치, 다른 계정) `Secrets.decrypt` 가 이미 "server key changed?" 오류를 내므로, 이 오류를 잡아 "연동을 다시 연결하세요" 화면으로 보낸다.

### 6.2 사용자가 넣는 토큰

- **Canvas·노션 토큰**: 지금처럼 `integrations` 테이블에 AES-GCM 암호문으로 두고, 키(`INTEGRATION_SECRET`)만 키체인에 둔다. DB 파일을 복사해 가도 키 없이는 못 연다.
- **LLM 키(Gemini·Groq 등), STT API 키**: 지금은 `worker/.env` 와 `llm.yaml` 의 `os.environ/…` 로 읽는다. 데스크톱에서는 설정 화면에서 입력받아 같은 `integrations` 테이블(kind=`llm:<공급자>`)에 암호화해 두고, 워커가 시작할 때 서버의 내부 API 로 받아 LiteLLM Router 를 만든다. 키를 바꾸면 Router 를 다시 만든다.
- 화면에는 끝 4자리만 보여 주는 지금 방식(`token_hint`)을 그대로 쓴다.
- 로그에 토큰·Authorization 헤더가 찍히지 않는지 LiteLLM 로그 수준을 확인한다.

---

## 7. 내보내기 이미지

### 7.1 문제

`NoteExporter` 는 velog 마크다운에 `PUBLIC_BASE_URL + /public/lectures/{id}/slides/{쪽}.jpg?sig=…` 를 넣는다. 데스크톱에서는 이 주소가 `http://127.0.0.1:<포트>` 라서 **다른 사람은 물론, 학생 본인도 앱을 끄면 이미지를 못 본다.** 포트를 실행마다 바꾸면(8장) 다음 실행에서도 깨진다. 노션은 File Upload API 로 이미지를 직접 올려서 문제가 없다.

또 하나: 슬라이드는 **교수의 저작물**이다. 공개 블로그(velog)에 슬라이드 이미지를 올리는 것은 학생 책임이지만, 앱은 기본값을 보수적으로 두고 알려야 한다.

### 7.2 선택지

| | 마크다운 + images/ zip | velog 붙여넣기 도우미 | 사용자 이미지 저장소에 올리기 (GitHub 저장소 등) | data URI 로 이미지 넣기 | velog 비공식 API 로 직접 업로드 |
|---|---|---|---|---|---|
| 방식 | `note.md` 의 이미지를 `images/03-slide-12.jpg` 같은 상대 경로로 바꾸고 함께 압축 | 마크다운은 `[[이미지 3]]` 같은 자리 표시로 복사하고, 앱 옆 창에 이미지 목록을 순서대로 띄워 velog 편집기로 끌어 놓게 한다 | 사용자 GitHub 토큰으로 지정 저장소에 올리고 공개 주소로 바꾼다 | `![](data:image/jpeg;base64,…)` | 로그인 쿠키로 velog 내부 API 호출 |
| velog 에서 보임 | 직접은 안 됨 | 됨 (velog 가 자기 저장소로 올림) | 됨 | velog 가 받아 주는지 불확실, 글이 수 MB | 됨 |
| 다른 도구 | Obsidian·Typora·GitHub·노션 가져오기 모두 됨 | velog 전용 | 어디든 | 일부만 | velog 전용 |
| 사용자 수고 | 없음 | 이미지 수만큼 끌어 놓기 | 토큰 1회 설정 | 없음 | 없음 |
| 위험 | 없음 | 없음 | **슬라이드가 공개 저장소에 영구히 남음**, 토큰 관리 | 편집기 성능 | 약관·차단·쿠키 취급 — **하지 않는다** |

**권장:**

1. **기본 내보내기는 zip**(`GET /export/markdown?download=true&bundle=zip`). 서버가 `NoteAssets` 의 파일을 바로 읽어 묶으면 되고 공개 주소가 필요 없다.
2. **velog 용은 붙여넣기 도우미.** 이미지 없는 글(도식·슬라이드를 끈 글)은 지금처럼 한 번에 복사, 이미지가 있으면 도우미 창으로 순서대로 끌어 놓는다. velog 편집기의 끌어 놓기·붙여넣기 업로드 동작은 구현 전에 실제로 확인한다.
3. **슬라이드 이미지는 velog 내보내기에서 기본으로 끈다**(`slides=false` 기본, 켤 때 저작권 안내). 도구로 그린 도식(`figures`)은 학생의 노트에서 만든 것이라 기본으로 켠다.
4. 이미지 저장소 업로드는 요청이 있을 때 선택 기능으로. data URI 와 velog 비공식 API 는 쓰지 않는다.
5. `PUBLIC_BASE_URL` 은 데스크톱에서 의미가 없으므로, 앱 안 화면은 상대 경로(`slidePath`)만 쓰고 `absolute()` 는 내보내기에서 쓰지 않게 바꾼다.

---

## 8. 포트, 단일 인스턴스, 업데이트, 서명, 삭제

### 8.1 포트와 로컬 보안

| | 고정 포트 (지금 8080·8000·5432·3001) | 실행마다 빈 포트 | 포트 없이 Unix 소켓/네임드 파이프 |
|---|---|---|---|
| 충돌 | 학생 PC 의 다른 개발 도구·Postgres 와 쉽게 충돌 | 없음 | 없음 |
| 구현 | 없음 | 껍데기가 `127.0.0.1:0` 으로 빈 포트를 얻어 `PORT`·`WORKER_URL`·`SERVER_URL`·`DATABASE_URL` 로 넘긴다 | Spring·uvicorn·Postgres 설정 변경, Windows 지원 차이 |

**권장: 실행마다 빈 포트, 모두 `127.0.0.1` 에만 바인딩.** 지금 Spring 은 `server.address` 가 없어 0.0.0.0 에서 듣는다 → 데스크톱 프로필에서 `server.address=127.0.0.1` 로 고정한다(같은 와이파이의 다른 기기가 접근하지 못하게).

로컬 서버라도 브라우저의 다른 웹페이지가 `127.0.0.1` 로 요청을 보낼 수 있다(DNS 재바인딩, CSRF). 대책:

- `Host` 헤더가 `127.0.0.1:<포트>` 가 아니면 거부한다.
- CORS 는 앱 자신의 출처만 허용한다.
- UI 는 껍데기가 주입한 JWT 를 헤더로만 보내고 쿠키 인증은 쓰지 않는다(지금도 헤더 방식).
- `/internal/**` 는 `permitAll` + `X-Internal-Token` 비교다. 토큰이 실행마다 바뀌므로 그대로 둔다.
- `/public/**` 서명 이미지는 데스크톱에서 외부 공개 목적이 사라지므로 서명 검사는 유지하되 앱 화면 용도로만 쓴다.

### 8.2 단일 인스턴스와 자식 프로세스

- `app.requestSingleInstanceLock()`: 두 번째 실행은 기존 창을 앞으로 가져오고 끝난다.
- 데이터 폴더에 `run.lock`(PID 들과 포트)을 쓴다. 이전 실행이 비정상 종료돼 서버·워커·Postgres 가 남아 있으면, 시작할 때 그 PID 가 우리 실행 파일인지 확인하고 끈다. 내장 Postgres 는 `postmaster.pid` 도 정리한다.
- Windows 에서는 자식 프로세스를 **Job Object**(`KILL_ON_JOB_CLOSE`)에 넣어 껍데기가 죽으면 함께 죽게 한다.
- 종료 순서: 진행 중 작업이 있으면 확인 대화상자 → 워커 → 서버 → DB. 작업은 지금처럼 `jobs` 테이블에 남으므로, 다음 실행 때 `RUNNING` 상태로 남은 작업을 `FAILED(중단됨)` 로 바꾸고 "다시 실행" 버튼을 보인다.
- 긴 전사 중에는 절전을 막는다(`powerSaveBlocker`).
- 창을 닫으면 트레이로 내리고 작업은 계속한다. 끝나면 알림.

### 8.3 자동 업데이트

| | electron-updater + GitHub Releases | 자체 서버의 업데이트 목록 | 수동 (새 설치 파일 안내) |
|---|---|---|---|
| 비용 | 무료 (공개 저장소) | 호스팅 | 없음 |
| 차등 업데이트 | NSIS blockmap 으로 바뀐 부분만 | 직접 | 없음 |
| 서명 | Windows 는 서명 없으면 동작은 하지만 SmartScreen 경고, macOS 는 서명·공증이 사실상 필수 | 같음 | 같음 |

**권장: electron-updater + GitHub Releases.** 업데이트 크기를 작게 유지하려고 세 덩어리를 나눈다.

| 덩어리 | 갱신 경로 | 주기 |
|---|---|---|
| 앱 (껍데기·UI·server.jar·워커 코드·Python 런타임) | electron-updater | 자주 |
| 모델 | `models.json` 의 revision 이 바뀔 때만 다운로더가 받음 | 드묾 |
| CUDA 묶음 | CTranslate2 가 요구하는 CUDA 메이저가 바뀔 때만 | 드묾 |

업데이트 전에 DB 를 백업한다(SQLite 는 파일 복사, Postgres 는 `pg_dump`). Flyway 마이그레이션이 실패하면 백업으로 되돌리고 이전 버전으로 다시 설치하도록 안내한다. 워커 Python 코드만 바뀌는 업데이트가 잦을 것이므로 app.asar 바깥의 `resources/worker/` 로 두어 차등 업데이트에 잘 걸리게 한다.

### 8.4 코드 서명

| | Windows 서명 없음 | Windows OV 인증서 | Microsoft Trusted Signing / Azure Artifact Signing | macOS Developer ID + 공증 |
|---|---|---|---|---|
| 비용 (2026년 기준, 구매 전 확인) | 0 | 연 수십만 원, 하드웨어 토큰/클라우드 HSM 필요 | 월 약 10달러 수준, 개인 자격 조건이 국가별로 제한됨 | Apple Developer Program 연 99달러 |
| 사용자 경험 | SmartScreen "Windows의 PC 보호" → "추가 정보 → 실행" | 평판이 쌓일 때까지 경고가 남을 수 있음 | 같음 | 경고 없음 |
| 백신 오탐 | 높음 (Python·Java 런타임 포함 앱) | 낮아짐 | 낮아짐 | - |

**권장:** 졸업 시연·학과 배포 단계는 서명 없이 SmartScreen 안내 문서와 함께 내고, 바이너리 해시를 릴리스 노트에 적는다. 공개 배포로 넓힐 때 Trusted Signing 자격을 확인하고 안 되면 OV 를 산다. macOS 는 공증 없이는 일반 사용자가 열기 어려우므로, 보조 대상인 동안은 "직접 빌드" 안내로 둔다. 자식 프로세스 실행 파일(python.exe, java.exe, Postgres)도 서명 대상에 포함한다.

### 8.5 삭제

- 사용자 단위 NSIS(`perMachine: false`) → 관리자 권한 없이 설치·삭제.
- 삭제 프로그램은 먼저 앱과 자식 프로세스를 끈다(`run.lock` 의 PID).
- 데이터는 세 곳으로 나눠 물어본다.

  | 폴더 | 내용 | 기본 |
  |---|---|---|
  | `%APPDATA%\LectureNote` | DB, 녹음·PDF·노트, 설정 | **남김** (실수로 지우면 학기 노트가 사라진다) |
  | `%LOCALAPPDATA%\LectureNote\models`, `runtime\cuda` | 모델·CUDA (수 GB) | 지울지 물어봄, 기본 지움 |
  | 키체인 항목 | JWT·연동 키 | 데이터를 지울 때만 함께 지움 (데이터를 남기면 키도 남겨야 다시 설치했을 때 연동 토큰을 열 수 있다) |

- 앱 안에 "데이터 내보내기(백업 zip)"와 "모든 데이터 지우기" 메뉴를 둔다.
- LibreOffice 처럼 사용자 동의로 따로 설치한 프로그램은 지우지 않는다.

---

## 9. 서비스 소개 웹페이지와 다운로드

학생은 서비스 소개 페이지에서 설치 파일을 받는다. 웹 서비스가 아니라 **데스크톱 앱을 알리고 받게 하는 페이지**다. 기존 `service-spec-for-figma.md` 의 "1. 랜딩" 화면을 이 페이지로 옮기고, 앱 안에는 랜딩·회원가입 화면을 두지 않는다(로컬 계정을 자동으로 만든다).

### 9.1 호스팅

| | GitHub Pages + GitHub Releases | Vercel/Netlify + GitHub Releases | 학교·자체 서버 |
|---|---|---|---|
| 비용 | 무료 | 무료 등급 | 서버 운영 |
| 설치 파일 저장 | Releases 자산 (파일당 2GB 까지) | 같음 | 직접 |
| 다운로드 주소 | `https://github.com/<소유자>/<저장소>/releases/latest/download/LectureNote-Setup.exe` 로 **항상 최신판** | 같음 | 직접 |
| 자동 업데이트와 관계 | electron-updater 가 같은 Releases 를 본다 → 페이지와 앱이 같은 출처 | 같음 | 업데이트 서버도 따로 |
| 조건 | 저장소(또는 릴리스 전용 저장소)가 공개여야 익명 다운로드 가능 | 같음 | - |

**권장: 페이지는 GitHub Pages, 설치 파일은 GitHub Releases.** 코드 저장소를 공개하기 어렵다면 설치 파일만 올리는 공개 저장소(`lecture-note-releases`)를 따로 둔다. 페이지는 프론트엔드(Next.js)와 같은 디자인 토큰을 쓰는 정적 빌드로 만든다.

### 9.2 페이지 구성

| 구역 | 내용 |
|---|---|
| 첫 화면 | 한 줄 소개("강의 녹음을 올리면 시간대별 노트와 그 시간의 슬라이드가 붙어 나온다"), **Windows 용 내려받기** 버튼(버전·크기 표시), 작은 글씨로 "macOS 는 준비 중" |
| 실제 결과 | 예시 노트 화면 캡처 또는 움직이는 미리보기: 시간대 목차 → 섹션 노트 + 슬라이드 → 질문하면 회차·시각·쪽 인용 |
| 무료로 쓰는 방법 | "내 PC 에서 돌아가고 무료 AI 를 묶어 쓴다"는 구조를 3단계로: 설치 → 무료 AI 연결 → 녹음 올리기. 녹음은 기본적으로 내 PC 밖으로 나가지 않는다는 점 |
| 권장 사양 | 아래 표. "GPU 가 없어도 됩니다 (외부 전사 사용 또는 느린 로컬 전사)" |
| 설치 안내 | SmartScreen "Windows의 PC 보호" 가 뜨면 "추가 정보 → 실행" (서명 전까지), 첫 실행에 모델을 받는 데 필요한 용량과 시간 |
| 연동 | Canvas(경희대 e-campus 등)·LearningX, 노션, velog 로고와 한 줄 설명 |
| FAQ | 정말 무료인가(무료 공급자 한도, 하루 후반 품질 저하 가능), 녹음이 어디로 가나, 학교가 Canvas 토큰을 막았으면, 삭제하면 노트는 어떻게 되나 |
| 바닥 | 버전·변경 내역(Releases 링크), SHA-256 해시, 오픈소스 고지(Whisper·BGE·freellmapi·LibreOffice 등 라이선스), 문의 |

권장 사양 표 (4장 등급과 연결):

| | 최소 | 권장 |
|---|---|---|
| OS | Windows 10 64비트 (22H2) | Windows 11 |
| 메모리 | 8GB | 16GB |
| 디스크 | 여유 6GB (외부 전사·임베딩 사용 시) | 여유 15GB |
| GPU | 없어도 됨 | NVIDIA 4GB 이상 (GTX 1650 급 이상, 드라이버 최신) |
| 네트워크 | 첫 실행 모델 다운로드, LLM 호출 | - |

### 9.3 다운로드 버튼의 동작

- 브라우저의 `navigator.userAgentData`(없으면 UA 문자열)로 OS 를 보고, Windows 면 버튼 하나, 그 밖이면 "Windows PC 에서 받으세요"와 링크 복사 버튼을 보인다. 모바일에서는 "PC 로 링크 보내기"(링크 복사·QR)만.
- 버전·크기·해시는 빌드할 때 Releases API 로 읽어 정적 JSON 으로 넣는다(방문할 때마다 GitHub API 를 부르면 익명 한도 60회/시간에 걸린다).
- 받은 횟수는 Releases 자산의 `download_count` 로 본다. 페이지에 추적 스크립트는 넣지 않는다.
- 설치 파일 이름은 버전 없이 고정(`LectureNote-Setup.exe`)해 `latest/download` 주소가 깨지지 않게 하고, 버전이 붙은 사본도 함께 올린다.

---

## 10. 첫 실행 설정 화면 (UX)

### 10.1 원칙

- **처음 노트 한 개를 만들기까지 5분 + 모델 다운로드 시간.** 필수는 "AI 연결"과 "전사 방식" 둘뿐이고, LMS·노션은 건너뛸 수 있다.
- **추천을 먼저 고른 상태로 보여 준다.** 하드웨어 감지·벤치 결과로 고른 값에 "추천" 배지를 달고, 사용자는 "다음"만 눌러도 된다.
- **기다리는 동안 다음 단계를 한다.** 모델 다운로드는 1단계 직후 뒤에서 시작하고, 진행 막대는 화면 위쪽에 계속 보인다.
- **바로 확인한다.** 키·토큰을 넣으면 그 자리에서 실제 호출로 검사하고 성공/실패 이유를 보여 준다("키가 잘못됨", "학교가 토큰 발급을 막음", "페이지에 통합이 초대되지 않음").
- **언제든 다시 할 수 있다.** 같은 화면이 설정 메뉴에 그대로 있고, 마법사는 중간에 꺼도 이어서 시작한다(진행 상태를 설정에 저장).
- **용어를 숨긴다.** "Whisper large-v3-turbo int8_float16" 대신 "이 PC 의 그래픽카드로 받아쓰기 (약 3분 / 75분 강의)". 기술 이름은 "자세히" 안에.

### 10.2 흐름

```mermaid
flowchart TD
    S0["0. 환영<br/>무엇을 하는 앱인지, 녹음이 PC 밖으로 나가는 경우"] --> S1
    S1["1. PC 확인 (자동, 10초)<br/>GPU·VRAM·드라이버, 메모리, 디스크"] --> S2
    S1 -. "뒤에서 시작" .-> DL[["모델 다운로드<br/>(상단 진행 막대)"]]
    S2["2. AI 연결 (필수)<br/>무료로 시작 / 내 API 키 / 기존 freellmapi"] --> S3
    S3["3. 받아쓰기 방식 (필수)<br/>벤치 결과로 추천"] --> S4
    DL -. "Whisper 준비되면" .-> BENCH[["60초 샘플 벤치"]]
    BENCH -. "결과 반영" .-> S3
    S4["4. 학교 LMS (선택)<br/>Canvas·LearningX"] --> S5
    S5["5. 내보내기 (선택)<br/>노션"] --> S6
    S6["6. 준비 완료<br/>설정 요약 + 첫 과목 만들기 / 예시 노트 보기"]
```

### 10.3 1단계: PC 확인

| 표시 | 판정 근거 | 사용자에게 보이는 문장 (예) |
|---|---|---|
| 그래픽카드 | NVML(드라이버 버전, VRAM), 없으면 WMI `Win32_VideoController` | "NVIDIA GeForce GTX 1660 SUPER (6GB) — 받아쓰기를 빠르게 할 수 있어요" / "NVIDIA 그래픽카드가 없어요 — 외부 받아쓰기를 추천해요" |
| 드라이버 | CUDA 12 지원 최소 버전과 비교 | "드라이버가 오래돼 그래픽카드를 쓸 수 없어요 [드라이버 받기]" |
| 메모리 | 총 RAM | 8GB 미만이면 "모델을 하나씩만 올려요(조금 느려짐)" |
| 디스크 | 데이터 폴더 드라이브 여유 공간 | 필요한 용량과 비교, 모자라면 다른 드라이브 선택 |

이 결과로 받을 묶음을 정해 바로 다운로드를 시작한다(NVIDIA 면 CUDA 묶음 + Whisper, 아니면 Whisper 만. 외부 받아쓰기를 고르면 나중에 취소).

### 10.4 2단계: AI 연결

세 개의 카드 중 하나를 고른다. 기본 선택은 첫 번째.

| 카드 | 설명 | 입력 | 확인 방법 |
|---|---|---|---|
| **무료로 시작 (추천)** | 무료 AI 여러 곳을 묶어 쓴다(번들 freellmapi). 한도가 차면 자동으로 다음 곳으로 | 공급자별 키 입력 칸 목록. 위에서부터 "키 없이 바로 사용"(keyless 공급자 켜기) → Google Gemini → Groq → OpenRouter … 각 줄에 **[키 발급 페이지 열기]** 버튼과 "1분, Google 계정만 있으면 됨" 같은 난이도 표시 | 키를 넣으면 freellmapi `POST /api/keys` 로 추가하고 해당 공급자로 짧은 호출을 보내 초록 체크. 최소 1개가 되면 "다음" 활성화 |
| 내 API 키 | 유료 OpenAI·Anthropic·Gemini 키 | 공급자 선택 + 키 | 모델 목록 호출 |
| 이미 쓰는 freellmapi | 다른 PC·Docker 에 있는 freellmapi | 주소 + 통합 키 | `/v1/models` |

- 무료 카드에는 한계를 숨기지 않는다: "무료 한도가 있어 하루에 여러 회차를 만들면 나중 회차는 품질이 낮거나 늦어질 수 있어요. 키를 2~3곳 넣으면 안정적이에요."
- 키 발급 안내는 공급자마다 3~4장짜리 그림 설명을 "?" 로 연다(가입 → 키 메뉴 → 복사). 화면 구조가 자주 바뀌는 사이트라 그림 설명은 앱이 아닌 소개 페이지 쪽에 두고 링크한다(앱 업데이트 없이 고칠 수 있게).
- 키는 6장의 방식대로 암호화해 저장하고 끝 4자리만 보인다.
- 고급: "freellmapi 대시보드 열기"(한도·로그 확인), "외부 AI 사용 기본값"(작업 옵션 `allowExternalLlm`).

### 10.5 3단계: 받아쓰기 방식

Whisper 다운로드가 끝나면 4.4 의 60초 벤치를 자동으로 돌려 예상 시간을 채운다. 끝나기 전에는 "측정 중" 으로 두되 선택은 할 수 있다.

| 선택지 | 보여 줄 정보 | 추천 조건 |
|---|---|---|
| 이 PC 의 그래픽카드 | "75분 강의 약 N분", "녹음이 PC 밖으로 나가지 않아요", 필요한 다운로드(Whisper 1.6GB + CUDA 약 1.8GB) | NVIDIA, 벤치 배율 2배 이상 |
| 이 PC 의 CPU | "75분 강의 약 N분 — 밤새 돌려 두기 좋아요" | GPU 없음, 벤치 배율 0.7배 이상 |
| 외부 받아쓰기 (Groq 등) | "가장 빠르고 PC 사양과 상관없어요", "녹음 파일이 외부 서비스로 전송돼요", 무료 한도 | 로컬 배율 0.7배 미만 |

- "외부 받아쓰기"를 고르면 Groq 키 입력 칸이 펼쳐진다(2단계에서 이미 넣었으면 재사용). freellmapi 의 `/v1/audio/transcriptions` 경로도 선택지로 둔다.
- "자세히"에 모델 이름, 배치 크기(auto), VRAM 측정값, 다시 측정 버튼.
- 회차마다 바꿀 수도 있다는 문장을 붙인다(업로드 화면의 고급 옵션 `sttProvider`).
- 같은 화면 아래에 **검색 품질** 한 줄: "이 PC 에서 검색 모델 쓰기(약 1.2GB, 추천) / 외부 임베딩 쓰기". 기본은 로컬.

### 10.6 4단계: 학교 LMS (선택)

1. 학교 선택: 목록(경희대 e-campus 등 알려진 Canvas 주소)에서 고르거나 주소를 직접 입력.
2. "Canvas 에서 토큰 만들기" 안내: [LMS 열기] 버튼이 `<학교 주소>/profile/settings` 를 기본 브라우저로 연다. 옆에 3장짜리 그림 설명(계정 → 설정 → 새 액세스 토큰 → 복사).
3. 토큰 붙여넣기 → 서버가 `/api/v1/users/self` 로 확인 → "OOO 님, 수강 과목 6개를 찾았어요".
4. 과목 목록을 보여 주고 체크한 과목을 앱의 과목으로 바로 만든다(이름 그대로, 바꿀 수 있음).
5. 실패 문장: 토큰이 틀림 / 학교가 학생 토큰 발급을 막음(→ "PDF 를 직접 올려도 돼요") / 학교 주소가 Canvas 가 아님.

"PPT·PPTX 자료가 있으면" 안내는 여기서 하지 않고, 처음 PPTX 를 고를 때 5.3 순서대로 묻는다.

### 10.7 5단계: 내보내기 (선택)

- 노션: [노션 통합 만들기] 링크 → 토큰 붙여넣기 → 노트를 넣을 페이지 링크 붙여넣기 → "그 페이지의 … → 연결에 통합을 추가했나요?" 를 그림으로 → 확인 호출. 실패하면 "통합이 초대되지 않음"을 그림과 함께.
- velog: 설정할 것이 없다. "노트 화면의 내보내기 → velog 를 누르면 붙여넣기 도우미가 열려요" 한 줄과 슬라이드 저작권 안내.

### 10.8 6단계: 준비 완료

- 설정 요약 카드: AI(무료 · 공급자 3곳), 받아쓰기(이 PC 그래픽카드 · 75분 약 3분), LMS(경희대 · 과목 6개), 노션(연결됨). 각 카드에 [바꾸기].
- 모델 다운로드가 아직이면 "받는 중이어도 과목 만들기·자료 가져오기는 할 수 있어요".
- 버튼: **[첫 강의 올리기]**(기본), [예시 노트 둘러보기](앱에 넣어 둔 OT 강의 예시).
- 대시보드 상단에 "설정 3/5 완료" 같은 작은 체크리스트를 남겨, 건너뛴 LMS·노션을 나중에 이어 하게 한다.

### 10.9 설정 메뉴와 상태 표시

마법사 뒤에도 같은 내용을 설정의 탭(AI 연결 / 받아쓰기 / LMS / 내보내기 / 저장 공간 / 업데이트)으로 둔다. 상시 상태:

| 위치 | 내용 |
|---|---|
| 상단 바 작은 점 | AI 연결 상태(초록 정상 / 노랑 무료 한도 근접 / 빨강 모든 공급자 실패). 누르면 freellmapi `/v1/providers`·`/v1/quota-forecast` 요약(`scripts/llm_status.py` 와 같은 정보)과 "한도가 풀리는 시각" |
| 저장 공간 탭 | 모델·녹음·노트별 사용량, 녹음 원본 지우기(노트는 유지), 모델 지우기 |
| 작업 실패 화면 | 실패 원인별로 해결 버튼: 한도 초과 → "다른 무료 키 추가", GPU 메모리 부족 → "CPU 로 다시", 외부 받아쓰기 실패 → "이 PC 로 다시" |

### 10.10 구현 메모

- 마법사 화면은 UI(Next.js)의 `/setup/*` 경로로 만들고, 하드웨어 감지·키체인·브라우저 열기처럼 OS 가 필요한 일만 껍데기 API(`window.desktop.*`)로 한다.
- 새 서버 API (안): `GET /api/setup/state`, `PUT /api/setup/llm`, `PUT /api/setup/stt`, `GET /api/system/hardware`, `GET /api/system/downloads`(SSE), `POST /api/system/benchmark`. freellmapi 관리 호출은 서버가 중계해 UI 가 freellmapi 대시보드 토큰을 알 필요가 없게 한다.
- `service-spec-for-figma.md` 에 화면 13 "첫 실행 설정"(10.2 의 6단계)과 소개 페이지를 추가하고, "2. 회원가입 / 로그인"은 데스크톱에서 빼는 것으로 고친다.

---

## 11. 단계별 이행 계획

각 단계가 끝나면 앱이 동작하는 상태여야 한다.

| 단계 | 목표 | 할 일 | 완료 기준 |
|---|---|---|---|
| **0. 준비** (코드 정리) | 개발 환경에서 데스크톱 조건을 미리 맞춘다 | ① 서버 `server.address`, 워커 `--host` 를 127.0.0.1 로 ② 포트·URL 을 전부 환경변수로 (이미 대부분 됨) ③ `INTEGRATION_SECRET`·`JWT_SECRET`·`INTERNAL_TOKEN` 이 기본값이면 데스크톱 프로필에서 시작 거부 ④ `run_node` 가 `NODE_BINARY` 를 보게 ⑤ `stt.py` 의 ffmpeg CLI → PyAV ⑥ `STORAGE_ROOT`·모델 캐시 경로를 데이터 폴더 기준으로 | 기존 테스트(워커 39개, 서버 12개) 통과, `scripts/e2e.py` 통과 |
| **1. Docker 떼기** | 개발 PC 에서 Docker 없이 전체 흐름 | 내장 Postgres(+pgvector) 실행기를 정식 스크립트로 (시간대 데이터 문제 해결, 임의 포트, 무작위 비밀번호). `docker-compose.yml` 은 선택 사항으로 남김 | BIOS SVM 이 꺼진 상태에서 e2e 통과 |
| **2. 크기 줄이기** | 설치 파일에 torch·CUDA 가 들어가지 않게 | ① BGE-M3·재순위를 ONNX Runtime 으로 (README 의 매핑 33/40, 검색·보류 4/4 재측정) ② VRAM 측정을 NVML 로 ③ CUDA DLL 을 `runtime/cuda/` 에서 찾게 ④ 모델 다운로더 + `models.json` + 디스크 확인 + 이어받기 | torch 없는 venv 에서 e2e 통과, 정확도가 README 수치와 같은 수준 |
| **3. 껍데기와 설치 파일** | Windows 설치 파일 하나 | ① Electron 껍데기: 자식 프로세스 기동·포트·Job Object·단일 인스턴스·트레이 ② python-build-standalone + jlink 런타임 CI 빌드 ③ `safeStorage` 비밀값 ④ freellmapi 서버 번들(Electron-as-Node, better-sqlite3 재빌드) ⑤ 첫 실행 설정 화면 0~6단계(10장)와 자동 로컬 계정 ⑥ 내보내기 zip + velog 도우미 ⑦ PPTX 변환기 순서(PowerPoint COM → LibreOffice) ⑧ electron-updater ⑨ 소개 웹페이지(GitHub Pages) + Releases 다운로드 버튼(9장) | **깨끗한 Windows 11 VM**(GPU 없음)과 개발 PC(GTX 1660 SUPER) 양쪽에서 설치 → 첫 노트 생성 → 삭제까지 |
| **4. SQLite 이행** (선택: 서버 병합) | DB 프로세스 제거 | ① 새 마이그레이션(SQLite) ② 3.1 표의 쿼리 약 10곳 ③ sqlite-vec·FTS5 로 검색 (RRF 결과 비교) ④ Postgres → SQLite 가져오기 도구 (1~3단계 사용자용) ⑤ 이때 서버를 Python 으로 합칠지 결정 | 검색 top-1/top-3·보류 결과가 Postgres 판과 같음, 가져오기 후 노트·연동 유지 |
| **5. 넓히기** | 다양한 PC, macOS | ① CPU 노트북 1~2종 벤치 → 4.4 경계값 조정, 작은 Whisper 모델 선택지 ② macOS arm64 빌드(CPU / mlx-whisper 백엔드 검토) ③ 코드 서명 ④ 2GB VRAM GPU 에서 모델 내리기·순차 상주 확인 | 등급 G1~G4 PC 에서 첫 노트 생성 성공 |

### 단계 사이의 의존 관계

- 0 → 1 → 3 은 순서대로. 2 는 0 이후 1·3 과 병렬로 할 수 있지만, 3 의 설치 파일 크기 목표는 2 가 끝나야 맞는다.
- 4 는 3 이 나간 뒤에 해도 된다(가져오기 도구가 필요해지는 대신, 그 전까지는 코드 변경 없이 배포 가능).

---

## 12. 결정 요약

| 결정 | 권장 | 다음 대안 |
|---|---|---|
| 껍데기 | Electron | Tauri 2 (메모리 우선일 때) |
| 워커 묶기 | python-build-standalone + 미리 설치한 site-packages | PyInstaller onedir |
| 서버 묶기 | jlink + jar | 4단계에서 Python 병합 |
| DB | 1단계 내장 Postgres + pgvector → 최종 SQLite + FTS5 + sqlite-vec | SQLite + numpy 벡터 |
| 임베딩·재순위 런타임 | ONNX Runtime (CUDA / DirectML / CPU) | torch CPU 판 |
| CUDA DLL | NVIDIA 일 때만 첫 실행에 PyPI wheel 에서 받기 | 설치 파일 두 종류(GPU 판/일반 판) |
| 전사 위치 | 첫 실행 벤치마크로 로컬/API 기본값 | 사용자가 언제든 변경 |
| PPTX | PowerPoint COM → LibreOffice (동의 후 설치) | PDF 만 받기 |
| 비밀값 | 설치마다 생성, Electron `safeStorage`, 내부 토큰은 실행마다 | OS 키체인 직접 |
| 사용자 토큰 | DB 에 AES-GCM 암호문, 키만 키체인 | 토큰 자체를 키체인에 |
| LLM | freellmapi 번들을 "무료로 시작" 기본으로, 키는 우리 설정 화면에서 입력 | 내 유료 키 직접 / 기존 freellmapi 주소 |
| 배포 경로 | 소개 웹페이지(GitHub Pages) + Releases `latest/download` 버튼 | Vercel/Netlify |
| 첫 실행 | 6단계 설정 화면, 필수는 AI 연결·받아쓰기 방식 둘 | 설정 메뉴에서 같은 화면 재사용 |
| 내보내기 이미지 | zip 기본 + velog 붙여넣기 도우미, velog 는 슬라이드 기본 끔 | 사용자 이미지 저장소 업로드 |
| 포트 | 실행마다 빈 포트, 127.0.0.1 만, Host 헤더 검사 | - |
| 업데이트 | electron-updater + GitHub Releases, 모델·CUDA 는 따로 | 수동 |
| 서명 | 학과 배포는 서명 없이 안내, 공개 배포 때 Trusted Signing 또는 OV | - |
| 삭제 | 사용자 단위 NSIS, 사용자 데이터는 기본 남김 | - |

## 13. 확인이 필요한 것 (추정으로 남긴 값)

- ONNX int8 BGE-M3·재순위의 실제 크기와 정확도 (2단계에서 측정).
- CTranslate2 가 실제로 쓰는 cuDNN DLL 만 남겼을 때의 크기.
- CPU 전용 PC 의 large-v3-turbo int8 실시간 배율.
- 완성된 설치 파일 크기 (표의 0.4~0.6GB 는 추정).
- velog 편집기의 이미지 끌어 놓기·붙여넣기 업로드 동작.
- Microsoft Trusted Signing 의 한국 개인 개발자 자격, 2026년 인증서 가격.
- Spring Boot 4 + Hibernate 의 SQLite 커뮤니티 방언 호환성.
- freellmapi 관리 API(`/api/keys`)를 앱이 대신 부를 때의 인증 방식(대시보드 세션 토큰을 껍데기가 어떻게 만들지)과, freellmapi 업데이트 때 API 가 바뀌는지.
- freellmapi 를 묶어 배포할 때 각 무료 공급자 약관상 문제가 없는지(키는 학생 본인 것이므로 개인 사용 전제).
