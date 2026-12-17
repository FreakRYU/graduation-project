"use client";

// 첫 화면: 앱을 보여 주기 전에 대학 수업에서 겪는 불편을 먼저 묻는다.
// 섹션이 화면에 붙어 있는(sticky) 동안 스크롤하면 질문이 하나씩 바뀌고,
// 다 보고 나면 다음 섹션(#start)이 위로 올라와 이 화면을 덮는다.
// 3D 얼굴: Microsoft Fluent Emoji 3D (MIT)
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { media } from "./Shot";

const asks = [
  { face: "dizzy", text: "설명을 따라가다 한 번 놓치고, 그 뒤로 흐름을 다시 잡지 못했던 적" },
  { face: "sweat", text: "끝까지 들었는데도 이해가 안 돼서 혼자 낙담했던 적" },
  { face: "think", text: "복습하려는데 교수님이 어디를 강조하셨는지 떠오르지 않았던 적" },
  { face: "boom", text: "필기와 슬라이드, 내용 정리를 한 화면에서 같이 보고 싶었던 적" },
  { face: "yawn", text: "녹음본을 처음부터 다시 돌려 들으며 겨우겨우 공부했던 적" },
  { face: "grimace", text: "정리나 받아쓰기 서비스를 찾았지만 대부분 유료라 망설였던 적" },
];

const piles = ["쏟아지는 개념", "쉴 새 없는 필기", "수십 장의 슬라이드", "처음부터 다시 듣는 녹음", "흩어진 자료와 공지", "다가오는 시험"];

// 0: 들어가는 말, 1~6: 질문, 7: 쌓이는 것들, 8: 다시노트
const STEPS = asks.length + 3;
const STEP_VH = 70;

const v = (o: Record<string, string | number>) => o as CSSProperties;

