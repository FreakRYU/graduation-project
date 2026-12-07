import Flow from "@/components/Flow";
import Gateway from "@/components/Gateway";
import HeroWave from "@/components/HeroWave";
import NoteDemo from "@/components/NoteDemo";
import SetupDemo from "@/components/SetupDemo";
import Transcribe from "@/components/Transcribe";
import { site } from "@/lib/site";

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
    a: "CPU로도 받아쓸 수 있고, 외부 받아쓰기(Groq)를 고를 수도 있어요. 처음 실행할 때 짧은 샘플로 시간을 재 보고 어느 쪽이 나은지 알려 줘요.",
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
      <header className="top">
        <div className="wrap top__in">
          <a className="mark" href="#main" aria-label={`${site.name} 처음으로`}>
            <span className="mark__word">{site.wordmark}</span>
            <span className="mark__ko">{site.name}</span>
          </a>
          <nav className="top__nav" aria-label="페이지 안내">
            <a href="#flow">흐름</a>
            <a href="#note">노트</a>
            <a href="#ask">질문</a>
            <a href="#stt">받아쓰기</a>
            <a href="#pc">PC 사양</a>
            <a href="#install">설치</a>
          </nav>
          <Download className="btn--small" />
        </div>
      </header>

      <main id="main">
        <section className="hero" data-enter>
          <div className="wrap hero__in">
            <div className="hero__text">
              <p className="hero__series">
                강의 노트 데스크톱 앱 <span>Windows · v{site.version}</span>
              </p>
              <h1>강의 녹음을 시간대별 노트로 만드는 Windows 앱</h1>
              <p className="hero__lede">
                녹음 파일과 강의 PDF를 넣으면 수업 주제가 바뀌는 지점마다 나눠서 정리해 줘요. 나눈 부분마다 몇 분에 나온
                얘기인지, 그때 어떤 슬라이드를 보고 있었는지가 함께 붙어요.
              </p>
              <div className="hero__actions">
                <Download />
                <a className="btn btn--line" href="#note">
                  예시 노트 보기
                </a>
              </div>
            </div>
            <HeroWave />
          </div>
        </section>

        <section id="flow" className="sec sec--flow">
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

        <section id="note" className="sec sec--note">
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>시간대별 노트와 그 시간의 슬라이드</h2>
              <p>
                목차에서 시각을 누르면 그 부분 정리로 바로 넘어가요. 강의 중에 띄웠던 슬라이드는 그 부분 정리 위에
                붙어 있어요.
              </p>
            </div>
            <NoteDemo />
          </div>
        </section>

        <section id="ask" className="sec sec--ask">
          <div className="wrap sec__in sec__split">
            <div className="sec__head">
              <h2>과목 전체에 묻는 질문과 출처가 붙은 답</h2>
              <p>
                지금까지 만든 노트와 강의자료에서 답을 찾아요. 답 아래에 몇 회차 몇 분, 몇 쪽 내용인지 붙어 있어서
                바로 확인할 수 있어요. 수업에서 다루지 않은 질문이면 모른다고 답해요.
              </p>
            </div>
            <div className="chat" aria-label="질문과 답 예시">
              <p className="chat__q">DMA 전송이 끝나면 CPU는 그걸 어떻게 알아?</p>
              <div className="chat__a">
                <p>
                  DMA 컨트롤러가 데이터를 다 옮기면 인터럽트로 CPU에 알려요. CPU는 처음에 시작 주소와 크기만 정해
                  두고, 옮기는 동안에는 다른 일을 해요.
                </p>
                <ul className="chat__cite">
                  <li style={{ "--c": "#8cc63f" } as React.CSSProperties}>7회차 40:48~45:14 · 23쪽</li>
                  <li style={{ "--c": "#1f5bd8" } as React.CSSProperties}>7회차 29:16~40:48 · 17쪽</li>
                </ul>
              </div>
              <p className="chat__q">이번 기말고사 범위가 어디까지야?</p>
              <div className="chat__a chat__a--held">
                <p>수업 노트와 강의자료에서 시험 범위 얘기를 찾지 못했어요. 공지를 확인해 주세요.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="stt" className="sec sec--stt">
          <div className="wrap sec__in sec__split sec__split--flip">
            <div className="sec__head">
              <h2>무료로 하는 녹음 받아쓰기</h2>
              <p>
                받아쓰기는 공개된 음성 인식 모델인 Whisper로 해요. 모델을 내 PC에 받아 두고 돌리니까 요금이 나가지
                않고, 하루에 쓸 수 있는 양도 정해져 있지 않아요. 녹음 파일도 PC 밖으로 나가지 않아요.
              </p>
              <p>
                받아쓴 글에는 말한 시각이 줄마다 붙어서, 노트의 시간대 정리도 여기서 나와요. PC로 돌리기 버거우면
                Groq의 무료 사용량으로 받아쓸 수도 있어요.
              </p>
            </div>
            <Transcribe />
          </div>
        </section>

        <section id="pc" className="sec sec--pc">
          <div className="wrap sec__in sec__split">
            <div className="sec__head">
              <h2>내 PC에 맞는 받아쓰기 방식</h2>
              <p>
                처음 실행할 때 컴퓨터 사양을 확인하고 짧은 샘플을 받아써 봐요. 걸리는 시간을 보고 이 PC에서 할지,
                외부 서비스에 맡길지 고르면 돼요. 나중에 회차마다 바꿀 수도 있어요.
              </p>
            </div>
            <SetupDemo />
          </div>
        </section>

        <section id="free" className="sec sec--free">
          <div className="wrap sec__in sec__split sec__split--flip">
            <div className="sec__head">
              <h2>무료 AI로 하는 정리</h2>
              <p>
                정리는 Gemini, Groq, OpenRouter 같은 곳의 무료 사용량으로 해요. 앱에 들어 있는 freellmapi가 이들을
                하나로 묶어서, 한 곳이 하루 사용량을 다 쓰면 다음 곳으로 넘겨요. 키는 처음 설정할 때 한 번만 넣으면
                돼요.
              </p>
            </div>
            <Gateway />
          </div>
        </section>

        <section id="connect" className="sec sec--connect">
          <div className="wrap sec__in sec__in--stack">
            <div className="sec__head">
              <h2>LMS에서 강의자료 가져오기, 노션과 velog로 내보내기</h2>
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
          <div className="wrap sec__in sec__split">
            <div className="sec__head">
              <h2>자주 묻는 질문</h2>
              <p>
                더 궁금한 점이나 버그는 GitHub 저장소 이슈로 남겨 주세요.
              </p>
              <a className="link" href={`${site.repo}/issues`}>
                GitHub 이슈 남기기
              </a>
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
          <div className="wrap close__in">
            <p className="close__word" aria-hidden="true">
              {site.wordmark}
            </p>
            <h2>다시노트 Windows 앱</h2>
            <p>무료 · Windows 10·11 64비트</p>
            <Download />
          </div>
        </section>
      </main>

      <footer className="foot">
        <div className="wrap foot__in">
          <span>
            {site.name} · 경희대학교 컴퓨터공학과 졸업프로젝트 · {site.year}
          </span>
          <span className="foot__oss">
            사용한 오픈소스: Whisper·faster-whisper (MIT), BGE-M3 (MIT), bge-reranker-v2-m3 (Apache-2.0), freellmapi
            (MIT), Pretendard (OFL)
          </span>
        </div>
      </footer>
    </>
  );
}
