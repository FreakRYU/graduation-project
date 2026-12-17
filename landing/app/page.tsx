import Features from "@/components/Features";
import Hook from "@/components/Hook";
import Flow from "@/components/Flow";
import Gateway from "@/components/Gateway";
import Pipeline from "@/components/Pipeline";
import ScrollFx from "@/components/ScrollFx";
import SecBg from "@/components/SecBg";
import Shot from "@/components/Shot";
import Transcribe from "@/components/Transcribe";
import Version from "@/components/Version";
import { site } from "@/lib/site";

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function Download({ className = "" }: { className?: string }) {
  if (!site.download) return <span className={`btn btn--main btn--soon ${className}`}>Windows용 곧 공개</span>;
  return (
    <a className={`btn btn--main ${className}`} href={site.download}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M2 3.6 8.4 2.7v6.2H2Zm7.3-1 8.7-1.2v7.5H9.3ZM2 9.8h6.4V16L2 15.1Zm7.3 0H18v7.6l-8.7-1.2Z" />
      </svg>
      Windows용 받기
    </a>
  );
}

const faq = [
  {
    q: "정말 무료인가요?",
    a: "앱은 무료예요. 정리에 쓰는 AI는 Gemini, Groq 같은 곳의 무료 사용량을 써요. 하루에 여러 회차를 한꺼번에 만들면 사용량이 차서 늦어질 수 있는데, 키를 두세 곳 넣어 두면 덜해요.",
  },
  {
    q: "녹음 파일은 어디로 가나요?",
    a: "받아쓰기를 이 PC에서 하면 녹음 파일은 밖으로 나가지 않아요. 정리할 때는 받아쓴 글이 고른 AI 서비스로 보내져요. 회차마다 외부 전송을 끌 수도 있어요.",
  },
  {
    q: "그래픽카드가 없으면 못 쓰나요?",
    a: "CPU로도 받아쓸 수 있어요. 그래픽카드보다 시간이 더 걸리니, 긴 강의는 자기 전에 걸어 두면 편해요.",
  },
  {
    q: "학교가 Canvas 토큰 발급을 막아 두었어요",
    a: "LMS 연결은 건너뛰고 강의 PDF를 직접 올리면 돼요. 노트에 슬라이드가 붙는 건 똑같아요.",
  },
  {
    q: "앱을 지우면 노트도 사라지나요?",
    a: "지울 때 노트와 녹음은 남겨 두는 게 기본이에요. 내려받은 받아쓰기 모델(몇 GB)을 같이 지울지는 따로 물어봐요.",
  },
  {
    q: "macOS에서도 되나요?",
    a: "지금은 Windows 10·11 64비트만 있어요. macOS 판은 Windows 판이 안정되면 낼 계획이에요.",
  },
];