export default function Hook() {
  const box = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      const vh = innerHeight;
      const top = -el.getBoundingClientRect().top;
      const run = el.offsetHeight - 2 * vh; // 마지막 한 화면은 다음 섹션이 덮는 구간
      const p = Math.min(1, Math.max(0, top / run));
      setStep(Math.min(STEPS - 1, Math.floor(p * STEPS)));
      el.style.setProperty("--p", p.toFixed(3));
      el.style.setProperty("--cover", Math.min(1, Math.max(0, (top - run) / vh)).toFixed(3));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    // 마우스 위치에 따라 얼굴이 살짝 돌아본다
    const look = (e: PointerEvent) => {
      el.style.setProperty("--mx", ((e.clientX / innerWidth) * 2 - 1).toFixed(3));
      el.style.setProperty("--my", ((e.clientY / innerHeight) * 2 - 1).toFixed(3));
    };
    // dasinote 화면과 다음 섹션 사이는 이어 스크롤하지 않고 한 번에 넘긴다
    let anim = 0;
    let quietUntil = 0;
    const marks = () => {
      const top = el.getBoundingClientRect().top + scrollY;
      const run = el.offsetHeight - 2 * innerHeight;
      return { from: top + (run * (STEPS - 1)) / STEPS, up: top + run, down: top + run + innerHeight };
    };
    const glide = (to: number, dur = 850) => {
      const y0 = scrollY;
      const t0 = performance.now();
      cancelAnimationFrame(anim);
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / dur);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        scrollTo({ top: y0 + (to - y0) * e, behavior: "instant" });
        if (k < 1) anim = requestAnimationFrame(step);
        else {
          anim = 0;
          quietUntil = performance.now() + 450; // 트랙패드 관성 스크롤이 다시 밀지 않게
        }
      };
      anim = requestAnimationFrame(step);
    };
    // dir: 1 아래, -1 위. 넘겼으면 true
    const snap = (dir: number) => {
      if (anim || performance.now() < quietUntil) {
        const m = marks();
        return scrollY > m.from - 2 && scrollY < m.down + 2;
      }
      const m = marks();
      const y = scrollY;
      if (dir > 0 && y >= m.from - 2 && y < m.down - 2) {
        glide(m.down);
        return true;
      }
      if (dir < 0 && y > m.up + 2 && y <= m.down + 2) {
        glide(m.up);
        return true;
      }
      return false;
    };
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 1 || e.ctrlKey) return;
      if (snap(Math.sign(e.deltaY))) e.preventDefault();
    };
    // 휴대폰: 이야기 구간 안에서는 한 번 밀 때 한 장면씩만 넘긴다 (손가락 튕김으로 여러 장면이 지나가지 않게)
    const stops = () => {
      const top = el.getBoundingClientRect().top + scrollY;
      const run = el.offsetHeight - 2 * innerHeight;
      const s: number[] = [];
      for (let i = 0; i < STEPS - 1; i++) s.push(top + (run * (i + 0.5)) / STEPS);
      s.push(top + run, top + run + innerHeight);
      return s;
    };
    const inStory = (dy: number) => {
      const s = stops();
      const y = scrollY;
      return y < s[s.length - 1] - 2 || (dy < 0 && y <= s[s.length - 1] + 2);
    };
    let touchY = 0;
    let held = false;
    const touchStart = (e: TouchEvent) => {
      touchY = e.touches[0].clientY;
      held = false;
    };
    const touchMove = (e: TouchEvent) => {
      const dy = touchY - e.touches[0].clientY;
      if (!held && Math.abs(dy) < 6) return;
      if (held || anim || inStory(dy)) {
        held = true;
        if (e.cancelable) e.preventDefault();
      }
    };
    const touchEnd = (e: TouchEvent) => {
      if (!held) return;
      held = false;
      const dy = touchY - e.changedTouches[0].clientY;
      if (Math.abs(dy) < 30 || anim) return;
      const s = stops();
      const y = scrollY;
      let i = 0;
      for (let k = 1; k < s.length; k++) if (Math.abs(s[k] - y) < Math.abs(s[i] - y)) i = k;
      const n = Math.max(0, Math.min(s.length - 1, i + (dy > 0 ? 1 : -1)));
      if (n === 0 && dy < 0 && y > s[0] + 2) return glide(el.getBoundingClientRect().top + scrollY, 550); // 맨 처음 화면으로
      if (n !== i || Math.abs(s[n] - y) > 2) glide(s[n], n >= s.length - 2 ? 800 : 550);
    };
    const keys = (e: KeyboardEvent) => {
      const d = ["ArrowDown", "PageDown", " "].includes(e.key) ? 1 : ["ArrowUp", "PageUp"].includes(e.key) ? -1 : 0;
      if (!d || (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable]")) return;
      if (snap(d)) e.preventDefault();
    };

    tick();
    addEventListener("wheel", wheel, { passive: false });
    addEventListener("touchstart", touchStart, { passive: true });
    addEventListener("touchmove", touchMove, { passive: false });
    addEventListener("touchend", touchEnd, { passive: true });
    addEventListener("keydown", keys);
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    addEventListener("pointermove", look, { passive: true });
    return () => {
      removeEventListener("scroll", on);
      removeEventListener("resize", on);
      removeEventListener("pointermove", look);
      removeEventListener("wheel", wheel);
      removeEventListener("touchstart", touchStart);
      removeEventListener("touchmove", touchMove);
      removeEventListener("touchend", touchEnd);
      removeEventListener("keydown", keys);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(anim);
    };
  }, []);

  const phase = step === 0 ? "intro" : step <= asks.length ? "asks" : step === asks.length + 1 ? "pile" : "answer";

  return (
    <section
      ref={box}
      className={`hook is-${phase}`}
      style={{ height: `calc(${STEPS * STEP_VH}svh + 200svh)` }}
      aria-labelledby="hook-title"
    >
      <div className="hook__stage">
        <div className="hook__bg" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>

        <div className="hook__head">
          <p className="hook__kicker">너무 어려운 대학 수업</p>
          <h2 id="hook-title" className="hook__title">
            이런 적, 한 번쯤 있지 않으셨나요?
          </h2>
        </div>

        <ol className="hook__asks">
          {asks.map((a, i) => {
            const n = i + 1;
            const st = phase === "pile" || phase === "answer" ? "is-gone" : n === step ? "is-now" : n < step ? "is-past" : "";
            return (
              <li key={a.face} className={`hook__ask ${st}`} style={v({ "--i": i })}>
                <span className="hook__face" aria-hidden="true">
                  <img src={media(`emoji/${a.face}.webp`)} alt="" width="256" height="256" />
                  <i />
                </span>
                <p>
                  {a.text.split(" ").map((w, k) => (
                    <span key={k} style={v({ "--w": k })}>
                      {w}{" "}
                    </span>
                  ))}
                </p>
              </li>
            );
          })}
        </ol>

        <div className="hook__pile">
          <ul aria-label="수업마다 쌓이는 것들">
            {piles.map((p, i) => (
              <li key={p} style={v({ "--i": i })}>
                {p}
              </li>
            ))}
          </ul>
          <p className="hook__line">
            여기저기 흩어진 수업 지식을 하나씩 맞춰 보는 일,
            <br />
            <strong>시간이 너무 많이 들지 않던가요?</strong>
          </p>
        </div>

        <div className="hook__answer">
          <span className="hook__face hook__face--cool" aria-hidden="true">
            <img src={media("emoji/cool.webp")} alt="" width="256" height="256" />
            <i />
          </span>
          <p className="hook__then">그래서 만들었어요</p>
          <p className="hook__name" aria-label="dasi">
            {"dasi".split("").map((c, i) => (
              <span key={c} style={v({ "--w": i })} aria-hidden="true">
                {c}
              </span>
            ))}
          </p>
          <p className="hook__what">
            수업 시간이 다시 생생하게 떠오르는 <b>시간대별 강의 노트</b>를, 내 PC에서 무료로 만들어요.
          </p>
        </div>

        <div className="hook__dots" aria-hidden="true">
          {asks.map((a, i) => (
            <i key={a.face} className={i + 1 <= step ? "on" : ""} />
          ))}
        </div>

        <p className="hook__hint" aria-hidden="true">
          <span className="hook__mouse" />
          스크롤해 보세요
        </p>
        <a className="hook__skip" href="#start">
          건너뛰기 ↓
        </a>
      </div>
    </section>
  );
}
