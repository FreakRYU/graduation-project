// 실제 앱 화면(캡처나 녹화)을 창 틀에 담아 보여 준다. 영상은 소리 없이 반복 재생한다.
import type { CSSProperties } from "react";

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const media = (name: string) => `${base}/media/${name}`;

export type ShotMedia =
  | { kind: "video"; src: string; poster: string; w: number; h: number }
  | { kind: "image"; src: string; w: number; h: number };

export default function Shot({
  title,
  m,
  color = "var(--violet)",
  eager = false,
  className = "",
  videoRef,
  autoPlay = true,
}: {
  title: string;
  m: ShotMedia;
  color?: string;
  eager?: boolean;
  className?: string;
  videoRef?: (v: HTMLVideoElement | null) => void;
  autoPlay?: boolean;
}) {
  return (
    <figure className={`shot ${className}`} style={{ "--c": color } as CSSProperties}>
      <div className="shot__bar" aria-hidden="true">
        <span className="shot__dots">
          <i />
          <i />
          <i />
        </span>
        <span className="shot__title">{title}</span>
      </div>
      {m.kind === "video" ? (
        <video
          ref={videoRef}
          className="shot__media"
          src={media(m.src)}
          poster={media(m.poster)}
          width={m.w}
          height={m.h}
          muted
          loop
          playsInline
          autoPlay={autoPlay}
          preload={eager ? "auto" : "metadata"}
          aria-label={title}
        />
      ) : (
        <img
          className="shot__media"
          src={media(m.src)}
          width={m.w}
          height={m.h}
          alt={title}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
        />
      )}
    </figure>
  );
}