export default function Page() {
  return (
    <>
      <ScrollFx />
      <header className="top">
        <div className="wrap top__in">
          <a className="mark" href="#main" aria-label={`${site.name} 처음으로`}>
            <span className="mark__word">{site.wordmark}</span>
            <span className="mark__ko">{site.name}</span>
          </a>
          <nav className="top__nav" aria-label="페이지 안내">
            <a href="#features">기능</a>
            <a href="#flow">흐름</a>
            <a href="#stt">받아쓰기</a>
            <a href="#install">설치</a>
            <a href="#faq">질문</a>
          </nav>
          <a className="top__gh" href={site.code} aria-label="GitHub에서 소스 코드 보기">
            <GitHubIcon />
            <span>코드</span>
          </a>
          <Download className="btn--small" />
        </div>
      </header>

      <main id="main">
        <Hook />

        <section id="start" className="hero hero--shot">
          <SecBg kind="silk" />
          <div className="wrap hero__in">
            <div className="hero__text">
              <p className="hero__series">
                다시노트 · 무료 강의 노트 앱 <span>Windows · <Version /></span>
              </p>
              <h1>수업을 다시 생생하게 들려주는, 시간대별 강의 노트</h1>
              <p className="hero__lede">
                녹음 파일과 강의 PDF를 넣으면 주제가 바뀌는 곳마다 나눠서, 키워드가 아니라 줄글로 정리해요. 구간마다 몇
                분에 나온 이야기인지, 그때 띄운 슬라이드가 무엇인지 함께 붙어서 모르는 곳만 골라 다시 들을 수 있어요.
              </p>
            </div>
            <div className="hero__side">
              <div className="hero__actions">
                <Download />
                <a className="btn btn--line" href="#features">
                  기능 둘러보기
                </a>
              </div>
            </div>
            <Shot
              className="hero__shot"
              title="다시노트 · 7회차 노트 · 데드락"
              m={{ kind: "video", src: "note.mp4", poster: "note-poster.webp", w: 1600, h: 860 }}
              eager
            />
          </div>
        </section>

        <section id="features" className="sec sec--features">
          <SecBg kind="aurora" />
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>실제 앱 화면으로 보는 기능</h2>
            </div>
            <Features />
          </div>
        </section>

        <section id="flow" className="sec sec--flow">
          <SecBg kind="sweep" />
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>수업 자료부터 질문까지 한 앱에서 이어지는 흐름</h2>
              <p>
                LMS에서 강의자료를 가져오고, 녹음을 받아써서, 둘을 맞춰 시간대별 노트로 정리해요. 정리한 노트는 노션이나
                velog로 내보내고, 쌓인 노트를 바탕으로 과목 전체에 질문할 수 있어요. 파일을 이 프로그램 저 프로그램으로
                옮길 일이 없어요.
              </p>
            </div>
            <Flow />
          </div>
        </section>

        <section id="stt" className="sec sec--stt">
          <SecBg kind="eq" />
          <div className="wrap sec__in sec__split sec__split--flip">
            <div className="sec__head">
              <h2>무료로 하는 녹음 받아쓰기</h2>
              <p>
                받아쓰기는 공개된 음성 인식 모델인 Whisper로 해요. 모델을 내 PC에 받아 두고 돌리니까 요금이 나가지
                않고, 하루에 쓸 수 있는 양도 정해져 있지 않아요. 녹음 파일도 PC 밖으로 나가지 않아요.
              </p>
              <p>
                받아쓴 글에는 말한 시각이 줄마다 붙어서, 노트의 시간대 정리도 여기서 나와요.
              </p>
            </div>
            <Transcribe />
          </div>
        </section>

        <section id="pipeline" className="sec sec--pc">
          <SecBg kind="rings" />
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>받아쓴 글이 시간대별 노트가 되기까지</h2>
              <p>
                AI가 받아쓴 글을 읽고 주제가 바뀌는 곳마다 구간을 나눠요. 구간마다 받아쓰기와 강의 PDF를 함께 보고
                정리한 다음, 그때 띄워 둔 슬라이드를 찾아 붙이고 맨 위에 전체 요약을 달아요.
              </p>
            </div>
            <Pipeline />
          </div>
        </section>

        <section id="free" className="sec sec--free">
          <SecBg kind="tide" />
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>무료 AI로 하는 정리</h2>
              <p>
                시간대를 나누는 일은 빠른 모델이 금방 끝내고, 구간마다 내용을 정리하고 전체를 요약하는 일은 똑똑한
                모델이 꼼꼼하게 해요. 앱에 들어 있는 freellmapi가 여러 곳의 무료 사용량을 하나로 묶어 두어서, 한
                곳의 사용량이 떨어지면 다음 곳으로 넘겨요. 키는 처음 설정할 때 한 번만 넣으면 돼요.
              </p>
            </div>
            <Gateway />
          </div>
        </section>

        <section id="connect" className="sec sec--connect">
          <SecBg kind="ribbon" />
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>LMS에서 강의자료 가져오고 노션·velog로 내보내기</h2>
              <p>
                학교 LMS(Canvas) 토큰을 한 번 넣어 두면 주차학습·공지·게시판에 올라온 PDF와 PPT를 골라 바로 붙일 수
                있어요. 다 만든 노트는 노션 페이지, velog 글, 마크다운 파일로 내보내요.
              </p>
            </div>
            <div className="pair">
              <div className="panel">
                <b className="panel__title">e-campus · 운영체제</b>
                <ul className="files">
                  <li>
                    <span className="files__kind">PDF</span>
                    <span>7주차 I/O Systems</span>
                    <em>주차학습</em>
                  </li>
                  <li>
                    <span className="files__kind files__kind--ppt">PPTX</span>
                    <span>Interrupt Handling 보충자료</span>
                    <em>공지</em>
                  </li>
                  <li>
                    <span className="files__kind">PDF</span>
                    <span>6주차 Memory Management</span>
                    <em>주차학습</em>
                  </li>
                  <li>
                    <span className="files__kind">PDF</span>
                    <span>중간고사 범위 안내</span>
                    <em>게시판</em>
                  </li>
                </ul>
              </div>
              <div className="panel">
                <b className="panel__title">7회차 노트 내보내기</b>
                <ul className="targets">
                  <li className="is-on">
                    <span>노션 페이지</span>
                    <em>슬라이드 이미지까지 같이 올라가요</em>
                  </li>
                  <li>
                    <span>velog 마크다운</span>
                    <em>복사해서 글쓰기 화면에 붙여 넣어요</em>
                  </li>
                  <li>
                    <span>마크다운 파일 (.zip)</span>
                    <em>Obsidian, Typora에서 바로 열려요</em>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section id="install" className="sec sec--install">
          <SecBg kind="grid" />
          <div className="wrap sec__in sec__split">
            <div className="sec__head">
              <h2>설치 순서와 권장 사양</h2>
              <ol className="steps">
                <li>
                  <b>설치 파일 받기</b>
                  관리자 권한 없이 내 계정에만 설치돼요.
                </li>
                <li>
                  <b>“Windows의 PC 보호” 창이 뜨면</b>
                  ‘추가 정보’를 누른 뒤 ‘실행’을 누르면 돼요. 아직 코드 서명을 하지 않아서 뜨는 창이에요.
                </li>
                <li>
                  <b>첫 실행 설정</b>
                  AI 연결과 받아쓰기 방식만 고르면 바로 쓸 수 있어요. 받아쓰기 모델은 그동안 뒤에서 내려받아요.
                </li>
              </ol>
            </div>
            <table className="spec">
              <caption className="sr">권장 사양</caption>
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">최소</th>
                  <th scope="col">권장</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">운영체제</th>
                  <td>Windows 10 64비트</td>
                  <td>Windows 11</td>
                </tr>
                <tr>
                  <th scope="row">메모리</th>
                  <td>8GB</td>
                  <td>16GB</td>
                </tr>
                <tr>
                  <th scope="row">디스크 여유</th>
                  <td>6GB</td>
                  <td>15GB</td>
                </tr>
                <tr>
                  <th scope="row">그래픽카드</th>
                  <td>없어도 됨</td>
                  <td>NVIDIA 4GB 이상</td>
                </tr>
                <tr>
                  <th scope="row">인터넷</th>
                  <td colSpan={2}>모델을 처음 내려받을 때와 AI로 정리할 때 필요</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section id="faq" className="sec sec--faq">
          <SecBg kind="bubbles" />
          <div className="wrap sec__in sec__split">
            <div className="sec__head">
              <h2>자주 묻는 질문</h2>
              <p>
                더 궁금한 점이나 버그는 GitHub 이슈로 남겨 주세요. 앱의 소스 코드도 GitHub에 공개되어 있어요.
              </p>
              <div className="faq__links">
                <a className="link" href={`${site.code}/issues`}>
                  GitHub 이슈 남기기
                </a>
                <a className="link" href={site.code}>
                  소스 코드 보기
                </a>
              </div>
            </div>
            <div className="faq">
              {faq.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="close">
          <SecBg kind="glow" />
          <div className="wrap close__in">
            <p className="close__word" aria-hidden="true">
              {site.wordmark}
            </p>
            <h2>다시노트 Windows 앱</h2>
            <p>무료 · Windows 10·11 64비트 · 새 버전이 나오면 앱이 알아서 업데이트해요</p>
            <div className="close__actions">
              <Download />
              <a className="btn btn--line" href={site.code}>
                <GitHubIcon />
                소스 코드 보기
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot__in">
          <span>
            {site.name} · 경희대학교 컴퓨터공학과 졸업프로젝트 · {site.year} ·{" "}
            <a href={site.code}>GitHub</a> · <a href={`${site.repo}/releases`}>릴리스</a>
          </span>
          <span className="foot__oss">
            사용한 오픈소스: Whisper·faster-whisper (MIT), BGE-M3 (MIT), bge-reranker-v2-m3 (Apache-2.0), freellmapi
            (MIT), Pretendard (OFL) · 3D 얼굴: Microsoft Fluent Emoji (MIT) · AI 로고: LobeHub Icons (MIT), freellmapi (MIT). 각 로고는 해당 회사의 상표예요.
          </span>
        </div>
      </footer>
    </>
  );
}
