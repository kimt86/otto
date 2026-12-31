// 대화 안에서 바로 보고 듣는 파일(O-121). 무엇을 그릴지는 media-model.ts.
//   그림·영상은 높이를 미리 정한 칸에 담는다 — 받은 뒤에도 대화가 움직이지 않는다. 화면 가까이 와야 받기 시작한다.
//   못 받으면 칸 대신 까닭 한 줄과 「다시」. 그 밖의 문서는 이름·크기 한 줄이고 누르면 파일 창(O-90)이다. HTML 은 여기서 실행하지 않는다.
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { sizeText } from "@otto/shared/files";
import { WordLink } from "../design/index.ts";
import { t, useT } from "../i18n.ts";
import { filesHash } from "../nav.ts";
import { openFileWindow, separateWindow } from "./file-window.ts";
import { DownloadWord, Lightbox } from "./files-viewers.tsx";
import { mediaUrl, type MediaItem } from "./media-model.ts";
import { SessionPathContext, type PathCtx } from "./path-links.tsx";
import "./media.css";

/** 이보다 많으면 접는다 */
const SHOWN = 9;

/* ── 받기 전에 한 바이트만 물어본다: 있는지 · 크기 · 레포 기준 경로 ── */
type Fact = { ok: true; size: number; at: string | null } | { ok: false; why: string };

async function ask(url: string): Promise<Fact> {
  try {
    const r = await fetch(url, { headers: { range: "bytes=0-0" }, redirect: "manual" });
    if (r.ok || r.status === 416) {
      const total = Number(/\/(\d+)$/.exec(r.headers.get("content-range") ?? "")?.[1] ?? r.headers.get("content-length") ?? 0);
      const at = r.headers.get("x-otto-path");
      void r.body?.cancel();
      return { ok: true, size: total, at: at ? decodeURIComponent(at) : null };
    }
    const b = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
    if (r.status === 404 && b.error !== "session") return { ok: false, why: t("session.mediaMissing") };
    if (b.error === "offline") return { ok: false, why: t("session.mediaOffline") };
    return { ok: false, why: b.message || t("session.turnImageFailed") };
  } catch {
    return { ok: false, why: t("session.turnImageFailed") };
  }
}

