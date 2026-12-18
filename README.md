<div align="center">

<img src="landing/public/og.png" alt="다시노트 — 강의 녹음이 시간대별 노트가 돼요" width="100%">

# 다시노트 (dasi)

**수업을 다시 생생하게 들려주는, 시간대별 강의 노트**

강의 녹음과 강의자료 PDF를 넣으면 주제가 바뀌는 곳마다 나눠 줄글로 정리하고,<br>
구간마다 몇 분에 나온 이야기인지, 그때 띄운 슬라이드가 무엇인지 함께 붙여 주는 무료 Windows 앱이에요.

[![최신 버전](https://img.shields.io/github/v/release/FreakRYU/dasi?label=%EC%B5%9C%EC%8B%A0%20%EB%B2%84%EC%A0%84&color=7c3aed)](https://github.com/FreakRYU/dasi/releases/latest)
![Windows 10·11](https://img.shields.io/badge/Windows-10%20%C2%B7%2011%20(64%EB%B9%84%ED%8A%B8)-0078D4)
![무료](https://img.shields.io/badge/%EA%B0%80%EA%B2%A9-%EB%AC%B4%EB%A3%8C-e5195e)

[**⬇ Windows용 받기**](https://github.com/FreakRYU/dasi/releases/latest/download/dasi-setup.exe) &nbsp;·&nbsp;
[소개 페이지](https://freakryu.github.io/dasi/) &nbsp;·&nbsp;
[버그·제안 남기기](https://github.com/FreakRYU/dasi/issues)

</div>

---

## 이런 고민에서 시작했어요

- 수업 중에 한 번 놓치면 그 뒤로 이야기를 따라가기 어렵다.
- 교수님이 "이건 중요해요" 하신 부분이 시험 때는 기억나지 않는다.
- 녹음은 해 두었지만 1시간 넘는 파일에서 필요한 곳을 찾아 다시 듣기가 막막하다.
- 슬라이드, 녹음, 필기가 따로 흩어져 있어서 맞춰 보는 데 시간이 많이 든다.
- 받아쓰기·요약 서비스는 대부분 유료다.

다시노트는 녹음과 강의자료를 한데 묶어 **"몇 분에, 어떤 슬라이드를 띄우고, 무슨 이야기를 했는지"** 가 보이는 노트로 만들어 줘요. 모르는 곳만 골라 그 시각부터 다시 들을 수 있어요.

## 주요 기능

| | |
|---|---|
| 🕒 **시간대별 노트** | AI가 받아쓴 글을 읽고 주제가 바뀌는 곳마다 구간을 나눠요. 구간마다 줄글 정리, 그때 띄운 슬라이드, 개념 그림이 붙고 맨 위에 전체 요약이 달려요. |
| 🎙️ **내 PC에서 받아쓰기** | 공개 음성 인식 모델 Whisper를 내 PC에서 돌려요. 요금도, 하루 사용량 제한도 없고 녹음 파일은 PC 밖으로 나가지 않아요. |
| 🤖 **무료 AI로 정리** | 앱에 들어 있는 freellmapi가 Gemini, Groq 같은 여러 곳의 무료 사용량을 하나로 묶어요. 한 곳이 차면 다음 곳으로 넘겨요. |
| 💬 **노트 챗봇** | 보던 노트에 바로 묻고, 답의 근거가 된 시각을 누르면 그 부분으로 가서 들려줘요. |
| 🔎 **과목 전체 질문** | 쌓인 노트 전체에서 찾아 **회차·시각·쪽**까지 붙여 답해요. 근거가 없으면 지어내지 않고 답을 보류해요. |
| ✏️ **노트 편집** | 정리된 노트를 내 말로 고치고, 자료를 끼워 넣을 수 있어요. |
| 📚 **LMS 연결** | 학교 LMS(Canvas) 토큰을 한 번 넣어 두면 주차학습·공지·게시판의 PDF와 PPT를 골라 바로 붙여요. |
| 📤 **내보내기** | 노션 페이지(슬라이드 이미지 포함), velog 글, 마크다운 파일(.zip, Obsidian·Typora용)로 내보내요. |
| 🌗 **어두운·밝은 화면** | 제목줄의 해·달 단추로 바꿀 수 있어요. |

## 화면

<table>
  <tr>
    <td width="50%"><img src="landing/public/media/io.webp" alt="시간대별 노트"><br><b>시간대별 노트</b> — 주제가 바뀌는 지점마다 나눈 정리와 그림</td>
    <td width="50%"><img src="landing/public/media/chat-poster.webp" alt="노트 챗봇"><br><b>노트 챗봇</b> — 답의 근거 시각으로 바로 이동</td>
  </tr>
  <tr>
    <td><img src="landing/public/media/ask-poster.webp" alt="과목 전체 질문"><br><b>과목 전체 질문</b> — 회차·시각·쪽까지 붙는 답</td>
    <td><img src="landing/public/media/edit.webp" alt="노트 편집"><br><b>노트 편집</b> — 내 말로 고치고 자료 끼워 넣기</td>
  </tr>
</table>

## 어떻게 만들어지나요

```mermaid
flowchart LR
    A["🎙️ 강의 녹음"] --> B["Whisper 받아쓰기<br/>(내 PC)"]
    P["📄 강의자료 PDF·PPT<br/>(직접 올리기 / LMS)"] --> D
    B --> C["시간대 나누기<br/>(빠른 모델)"]
    C --> D["구간별 정리 + 슬라이드 맞추기<br/>(똑똑한 모델)"]
    D --> E["그림 · 전체 요약"]
    E --> F["📝 시간대별 노트"]
    F --> G["검색 색인<br/>(BGE-M3 + 키워드)"]
    G --> H["💬 노트 챗봇 · 과목 전체 질문"]
    F --> X["📤 노션 · velog · 마크다운"]
```

1. **받아쓰기** — faster-whisper(large-v3-turbo)로 녹음 파일 전체를 받아써요. 줄마다 말한 시각이 붙어요.
2. **시간대 나누기** — 슬라이드 제목을 함께 보며 주제가 바뀌는 곳을 찾아 구간을 나눠요.
3. **구간별 정리** — 구간마다 받아쓴 글과 강의 PDF를 함께 보고 줄글로 정리해요. 시각 표시는 모델이 아니라 코드가 붙여서 틀리지 않아요.
4. **슬라이드 맞추기** — 받아쓴 글과 슬라이드의 유사도를 순서 제약을 둔 동적 계획법으로 맞춰, 그때 띄운 슬라이드를 찾아요.
5. **검색과 답변** — 벡터 검색과 형태소 키워드 검색을 섞고(RRF) 재순위를 매겨, 근거를 인용한 답을 만들어요.

## 설치

1. [**dasi-setup.exe**](https://github.com/FreakRYU/dasi/releases/latest/download/dasi-setup.exe)를 받아 실행해요. 관리자 권한 없이 내 계정에만 설치돼요.
2. "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행**을 눌러요. 아직 코드 서명을 하지 않아서 뜨는 창이에요.
3. 첫 실행 때 AI 연결과 받아쓰기 방식만 고르면 바로 쓸 수 있어요. 받아쓰기 모델은 그동안 뒤에서 내려받아요.

새 버전이 나오면 앱이 알아서 업데이트해요.

| | 최소 | 권장 |
|---|---|---|
| 운영체제 | Windows 10 64비트 | Windows 11 |
| 메모리 | 8GB | 16GB |
| 디스크 여유 | 6GB | 15GB |
| 그래픽카드 | 없어도 됨 (CPU로 받아쓰기) | NVIDIA 4GB 이상 |
| 인터넷 | 모델을 처음 내려받을 때와 AI로 정리할 때 필요 | |

## 자주 묻는 질문

<details>
<summary><b>정말 무료인가요?</b></summary>

앱은 무료예요. 정리에 쓰는 AI는 Gemini, Groq 같은 곳의 무료 사용량을 써요. 하루에 여러 회차를 한꺼번에 만들면 사용량이 차서 늦어질 수 있는데, 키를 두세 곳 넣어 두면 덜해요.
</details>

<details>
<summary><b>녹음 파일은 어디로 가나요?</b></summary>

받아쓰기를 이 PC에서 하면 녹음 파일은 밖으로 나가지 않아요. 정리할 때는 받아쓴 글이 고른 AI 서비스로 보내져요. 회차마다 외부 전송을 끌 수도 있어요.
</details>

<details>
<summary><b>그래픽카드가 없으면 못 쓰나요?</b></summary>

CPU로도 받아쓸 수 있어요. 그래픽카드보다 시간이 더 걸리니, 긴 강의는 자기 전에 걸어 두면 편해요.
</details>

<details>
<summary><b>학교가 Canvas 토큰 발급을 막아 두었어요</b></summary>

LMS 연결은 건너뛰고 강의 PDF를 직접 올리면 돼요. 노트에 슬라이드가 붙는 건 똑같아요.
</details>

<details>
<summary><b>macOS에서도 되나요?</b></summary>

지금은 Windows 10·11 64비트만 있어요. macOS 판은 Windows 판이 안정되면 낼 계획이에요.
</details>

---

## 개발자용

### 구조

설치 파일 하나에 아래가 모두 들어 있고, Electron 앱이 실행할 때 각 부분을 내 PC 안(127.0.0.1)에서만 띄워요. Docker나 따로 운영하는 서버는 필요 없어요.

```mermaid
flowchart LR
    UI["Electron + React<br/>(desktop/)"] -- "HTTP" --> S["Spring Boot 서버<br/>(lecture-note-backend/server)"]
    S -- "작업 요청" --> W["FastAPI AI 워커<br/>(lecture-note-backend/worker)"]
    W -- "진행 상황" --> S
    S --> DB[("PostgreSQL + pgvector<br/>(내장)")]
    W --> DB
    W --> M["Whisper · BGE-M3 · 재순위 모델"]
    W -- "LiteLLM" --> L["freellmapi<br/>(무료 AI 묶음)"]
```

| 폴더 | 내용 |
|---|---|
| [`desktop/`](desktop) | Electron + Vite + React 데스크톱 앱. 설치 파일(NSIS)·자동 업데이트·첫 실행 설정 |
| [`lecture-note-backend/server/`](lecture-note-backend/server) | Spring Boot (Java). 과목·회차, 파일 업로드, 작업 상태, LMS(Canvas) 연동, 노션·velog·마크다운 내보내기 |
| [`lecture-note-backend/worker/`](lecture-note-backend/worker) | FastAPI (Python). 받아쓰기, 슬라이드 매핑, 노트 생성 파이프라인, 그림, 검색·질의응답 |
| [`landing/`](landing) | 소개 페이지 (Next.js 정적 빌드 → GitHub Pages) |
| [`docs/`](docs) | 데스크톱 배포 설계 등 문서 |
| [`tools/`](tools) | 개발용 스크립트 |

백엔드 파이프라인, 프롬프트, 검증 결과는 [`lecture-note-backend/README.md`](lecture-note-backend/README.md)에 자세히 있어요.

### 실행과 빌드

```powershell
cd desktop
npm install
npm run dev        # 개발 모드로 앱 실행
npm run dist       # 설치 파일(dasi-setup.exe) 만들기
```

```powershell
cd landing
npm install
npm run dev        # 소개 페이지 미리보기
```

### 라이선스

다시노트는 [GNU AGPL v3.0](LICENSE)으로 배포해요. PDF 처리에 쓰는 PyMuPDF가 AGPL-3.0이라 앱 전체도 같은 라이선스를 따라요. 고쳐서 배포하거나 서비스로 제공하면 바꾼 소스도 같은 라이선스로 공개해야 해요.

### 사용한 오픈소스

주요 구성은 Whisper · faster-whisper (MIT), BGE-M3 (MIT), bge-reranker-v2-m3 (Apache-2.0), PyMuPDF (AGPL-3.0), Kiwi (Apache-2.0), LiteLLM (MIT), freellmapi (MIT), Electron (MIT), Spring Boot (Apache-2.0), PostgreSQL · pgvector (PostgreSQL License), Pretendard (OFL), Microsoft Fluent Emoji (MIT), LobeHub Icons (MIT)예요. 각 로고는 해당 회사의 상표예요.

설치 파일에 함께 들어가는 오픈소스 전체(파이썬 패키지, 자바 라이브러리, Node 패키지)의 이름·버전·라이선스는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있어요. `cd desktop && npm run notices`로 다시 만들 수 있어요.

<div align="center">
<br>
<sub>다시노트 · 경희대학교 컴퓨터공학과 졸업프로젝트 · 2026</sub>
</div>
