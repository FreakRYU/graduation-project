import { useState, type ReactNode } from "react";
import { desktop } from "./bridge";
import { ThemeToggle } from "./theme";

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <button type="button" className="ext" onClick={() => desktop.openUrl(href)}>
      {children}
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 3h7v7M13 3 5.5 10.5M11 9v4H3V5h4" />
      </svg>
    </button>
  );
}

export function Msg({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={`msg ${ok ? "msg--ok" : "msg--bad"}`} role={ok ? "status" : "alert"}>
      <span aria-hidden="true">{ok ? "✓" : "!"}</span>
      {children}
    </p>
  );
}

export function Saved({ last4, onRemove }: { last4: string; onRemove: () => void }) {
  return (
    <span className="saved">
      <span className="saved__dot" aria-hidden="true" />
      저장됨 · ••••{last4}
      <button type="button" onClick={onRemove}>
        지우기
      </button>
    </span>
  );
}

/** 입력 + 확인 버튼. 확인에 성공하면 onOk, 실패하면 이유를 그 자리에서 보여 준다 */
export function SecretField({
  label,
  placeholder,
  verify,
  onOk,
  button = "확인",
}: {
  label: string;
  placeholder?: string;
  verify: (value: string) => Promise<{ ok: boolean; message?: string }>;
  onOk?: () => void;
  button?: string;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function go() {
    if (!value.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    const r = await verify(value).catch(() => ({ ok: false, message: "확인 중에 문제가 생겼어요. 다시 해 주세요." }));
    setBusy(false);
    if (r.ok) {
      setValue("");
      onOk?.();
    } else setMsg({ ok: false, text: r.message || "확인하지 못했어요." });
  }
  return (
    <div className="secret">
      <label className="field">
        <span>{label}</span>
        <span className="secret__row">
          <input
            type="password"
            value={value}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go()}
          />
          <button type="button" className="btn btn--dark" disabled={!value.trim() || busy} onClick={go}>
            {busy ? <span className="spin" aria-label="확인 중" /> : button}
          </button>
        </span>
      </label>
      {msg && <Msg ok={msg.ok}>{msg.text}</Msg>}
    </div>
  );
}

export function Choice({
  on,
  onPick,
  name,
  tag,
  disabled,
  children,
}: {
  on: boolean;
  onPick: () => void;
  name: string;
  tag?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      className={`choice${on ? " is-on" : ""}`}
      onClick={onPick}
    >
      <span className="choice__dot" aria-hidden="true" />
      <span className="choice__name">
        {name}
        {tag && <em>{tag}</em>}
      </span>
      <span className="choice__body">{children}</span>
    </button>
  );
}

/** 창 틀: 위쪽 제목줄(끌어서 창 이동) + 본문 */
export function Shell({ children, bar, one }: { children: ReactNode; bar?: ReactNode; one?: boolean }) {
  return (
    <div className="shell">
      <header className="title">
        <span className="title__word">dasi</span>
        {bar ?? (
          <>
            <span className="title__sub">첫 실행 설정</span>
            <span className="title__gap" />
            <ThemeToggle />
          </>
        )}
      </header>
      <div className={`frame${one ? " frame--one" : ""}`}>{children}</div>
    </div>
  );
}
