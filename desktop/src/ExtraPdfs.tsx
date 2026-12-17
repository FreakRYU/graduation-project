import { useEffect, useRef, useState, type DragEvent } from "react";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { desktop, type NoteMedia } from "./bridge";
import { Icon } from "./Home";
import { newCid } from "./noteParts";

GlobalWorkerOptions.workerSrc = workerUrl;

const PAGE_W = 1400; // 쪽 그림 폭 (노트에 넣을 때 이 크기 그대로 들어간다)

type Page = { file: string; page: number; url: string };

/** PDF 를 쪽마다 JPEG 그림으로 (화면 보안 규칙 때문에 data: 주소) */
async function renderPdf(bytes: Uint8Array, onPage: (page: number, url: string, total: number) => void, alive: () => boolean) {
  const doc = await getDocument({ data: bytes }).promise;
  try {
    for (let n = 1; n <= doc.numPages && alive(); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: PAGE_W / base.width });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: g, viewport: vp }).promise;
      onPage(n, c.toDataURL("image/jpeg", 0.85), doc.numPages);
      page.cleanup();
    }
  } finally {
    void doc.destroy();
  }
}

/**
 * 고치기 화면 오른쪽: 강의자료·필기 PDF 를 더 올려 쪽마다 펼쳐 보이고, 쪽 그림을 끌어 왼쪽 노트 글 사이에 넣는다.
 * 올린 PDF 는 강의 폴더에 남아 다음에 고칠 때도 다시 보인다.
 */
export function ExtraPdfs({ lectureId, onDrag }: { lectureId: string; onDrag: (m: NoteMedia | null) => void }) {
  const [files, setFiles] = useState<string[]>([]);
  const [pages, setPages] = useState<Record<string, Page[]>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const started = useRef(new Set<string>());

  useEffect(() => {
    alive.current = true;
    void desktop.extraList?.(lectureId).then((r) => Array.isArray(r) && setFiles(r));
    return () => {
      alive.current = false;
    };
  }, [lectureId]);

  // 아직 그리지 않은 파일을 차례로 그린다
  useEffect(() => {
    const next = files.find((f) => !started.current.has(f));
    if (!next) return;
    started.current.add(next);
    void (async () => {
      setBusy((b) => ({ ...b, [next]: "여는 중…" }));
      const bytes = await desktop.extraRead(lectureId, next);
      if (!(bytes instanceof Uint8Array)) {
        setBusy((b) => ({ ...b, [next]: "" }));
        setErr(`${next}: ${(bytes as { error: string }).error}`);
        return;
      }
      try {
        await renderPdf(
          bytes,
          (n, url, total) => {
            setPages((p) => ({ ...p, [next]: [...(p[next] ?? []), { file: next, page: n, url }] }));
            setBusy((b) => ({ ...b, [next]: n < total ? `${n} / ${total}쪽 그리는 중…` : "" }));
          },
          () => alive.current && started.current.has(next),
        );
      } catch (e) {
        setErr(`${next}: 열 수 없는 PDF예요. (${(e as Error).message})`);
      }
      setBusy((b) => ({ ...b, [next]: "" }));
    })();
  }, [files, lectureId]);

  const add = async (list: File[]) => {
    setErr("");
    for (const f of list) {
      if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
        setErr(`${f.name}: PDF만 올릴 수 있어요.`);
        continue;
      }
      const r = await desktop.extraAdd(lectureId, f.name, await f.arrayBuffer());
      if (r.name) setFiles((x) => [...x, r.name!]);
      else setErr(r.error ?? "올리지 못했어요.");
    }
  };
  const remove = async (name: string) => {
    if (!confirm(`${name.replace(/\.pdf$/i, "")} 을(를) 오른쪽 목록에서 뺄까요? 노트에 이미 넣은 쪽은 그대로 남아요.`)) return;
    await desktop.extraRemove(lectureId, name);
    started.current.delete(name);
    setFiles((x) => x.filter((n) => n !== name));
    setPages((p) => {
      const { [name]: _, ...rest } = p;
      return rest;
    });
  };

  const pdfFiles = (e: DragEvent) => [...e.dataTransfer.files].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");

  return (
    <aside
      className={`nextra${over ? " is-over" : ""}`}
      aria-label="더 올린 강의자료·필기"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        const list = pdfFiles(e);
        setOver(false);
        if (!list.length) return;
        e.preventDefault();
        void add(list);
      }}
    >
      <header className="nextra__head">
        <h2>자료 더 넣기</h2>
        <button type="button" className="btn btn--line" onClick={() => pick.current?.click()}>
          <Icon name="plus" /> PDF 올리기
        </button>
      </header>
      <p className="nextra__hint">강의자료나 필기한 PDF를 올리면 쪽마다 아래에 펼쳐져요. 쪽을 끌어 왼쪽 노트의 글 줄 사이에 놓으세요. 슬라이드 위에 놓으면 함께 넘겨 보는 묶음이 돼요.</p>
      {err && (
        <p className="nview__err" role="alert">
          {err}
        </p>
      )}
      {!files.length ? (
        <button type="button" className="nextra__empty" onClick={() => pick.current?.click()}>
          <Icon name="plus" />
          PDF를 여기에 끌어다 놓거나 눌러서 올리기
        </button>
      ) : (
        <div className="nextra__list">
          {files.map((f) => (
            <section key={f} className="nextra__file">
              <header>
                <b title={f}>{f.replace(/\.pdf$/i, "")}</b>
                <button type="button" className="icon-btn" aria-label={`${f} 빼기`} title="목록에서 빼기" onClick={() => void remove(f)}>
                  <Icon name="close" />
                </button>
              </header>
              {busy[f] && <p className="nextra__busy">{busy[f]}</p>}
              {(pages[f] ?? []).map((p) => (
                <div
                  key={p.page}
                  className="nextra__page"
                  draggable
                  title="끌어서 왼쪽 노트에 넣기"
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("text/plain", `${f} ${p.page}쪽`);
                    onDrag({ kind: "photo", url: p.url, name: `${f.replace(/\.pdf$/i, "")} ${p.page}쪽`, cid: newCid() });
                  }}
                  onDragEnd={() => onDrag(null)}
                >
                  <img src={p.url} alt={`${f} ${p.page}쪽`} draggable={false} loading="lazy" />
                  <span className="nslide__tag">{p.page}쪽</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <input
        ref={pick}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = "";
          if (list.length) void add(list);
        }}
      />
    </aside>
  );
}
