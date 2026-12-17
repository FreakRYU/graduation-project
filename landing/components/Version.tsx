"use client";

import { useEffect, useState } from "react";
import { site } from "@/lib/site";

// 앱 버전: 빌드 때 값으로 먼저 보여 주고, GitHub 최신 릴리스를 읽어 오면 그 버전으로 바꾼다
const KEY = "dasi.latest";

export default function Version({ suffix = " 베타" }: { suffix?: string }) {
  const [v, setV] = useState(site.version);
  useEffect(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return setV(saved);
    const ctl = new AbortController();
    fetch(site.latestApi, { signal: ctl.signal, headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { tag_name?: string } | null) => {
        const tag = j?.tag_name?.replace(/^v/, "");
        if (!tag || !/^\d+\.\d+\.\d+/.test(tag)) return;
        sessionStorage.setItem(KEY, tag);
        setV(tag);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, []);
  if (!v) return null;
  return (
    <>
      v{v}
      {suffix}
    </>
  );
}
