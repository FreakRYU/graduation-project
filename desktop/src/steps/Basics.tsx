import { useEffect, useState } from "react";
import { desktop, type Hardware } from "../bridge";
import { recommendStt, type Setup } from "../setup";

export type StepProps = { s: Setup; set: (patch: Partial<Setup>) => void };

export function Welcome() {
  return (
    <>
      <div className="panel">
        <h2 className="panel__title">하나씩 정해요</h2>
        <ol className="plan">
          <li>
            <b>PC 확인</b>
            <span>그래픽카드, 메모리, 남은 저장 공간을 알아서 봐요.</span>
          </li>
          <li>
            <b>AI 연결</b> <em>필수</em>
            <span>노트를 정리할 AI를 골라요. 무료 키만으로도 쓸 수 있어요.</span>
          </li>
          <li>
            <b>받아쓰기 방식</b> <em>필수</em>
            <span>녹음을 이 PC에서 받아쓸지, 외부 서비스에 맡길지 골라요.</span>
          </li>
          <li>
            <b>학교 LMS · 노션</b> <em className="soft">선택</em>
            <span>강의자료를 가져오고 노트를 내보낼 곳이에요. 나중에 해도 돼요.</span>
          </li>
        </ol>
      </div>
      <div className="note">
        <b>내 파일이 어디로 가는지</b>
        <p>
          녹음 파일은 받아쓰기를 외부 서비스로 고를 때만 PC 밖으로 나가요. 노트를 정리할 때는 받아쓴 글과 강의자료 글이
          고른 AI 공급자로 가요. 키와 토큰은 이 PC의 Windows 계정으로 암호화해서 저장해요.
        </p>
      </div>
    </>
  );
}

function gpuLine(hw: Hardware) {
  const g = hw.gpu;
  if (!g) return { ok: false, title: "NVIDIA 그래픽카드를 찾지 못했어요", text: hw.others[0] ? `${hw.others[0]} · 받아쓰기는 CPU나 외부 서비스로 할 수 있어요.` : "받아쓰기는 CPU나 외부 서비스로 할 수 있어요." };
  if (!g.driverOk)
    return {
      ok: false,
      title: g.name,
      text: g.driver ? `드라이버(${g.driver})가 오래돼서 받아쓰기에 쓸 수 없어요. 드라이버를 업데이트하면 쓸 수 있어요.` : "드라이버 정보를 읽지 못했어요. 드라이버를 업데이트하면 쓸 수 있을 수 있어요.",
      driver: true,
    };
  const gb = Math.round(g.vramMB / 1024);
  return {
    ok: g.vramMB >= 4000,
    title: `${g.name} · ${gb}GB`,
    text: g.vramMB >= 4000 ? "이 그래픽카드로 받아쓸 수 있어요." : "그래픽카드 메모리가 4GB보다 적어서 받아쓰기가 느리거나 안 될 수 있어요.",
  };
}

export function PcCheck({ s, set }: StepProps) {
  const [busy, setBusy] = useState(!s.hw);
  async function check() {
    setBusy(true);
    const hw = await desktop.detectHardware();
    set({ hw, stt: { ...s.stt, mode: s.stt.mode ?? recommendStt(hw) } });
    setBusy(false);
  }
  useEffect(() => {
    if (!s.hw) check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (busy || !s.hw)
    return (
      <div className="panel panel--busy">
        <span className="spin spin--big" aria-hidden="true" />
        <p>사양을 확인하는 중이에요…</p>
      </div>
    );
  const hw = s.hw;
  const g = gpuLine(hw);
  const need = 5;
  const rows = [
    { ok: g.ok, label: "그래픽카드", title: g.title, text: g.text, driver: "driver" in g },
    {
      ok: true,
      label: "CPU",
      title: hw.cpu.model,
      text: `${hw.cpu.cores}스레드 · 그래픽카드 없이 받아쓸 때 써요.`,
    },
    {
      ok: hw.ramGB >= 8,
      label: "메모리",
      title: `${hw.ramGB}GB`,
      text: hw.ramGB >= 8 ? "넉넉해요." : "8GB보다 적어서 모델을 하나씩만 올려요. 조금 느려져요.",
    },
    {
      ok: hw.disk.freeGB >= need,
      label: "저장 공간",
      title: `${hw.disk.freeGB}GB 남음`,
      text: hw.disk.freeGB >= need ? `받아쓰기·검색 모델에 약 ${need}GB가 필요해요.` : `모델에 약 ${need}GB가 필요한데 공간이 모자라요.`,
    },
  ];
  return (
    <div className="panel">
      <ul className="hw">
        {rows.map((r) => (
          <li key={r.label} className={r.ok ? "is-ok" : "is-warn"}>
            <span className="hw__mark" aria-hidden="true">
              {r.ok ? "✓" : "!"}
            </span>
            <span className="hw__label">{r.label}</span>
            <b>{r.title}</b>
            <span className="hw__text">
              {r.text}
              {r.driver && (
                <button type="button" className="ext ext--inline" onClick={() => desktop.openUrl("https://www.nvidia.com/ko-kr/drivers/")}>
                  드라이버 받기
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn--ghost" onClick={check}>
        다시 확인
      </button>
    </div>
  );
}