/** 스크롤하는 조상. 여백은 관찰 기준(root)에만 붙어서, 화면을 기준으로 두면 안쪽 스크롤 칸에서는 보여야만 안다 */
function scroller(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement;
  while (p && !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  return p === document.body || p === document.documentElement ? null : p;
}

/** 칸이 화면 가까이 왔나(한 화면쯤 앞에서). 관찰할 수 없는 곳(시험·옛 브라우저)에서는 바로 */
function useNear(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { root: scroller(ref.current), rootMargin: "800px 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref]);
  return near;
}

/** 가까이 온 파일의 사실. again 을 누르면 다시 묻는다 */
function useFact(url: string, near: boolean, turn: number): Fact | null {
  const [got, setGot] = useState<{ k: string; f: Fact } | null>(null);
  const k = `${turn} ${url}`;
  const have = got?.k === k;
  useEffect(() => {
    if (!near || have) return;
    let alive = true;
    void ask(url).then((f) => alive && setGot({ k, f }));
    return () => {
      alive = false;
    };
  }, [k, url, near, have]);
  return have ? got.f : null;
}

/** 파일 창(폰은 파일 탭)으로. 창은 누른 자리에서 먼저 띄우고 레포 기준 경로는 물어서 채운다 */
function openFile(ctx: PathCtx, m: MediaItem, fact: Fact | null): void {
  if (!m.path) return;
  const spot = (path: string) => ({ host: ctx.host, sessionId: ctx.sessionId, path });
  const win = separateWindow() ? openFileWindow(spot(m.path)) : null;
  if (separateWindow() && !win) return;
  const go = (f: Fact) => {
    const path = (f.ok ? f.at : null) ?? m.path!;
    if (win) win.go(spot(path));
    else location.hash = filesHash(ctx.host, ctx.sessionId, path);
  };
  if (fact?.ok || !m.cwd) go(fact ?? { ok: false, why: "" });
  else void ask(mediaUrl(ctx, m)).then(go);
}

/* ── 소리는 한 번에 하나 ── */
let sounding: HTMLMediaElement | null = null;
const onlyThis = (e: SyntheticEvent<HTMLMediaElement>) => {
  if (sounding && sounding !== e.currentTarget) sounding.pause();
  sounding = e.currentTarget;
};

function Trouble({ name, why, onAgain, download }: { name: string; why: string; onAgain?: (() => void) | undefined; download?: string | undefined }) {
  const tr = useT();
  return (
    <p className="ccs-media__trouble t-caption" role="note">
      <span className="ccs-media__file">{name}</span>
      <span>{why}</span>
      {download && <DownloadWord href={download} name={name} />}
      {onAgain && <WordLink label={tr("session.mediaAgain")} onClick={onAgain} />}
    </p>
  );
}

function Foot({ m, fact, onOpen }: { m: MediaItem; fact: Fact | null; onOpen: () => void }) {
  const tr = useT();
  return (
    <figcaption className="ccs-media__foot t-caption">
      <button type="button" className="ccs-media__name" title={m.name} aria-label={tr("session.mediaOpenAria", { name: m.name })} onClick={onOpen}>
        {m.name}
      </button>
      {fact?.ok && <span className="ccs-media__size">{sizeText(fact.size)}</span>}
    </figcaption>
  );
}

function Item({ m, ctx }: { m: MediaItem; ctx: PathCtx }) {
  const tr = useT();
  const box = useRef<HTMLElement>(null);
  const near = useNear(box);
  // 한 번 받은 그림은 지나가도 둔다. 영상은 멀어지면 내려 놓는다(받던 길을 닫는다)
  const came = useRef(false);
  const seen = (came.current ||= near);
  const [turn, setTurn] = useState(0);
  const [bad, setBad] = useState<string | null>(null);
  const [mute, setMute] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [used, setUsed] = useState(false);
  const closeZoom = useCallback(() => setZoom(false), []);
  const base = mediaUrl(ctx, m);
  // 그림은 바로 받는다(못 받으면 그때 까닭을 묻는다). 나머지는 크기를 보여야 해 먼저 묻는다
  const fact = useFact(base, near && m.kind !== "image" && !!m.path, turn);
  const url = turn ? `${base}&n=${turn}` : base;
  const again = () => {
    setBad(null);
    setMute(false);
    setTurn((n) => n + 1);
  };
  const open = () => openFile(ctx, m, fact);
  const failed = () => void ask(base).then((f) => (f.ok ? setMute(true) : setBad(f.why)));

  if (!m.path) return <Trouble name={m.name} why={tr("session.mediaOutside")} />;
  const why = bad ?? (fact && !fact.ok ? fact.why : null);
  let body: ReactNode;
  if (why || mute)
    body = <Trouble name={m.name} why={why ?? tr(m.kind === "image" ? "session.mediaCantDraw" : "session.mediaCantPlay")} onAgain={why ? again : undefined} download={why ? undefined : mediaUrl(ctx, m, true)} />;
  else if (m.kind === "doc")
    body = (
      <button type="button" className="ccs-media__card" onClick={open} aria-label={tr("session.mediaOpenAria", { name: m.name })}>
        <span className="ccs-media__file">{m.name}</span>
        <span className="ccs-media__size t-caption">{fact?.ok ? sizeText(fact.size) : ""}</span>
      </button>
    );
  else {
    const media = { controls: true, preload: "metadata" as const, onPlay: (e: SyntheticEvent<HTMLMediaElement>) => (setUsed(true), onlyThis(e)), onError: failed };
    // 한 번이라도 튼 것은 멀어져도 그대로 둔다(자리와 소리가 끊기지 않게)
    const on = fact?.ok && (near || used);
    body = (
      <>
        {m.kind === "image" ? (
          <button type="button" className="ccs-media__slot" onClick={() => setZoom(true)} aria-label={tr("session.filesViewersZoomAria", { name: m.name })}>
            {seen && <img src={url} alt={m.name} decoding="async" onError={failed} />}
          </button>
        ) : m.kind === "video" ? (
          <div className="ccs-media__slot">
            {/* iPhone 은 자리를 하나 찍어 줘야 첫 장면을 보인다. 소리만 풀리고 화면이 없으면(HEVC) 못 튼 것이다 */}
            {on && <video {...media} src={`${url}#t=0.001`} playsInline aria-label={m.name} onLoadedMetadata={(e) => e.currentTarget.videoWidth === 0 && setMute(true)} />}
          </div>
        ) : (
          <div className="ccs-media__sound">{on && <audio {...media} src={url} aria-label={m.name} />}</div>
        )}
        <Foot m={m} fact={fact} onOpen={open} />
        {zoom && createPortal(<Lightbox src={url} alt={m.name} download={mediaUrl(ctx, m, true)} onClose={closeZoom} />, document.body)}
      </>
    );
  }
  return (
    <figure ref={box} className="ccs-media__item" data-kind={m.kind} data-bad={why || mute ? "" : undefined}>
      {body}
    </figure>
  );
}

/** 파일 묶음 하나: 그림·영상은 격자, 소리와 문서는 한 줄씩 */
export function MediaGroup({ items, caption = "" }: { items: MediaItem[]; caption?: string }) {
  const tr = useT();
  const ctx = useContext(SessionPathContext);
  const [all, setAll] = useState(false);
  if (!ctx || !items.length) return null;
  const shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN);
  const seen = shown.filter((m) => m.kind === "image" || m.kind === "video");
  return (
    <div className="ccs-media">
      {seen.length > 0 && (
        <div className="ccs-media__grid" data-one={seen.length === 1 ? "" : undefined}>
          {seen.map((m) => (
            <Item key={m.key} m={m} ctx={ctx} />
          ))}
        </div>
      )}
      {shown
        .filter((m) => m.kind === "audio" || m.kind === "doc")
        .map((m) => (
          <Item key={m.key} m={m} ctx={ctx} />
        ))}
      {shown.length < items.length && <WordLink label={tr("session.mediaMore", { count: items.length - shown.length })} onClick={() => setAll(true)} />}
      {caption && <p className="ccs-media__caption t-caption">{caption}</p>}
    </div>
  );
}

/** 마크다운 속 묶음(remarkMedia 가 넣은 것) */
export function MediaTag(p: { "data-items"?: string }) {
  return p["data-items"] ? <MediaGroup items={JSON.parse(p["data-items"]) as MediaItem[]} /> : null;
}
