import { useState } from "react";
import { desktop } from "../bridge";
import { Ext, Msg, Saved, SecretField } from "../ui";
import type { Setup } from "../setup";
import type { StepProps } from "./Basics";

// 경희대는 화면 주소(e-campus)와 Canvas 주소가 달라서 Canvas 쪽(khcanvas)을 쓴다
const schools = [{ name: "경희대학교 e-campus", host: "khcanvas.khu.ac.kr" }];

export function Lms({ s, set }: StepProps) {
  const [school, setSchool] = useState(s.lms?.base.replace(/^https?:\/\//, "").replace(/^e-campus\.khu\.ac\.kr$/, schools[0].host) ?? schools[0].host);
  const [custom, setCustom] = useState(!schools.some((x) => x.host === school));
  const lms = s.lms;

  if (lms)
    return (
      <div className="panel">
        <div className="panel__head">
          <h2 className="panel__title">{lms.user ? `${lms.user} 님, 수강 과목 ${lms.courses.length}개를 찾았어요` : `수강 과목 ${lms.courses.length}개를 찾았어요`}</h2>
          <Saved
            last4={lms.last4}
            onRemove={async () => {
              await desktop.removeSecret("lms.canvas");
              set({ lms: undefined });
            }}
          />
        </div>
        <p className="panel__lede">체크한 과목을 앱의 과목으로 바로 만들어요. 이름은 나중에 바꿀 수 있어요.</p>
        {lms.courses.length ? (
          <ul className="checks">
            {lms.courses.map((c) => {
              const on = lms.picked.includes(c.id);
              return (
                <li key={c.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set({ lms: { ...lms, picked: on ? lms.picked.filter((x) => x !== c.id) : [...lms.picked, c.id] } })
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="panel__fine">이번 학기 수강 과목이 비어 있어요. 과목은 나중에 직접 만들어도 돼요.</p>
        )}
      </div>
    );

  const base = `https://${school.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}`;
  return (
    <div className="panel">
      <h2 className="panel__title">학교 고르기</h2>
      <div className="seg" role="radiogroup" aria-label="학교">
        {schools.map((x) => (
          <button
            key={x.host}
            type="button"
            role="radio"
            aria-checked={!custom && school === x.host}
            className={!custom && school === x.host ? "is-on" : undefined}
            onClick={() => {
              setCustom(false);
              setSchool(x.host);
            }}
          >
            {x.name}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={custom} className={custom ? "is-on" : undefined} onClick={() => setCustom(true)}>
          다른 학교 (직접 입력)
        </button>
      </div>
      {custom && (
        <label className="field">
          <span>학교 Canvas 주소</span>
          <input value={school} placeholder="canvas.example.ac.kr" onChange={(e) => setSchool(e.target.value)} spellCheck={false} />
        </label>
      )}
      <ol className="guide">
        <li>
          학교 LMS에 로그인한 뒤 <Ext href={`${base}/profile/settings`}>LMS 설정 열기</Ext>
        </li>
        <li>‘승인된 통합’에서 <b>새 액세스 토큰</b>을 눌러요. 용도는 아무렇게나 적어도 돼요.</li>
        <li>만들어진 토큰을 복사해서 아래에 붙여 넣어요. 토큰은 이때 한 번만 보여요.</li>
      </ol>
      <SecretField
        label="Canvas 액세스 토큰"
        button="연결"
        verify={async (v) => {
          const r = await desktop.verifyCanvas(school, v);
          if (r.ok) set({ lms: { base: r.base, user: r.user, last4: r.last4, courses: r.courses, picked: r.courses.map((c) => c.id) } });
          return r;
        }}
      />
      <p className="panel__fine">학교에서 학생 토큰을 막아 두었다면 강의자료 PDF를 직접 올려도 돼요.</p>
    </div>
  );
}

/** 노션 연결 양식. 설정 화면과 노트의 '노션으로 보내기' 창이 함께 쓴다 */
export function NotionConnect({ button = "연결", onDone }: { button?: string; onDone: (n: NonNullable<Setup["notion"]>) => void }) {
  const [link, setLink] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function go() {
    setBusy(true);
    setMsg("");
    const r = await desktop.verifyNotion(token, link);
    setBusy(false);
    if (r.ok) {
      setToken("");
      onDone({ title: r.title, last4: r.last4, pageId: r.pageId });
    } else setMsg(r.message);
  }

  return (
    <>
      <ol className="guide">
        <li>
          <Ext href="https://www.notion.so/profile/integrations">노션 통합 만들기</Ext>에서 새 통합을 만들고 토큰을 복사해요.
        </li>
        <li>노트를 넣을 노션 페이지를 열고, 오른쪽 위 <b>…</b> → <b>연결</b>에서 방금 만든 통합을 추가해요.</li>
        <li>그 페이지의 링크를 복사해서 아래에 붙여 넣어요.</li>
      </ol>
      <label className="field">
        <span>통합 토큰</span>
        <input type="password" value={token} placeholder="ntn_ 또는 secret_로 시작" autoComplete="off" onChange={(e) => setToken(e.target.value)} />
      </label>
      <label className="field">
        <span>노트를 넣을 페이지 링크</span>
        <input value={link} placeholder="https://www.notion.so/…" spellCheck={false} onChange={(e) => setLink(e.target.value)} />
      </label>
      <div className="actions-row">
        <button type="button" className="btn btn--dark" disabled={!token.trim() || !link.trim() || busy} onClick={go}>
          {busy ? <span className="spin" aria-label="확인 중" /> : button}
        </button>
      </div>
      {msg && <Msg ok={false}>{msg}</Msg>}
    </>
  );
}

export function Notion({ s, set }: StepProps) {
  const n = s.notion;
  return (
    <>
      <div className="panel">
        <h2 className="panel__title">노션</h2>
        {n ? (
          <p className="row">
            <span>
              노트를 넣을 페이지: <b>{n.title}</b>
            </span>
            <Saved
              last4={n.last4}
              onRemove={async () => {
                await desktop.removeSecret("export.notion");
                set({ notion: undefined });
              }}
            />
          </p>
        ) : (
          <NotionConnect onDone={(notion) => set({ notion })} />
        )}
      </div>
      <div className="panel panel--slim">
        <b>velog</b>
        <p className="panel__fine">
          따로 설정할 게 없어요. 노트 화면에서 <b>마크다운으로 저장</b>한 글을 velog에 붙여 넣으면 돼요. 그림은 들어가지 않아요.
        </p>
      </div>
    </>
  );
}
