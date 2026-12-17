"use client";

// 스크롤에 맞춘 등장 효과.
// - 섹션 제목·글은 아래에서 흐릿하게 떠오르고, 화면(그림)은 살짝 커지며 올라온다.
// - 목록(질문, 표 줄, 파일, 단계)은 하나씩 차례로 나온다.
// - 첫 화면의 앱 화면은 스크롤하면 기울어진 상태에서 똑바로 펴진다.
// - 맨 위에 읽은 만큼 차오르는 보라색 막대.
// 스크립트가 켜진 뒤에만 숨기므로(html.fx-on) 스크립트가 없으면 그냥 다 보인다.
import { useEffect } from "react";

type Mark = [selector: string, kind: string, stagger?: boolean];

const marks: Mark[] = [
  [".hero__text > *, .hero__side > *", "up", true],
  [".turn__piles li", "up", true],
  [".turn__line", "up"],
  [".turn__answer > *", "up", true],
  [".sec__head > *", "up", true],
  [".feat__tabs", "up"],
  [".feat__panel:not([hidden])", "zoom"],
  [".flow__frame, .sec--flow .sec__in > :not(.sec__head), .pipe, .aiway > .gate", "zoom"],
  [".aiway__box", "up", true],
  [".aichips li", "up", true],
  [".sec__split > :not(.sec__head)", "side"],
  [".pair > *", "up", true],
  [".files li, .targets li", "up", true],
  [".steps > li, .steps > *", "up", true],
  [".spec tr, table tr", "up", true],
  [".faq > details", "up", true],
  [".close__word", "word"],
  [".close__in > :not(.close__word)", "up", true],
];

export default function ScrollFx() {
  useEffect(() => {
    const root = document.documentElement;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const seen = new Set<Element>();
    const items: HTMLElement[] = [];
    for (const [sel, kind, stagger] of marks) {
      const groups = new Map<Element | null, HTMLElement[]>();
      document.querySelectorAll<HTMLElement>(`main ${sel}`).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const list = groups.get(el.parentElement) ?? [];
        list.push(el);
        groups.set(el.parentElement, list);
      });
      groups.forEach((list) =>
        list.forEach((el, i) => {
          el.dataset.fx = kind;
          if (stagger) el.style.setProperty("--fx-d", `${Math.min(i, 8) * 70}ms`);
          items.push(el);
        }),
      );
    }
    // 둘로 나뉜 섹션은 그림이 놓인 쪽에서 들어오게
    document.querySelectorAll<HTMLElement>(".sec__split--flip > :not(.sec__head)").forEach((el) => (el.dataset.side = "l"));

    root.classList.add("fx-on");

    // 완전히 잘라 둔(clip-path) 요소는 보이는 넓이가 0 이라 감지되지 않으니 부모 상자를 대신 지켜본다
    const watch = new Map<Element, HTMLElement[]>();
    for (const el of items) {
      const t = el.dataset.fx === "word" && el.parentElement ? el.parentElement : el;
      watch.set(t, [...(watch.get(t) ?? []), el]);
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            watch.get(e.target)?.forEach((el) => el.classList.add("is-in"));
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
    );
    watch.forEach((_, t) => io.observe(t));

    // 첫 화면 앱 화면이 펴지는 정도, 위쪽 진행 막대
    const shot = document.querySelector<HTMLElement>(".hero .shot");
    const bar = document.querySelector<HTMLElement>(".fx-progress");
    let raf = 0;
    const tick = () => {
      raf = 0;
      const y = scrollY;
      if (shot) {
        const r = shot.getBoundingClientRect();
        const t = Math.min(1, Math.max(0, 1 - (r.top - innerHeight * 0.15) / (innerHeight * 0.6)));
        shot.style.setProperty("--fx-t", t.toFixed(3));
      }
      if (bar) {
        const max = root.scrollHeight - innerHeight;
        bar.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);

    // 탭을 바꾸면 새 패널도 등장하게
    const tabs = document.querySelector(".feat__tabs");
    const onTab = () =>
      requestAnimationFrame(() => {
        document.querySelectorAll<HTMLElement>(".feat__panel:not([hidden])").forEach((p) => {
          p.dataset.fx = "zoom";
          p.classList.remove("is-in");
          void p.offsetWidth;
          p.classList.add("is-in");
        });
      });
    tabs?.addEventListener("click", onTab);
    tabs?.addEventListener("keydown", onTab);

    return () => {
      io.disconnect();
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
      tabs?.removeEventListener("click", onTab);
      tabs?.removeEventListener("keydown", onTab);
      if (raf) cancelAnimationFrame(raf);
      root.classList.remove("fx-on");
    };
  }, []);

  return <div className="fx-progress" aria-hidden="true" />;
}
