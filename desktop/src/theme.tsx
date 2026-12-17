// 화면 밝기: 어둡게(기본) / 밝게. html 의 data-theme 으로 styles.css 의 밝은 화면 규칙을 켠다.
import { useState } from "react";

export type Theme = "dark" | "light";
const KEY = "dasi.theme";

export function savedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  // 창 단추 칸 색도 맞춘다 (브라우저 미리보기에는 없다)
  (window as unknown as { desktop?: { setTheme?: (t: Theme) => Promise<void> } }).desktop?.setTheme?.(t)?.catch?.(() => {});
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* 저장이 안 돼도 이번 실행에는 바뀐다 */
  }
}

/** 위 막대의 해·달 단추. 누르면 어둡게 ↔ 밝게 */
export function ThemeToggle() {
  const [t, setT] = useState<Theme>(savedTheme);
  const next: Theme = t === "dark" ? "light" : "dark";
  const label = next === "light" ? "밝은 화면으로" : "어두운 화면으로";
  return (
    <button
      type="button"
      className="title__btn theme-toggle"
      title={label}
      aria-label={label}
      onClick={() => {
        applyTheme(next);
        setT(next);
      }}
    >
      {t === "dark" ? (
        // 지금 어두움 → 해를 보여 준다
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
        </svg>
      )}
    </button>
  );
}
