// 위 막대의 업데이트 알림: 지금 버전, 새 버전을 받는 중이면 진행률, 다 받았으면 "다시 시작해서 업데이트" 단추,
// 업데이트하고 처음 켰으면 잠깐 "업데이트됐어요"
import { useEffect, useState } from "react";
import { desktop, type Update } from "./bridge";

export function UpdatePill() {
  const [u, setU] = useState<Update | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setFresh(false), 20_000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    let alive = true;
    void desktop.getUpdate().then((v) => alive && setU(v));
    const off = desktop.onUpdate(setU);
    return () => {
      alive = false;
      off();
    };
  }, []);
  if (!u) return null;
  const ver = u.current ? (
    u.updatedFrom && fresh ? (
      <span className="title__ver is-new" title={`${u.updatedFrom}에서 ${u.current}로 업데이트됐어요`}>
        v{u.current}로 업데이트됐어요
      </span>
    ) : (
      <span className="title__ver" title={u.state === "latest" ? "최신 버전이에요" : "지금 버전"}>
        v{u.current}
      </span>
    )
  ) : null;
  return (
    <>
      {ver}
      <Pill u={u} busy={busy} setBusy={setBusy} />
    </>
  );
}

function Pill({ u, busy, setBusy }: { u: Update; busy: boolean; setBusy: (v: boolean) => void }) {
  if (u.state === "downloading")
    return (
      <span className="title__btn upd-pill is-run" title={`새 버전 ${u.version ?? ""}을 받는 중이에요. 다 받으면 알려 드릴게요.`}>
        <span className="dl-pill__ring" style={{ "--p": u.percent ?? 0 } as React.CSSProperties} aria-hidden="true" />
        새 버전 받는 중 {u.percent ?? 0}%
      </span>
    );
  if (u.state !== "ready") return null;
  return (
    <button
      type="button"
      className="title__btn upd-pill is-ready"
      disabled={busy}
      title={`지금 ${u.current} → 새 버전 ${u.version}. 누르면 앱을 잠깐 닫고 업데이트한 뒤 다시 켜요. 그냥 두면 다음에 앱을 끌 때 업데이트돼요.`}
      onClick={() => {
        setBusy(true);
        void desktop.installUpdate().then((r) => r?.error && setBusy(false));
      }}
    >
      <span className="upd-pill__dot" aria-hidden="true" />
      {busy ? "업데이트하는 중…" : `새 버전 ${u.version} · 다시 시작해서 업데이트`}
    </button>
  );
}
