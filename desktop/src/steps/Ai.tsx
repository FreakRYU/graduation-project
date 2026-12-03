import { useState } from "react";
import { desktop } from "../bridge";
import type { AiProvider, PaidProvider } from "../setup";
import { Choice, Ext, Msg, Saved, SecretField } from "../ui";
import type { StepProps } from "./Basics";

const free: { id: AiProvider; name: string; ease: string; url: string; hint: string }[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    ease: "Google 계정만 있으면 1분이면 돼요",
    url: "https://aistudio.google.com/apikey",
    hint: "AIza로 시작하는 키",
  },
  {
    id: "groq",
    name: "Groq",
    ease: "가입 후 바로 만들 수 있어요. 외부 받아쓰기에도 써요",
    url: "https://console.groq.com/keys",
    hint: "gsk_로 시작하는 키",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    ease: "무료 모델을 여러 개 묶어 줘요",
    url: "https://openrouter.ai/settings/keys",
    hint: "sk-or-로 시작하는 키",
  },
];

const paid: { id: PaidProvider; name: string }[] = [
  { id: "openai", name: "OpenAI" },
  { id: "anthropic", name: "Anthropic" },
  { id: "gemini", name: "Google Gemini (유료 등급)" },
];

export function Ai({ s, set }: StepProps) {
  const ai = s.ai;
  const [paidPick, setPaidPick] = useState<PaidProvider>(ai.paid?.provider ?? "openai");
  const [url, setUrl] = useState(ai.existing?.base ?? "http://127.0.0.1:3001");
  const [existMsg, setExistMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [notes, setNotes] = useState<Partial<Record<AiProvider, string>>>({});
  const count = Object.values(ai.free).filter(Boolean).length;

  const mode = (m: typeof ai.mode) => set({ ai: { ...ai, mode: m } });

  return (
    <>
      <div className="choices" role="radiogroup" aria-label="AI 연결 방식">
        <Choice name="무료 AI로 시작" tag="추천" on={ai.mode === "free"} onPick={() => mode("free")}>
          앱에 든 freellmapi가 무료 AI 여러 곳을 묶어 써요. 키 없이 바로 시작하고, 키를 더 넣으면 그만큼 덜 막혀요.
        </Choice>
        <Choice name="내 유료 API 키" on={ai.mode === "paid"} onPick={() => mode("paid")}>
          OpenAI, Anthropic 같은 곳에 결제해 둔 키가 있으면 그걸로 정리해요.
        </Choice>
        <Choice name="이미 쓰는 freellmapi" on={ai.mode === "existing"} onPick={() => mode("existing")}>
          앱에 든 것 대신, 다른 PC나 Docker에 직접 띄운 freellmapi 주소로 연결해요.
        </Choice>
      </div>

      {ai.mode === "free" && (
        <div className="panel">
          <div className="panel__head">
            <h2 className="panel__title">
              무료 키 더하기 <em>선택</em>
            </h2>
            <span className={`count${count ? " is-ok" : ""}`}>{count ? `${count}곳 더함` : "키 없이 시작"}</span>
          </div>
          <p className="panel__lede">
            키가 없어도 앱에 든 freellmapi가 키 없이 쓰는 무료 AI로 노트를 만들어요. 다만 그런 곳은 느리거나 자주 막혀요.
            아래 키를 넣으면 freellmapi에 함께 등록돼서 돌려 쓰고, 한 곳이 한도를 다 쓰면 다음 곳으로 넘어가요. 나중에 설정에서 더해도 돼요.
          </p>
          <ul className="providers">
            {free.map((p) => (
              <li key={p.id} className={ai.free[p.id] ? "is-on" : undefined}>
                <div className="providers__head">
                  <b>{p.name}</b>
                  <span>{p.ease}</span>
                  <Ext href={p.url}>키 발급 페이지 열기</Ext>
                </div>
                {ai.free[p.id] ? (
                  <>
                    <Saved
                      last4={ai.free[p.id]!}
                      onRemove={async () => {
                        await desktop.removeSecret(`ai.${p.id}`);
                        set({ ai: { ...ai, free: { ...ai.free, [p.id]: undefined } } });
                      }}
                    />
                    {notes[p.id] && <Msg ok>{notes[p.id]}</Msg>}
                  </>
                ) : (
                  <SecretField
                    label={`${p.name} 키`}
                    placeholder={p.hint}
                    verify={async (v) => {
                      const r = await desktop.verifyAi(p.id, v);
                      if (r.ok) {
                        setNotes((n) => ({ ...n, [p.id]: r.message }));
                        set({ ai: { ...ai, free: { ...ai.free, [p.id]: r.last4 } } });
                      }
                      return r;
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {ai.mode === "paid" && (
        <div className="panel">
          <h2 className="panel__title">유료 키 넣기</h2>
          {ai.paid ? (
            <p className="row">
              <b>{paid.find((p) => p.id === ai.paid!.provider)?.name}</b>
              <Saved
                last4={ai.paid.last4}
                onRemove={async () => {
                  await desktop.removeSecret(`ai.${ai.paid!.provider}`);
                  set({ ai: { ...ai, paid: undefined } });
                }}
              />
            </p>
          ) : (
            <>
              <div className="seg" role="radiogroup" aria-label="공급자">
                {paid.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={paidPick === p.id} className={paidPick === p.id ? "is-on" : undefined} onClick={() => setPaidPick(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <SecretField
                label="API 키"
                verify={async (v) => {
                  const r = await desktop.verifyAi(paidPick, v);
                  if (r.ok) set({ ai: { ...ai, paid: { provider: paidPick, last4: r.last4 } } });
                  return r;
                }}
              />
            </>
          )}
          <p className="panel__fine">쓴 만큼 그 공급자에 요금이 나가요. 앱이 따로 받는 돈은 없어요.</p>
        </div>
      )}

      {ai.mode === "existing" && (
        <div className="panel">
          <h2 className="panel__title">freellmapi 주소</h2>
          {ai.existing ? (
            <p className="row">
              <b>{ai.existing.base}</b>
              <Saved
                last4={ai.existing.last4 || "----"}
                onRemove={async () => {
                  await desktop.removeSecret("ai.freellmapi");
                  set({ ai: { ...ai, existing: undefined } });
                }}
              />
            </p>
          ) : (
            <>
              <label className="field">
                <span>주소</span>
                <input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
              </label>
              <SecretField
                label="통합 키"
                placeholder="freellmapi 대시보드의 Unified API Key"
                button="연결"
                verify={async (v) => {
                  const r = await desktop.verifyFreellm(url, v);
                  setExistMsg(r.ok ? { ok: true, text: r.message } : null);
                  if (r.ok) set({ ai: { ...ai, existing: { base: r.base, last4: r.last4 } } });
                  return r;
                }}
              />
            </>
          )}
          {existMsg && <Msg ok>{existMsg.text}</Msg>}
        </div>
      )}
    </>
  );
}
