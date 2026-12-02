import { desktop } from "../bridge";
import { recommendStt, type SttMode } from "../setup";
import { Choice, Ext, Saved, SecretField } from "../ui";
import type { StepProps } from "./Basics";

export function Stt({ s, set }: StepProps) {
  const rec = recommendStt(s.hw);
  const g = s.hw?.gpu;
  const gpuUsable = !!(g?.nvidia && g.driverOk);
  const mode = s.stt.mode ?? rec;
  const pick = (m: SttMode) => set({ stt: { ...s.stt, mode: m } });
  const groq = s.ai.free.groq;

  return (
    <>
      <div className="choices" role="radiogroup" aria-label="받아쓰기 방식">
        <Choice
          name="이 PC의 그래픽카드"
          tag={rec === "gpu" ? "추천" : undefined}
          on={mode === "gpu"}
          disabled={!gpuUsable}
          onPick={() => pick("gpu")}
        >
          {gpuUsable ? (
            <>
              <span>가장 빨라요. 녹음 파일이 PC 밖으로 나가지 않아요.</span>
              <small>처음 한 번 받아쓰기 모델(1.6GB)과 그래픽카드용 실행 파일(약 1.8GB)을 내려받아요.</small>
            </>
          ) : (
            <span>쓸 수 있는 NVIDIA 그래픽카드가 없어서 고를 수 없어요.</span>
          )}
        </Choice>
        <Choice name="이 PC의 CPU" tag={rec === "cpu" ? "추천" : undefined} on={mode === "cpu"} onPick={() => pick("cpu")}>
          <span>그래픽카드가 없어도 돼요. 대신 시간이 더 걸려요. 녹음 파일은 PC 밖으로 나가지 않아요.</span>
          <small>긴 강의는 자기 전에 걸어 두면 편해요. 받아쓰기 모델(1.6GB)을 내려받아요.</small>
        </Choice>
        <Choice name="외부 받아쓰기 (Groq)" tag={rec === "api" ? "추천" : undefined} on={mode === "api"} onPick={() => pick("api")}>
          <span>PC 사양과 상관없이 빨라요. 무료 사용량이 정해져 있어요.</span>
          <small>녹음 파일이 Groq로 보내져요.</small>
        </Choice>
      </div>

      {mode === "api" && (
        <div className="panel">
          <h2 className="panel__title">Groq 키</h2>
          {groq ? (
            <p className="row">
              AI 연결에서 넣은 키를 같이 써요.
              <Saved
                last4={groq}
                onRemove={async () => {
                  await desktop.removeSecret("ai.groq");
                  set({ ai: { ...s.ai, free: { ...s.ai.free, groq: undefined } } });
                }}
              />
            </p>
          ) : (
            <>
              <p className="panel__lede">
                <Ext href="https://console.groq.com/keys">키 발급 페이지 열기</Ext>
              </p>
              <SecretField
                label="Groq 키"
                placeholder="gsk_로 시작하는 키"
                verify={async (v) => {
                  const r = await desktop.verifyAi("groq", v);
                  if (r.ok) set({ ai: { ...s.ai, free: { ...s.ai.free, groq: r.last4 } } });
                  return r;
                }}
              />
            </>
          )}
        </div>
      )}

      <div className="panel panel--slim">
        <div className="inline">
          <b>질문 답변용 검색</b>
          <div className="seg" role="radiogroup" aria-label="검색 방식">
            <button type="button" role="radio" aria-checked={s.stt.search === "local"} className={s.stt.search === "local" ? "is-on" : undefined} onClick={() => set({ stt: { ...s.stt, search: "local" } })}>
              이 PC에서 (약 1.2GB)
            </button>
            <button type="button" role="radio" aria-checked={s.stt.search === "api"} className={s.stt.search === "api" ? "is-on" : undefined} onClick={() => set({ stt: { ...s.stt, search: "api" } })}>
              외부 서비스로
            </button>
          </div>
        </div>
        <p className="panel__fine">노트에서 질문의 답을 찾을 때 쓰는 모델이에요. 이 PC에서 돌리면 노트 글이 밖으로 나가지 않아요.</p>
      </div>

      <details className="more">
        <summary>자세히</summary>
        <dl>
          <dt>받아쓰기 모델</dt>
          <dd>Whisper large-v3-turbo (faster-whisper, 그래픽카드는 int8_float16)</dd>
          <dt>한 번에 처리하는 양</dt>
          <dd>그래픽카드 메모리에 맞춰 자동으로 정해요</dd>
          <dt>예상 시간</dt>
          <dd>모델을 받은 뒤 짧은 샘플을 받아써 보고 채워요. 측정 전에도 고를 수 있어요.</dd>
          <dt>검색 모델</dt>
          <dd>BGE-M3 + bge-reranker-v2-m3</dd>
        </dl>
      </details>
      <p className="aside">강의마다 올릴 때 받아쓰기 방식을 다시 바꿀 수 있어요.</p>
    </>
  );
}
