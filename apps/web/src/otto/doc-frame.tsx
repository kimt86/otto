// 대화 안 문서 띄우기(O-76) — docs/design.md §5.6 「대화 안 문서」. 답 바로 아래(DocCard)와 크게 보기(DocScreen).
//   iframe sandbox 는 allow-scripts 하나. 응답도 같은 sandbox 와 네트워크를 전부 막는 CSP 를 단다(core screen/doc-frame.ts).
//   화면 가까이 왔을 때만 띄운다(긴 대화에 문서가 많아도 가볍게). 상태는 조금 모아 저장한다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { WordLinks } from "../design/words.tsx";
import { useT } from "../i18n.ts";
import { docHash } from "../nav.ts";
import { addToLine } from "../shell/line-events.ts";
import { addTab, useTabs } from "../shell/tabs.ts";
import { rememberName } from "../shell/view-target.ts";
import { toast } from "../ui/toast.tsx";
import { HEIGHT_TIMES, readDocMessage } from "./doc-bridge.ts";
import { docsApi, docViewUrl, onDoc, type DocMeta, type TurnDoc } from "./docs-api.ts";
import "./docs.css";

type Side = "day" | "night";
/** 지금 화면이 밝은가 어두운가 — 테마가 무엇이든 뿌리의 color-scheme 하나로 안다 */
const sideNow = (): Side => (typeof document !== "undefined" && typeof getComputedStyle === "function" && getComputedStyle(document.documentElement).colorScheme.includes("dark") ? "night" : "day");
function useSide(): Side {
  const [side, setSide] = useState<Side>(sideNow);
  useEffect(() => {
    const on = () => setSide(sideNow());
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-daylight"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", on);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", on);
    };
  }, []);
  return side;
}

const SAVE_WAIT = 500;

/** 대화가 구르는 칸(여백 단·시트). 문서 화면에서는 없다 */
const scrollerOf = (el: HTMLElement | null): HTMLElement | null => el?.closest<HTMLElement>(".otto-margin__body, .d-sheet__body") ?? null;

export function DocFrame({ id, v, title }: { id: string; v: number; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [height, setHeight] = useState(240);
  const side = useSide();
  const first = useRef(side);
  const times = useRef(0);
  const stick = useRef<HTMLElement | null>(null);
  const pending = useRef<Record<string, unknown> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    const s = pending.current;
    pending.current = null;
    if (s) docsApi.saveState(id, s).catch(() => {});
  }, [id]);
  useEffect(() => save, [save]);

  useEffect(() => {
    times.current = 0;
    const on = (e: MessageEvent) => {
      const m = readDocMessage(e, ref.current?.contentWindow);
      if (!m) return;
      if (m.kind === "height") {
        if (times.current++ >= HEIGHT_TIMES) return;
        // 맨 아래(최신 말)를 보던 중이고 문서 뒤에 다른 말이 있으면, 문서가 자란 만큼 따라 내린다
        const s = scrollerOf(box.current);
        stick.current = !!s && !!box.current && s.scrollHeight - s.scrollTop - s.clientHeight < 80 && s.getBoundingClientRect().top + s.clientTop + s.scrollHeight - s.scrollTop - box.current.getBoundingClientRect().bottom > 120 ? s : null;
        setHeight(m.height);
      } else if (m.kind === "state") {
        pending.current = m.state;
        clearTimeout(timer.current);
        timer.current = setTimeout(save, SAVE_WAIT);
      } else if (navigator.userActivation?.isActive !== false) addToLine(m.text);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [id, v, save]);

  useLayoutEffect(() => {
    if (stick.current) stick.current.scrollTop = stick.current.scrollHeight;
    stick.current = null;
  }, [height]);

  // 테마가 바뀌면 다시 띄우지 않고 말로 알린다(문서 안에서 하던 것이 남게)
  useEffect(() => {
    ref.current?.contentWindow?.postMessage({ otto: "daylight", value: side }, "*");
  }, [side]);

  return (
    <div className="doc-frame" ref={box} style={{ height }}>
      {near && <iframe ref={ref} key={`${id}/${v}`} className="doc-frame__in" src={docViewUrl(id, v, first.current)} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" onLoad={() => ref.current?.contentWindow?.postMessage({ otto: "daylight", value: side }, "*")} />}
    </div>
  );
}

/** 「탭에 두기」 낱말(이미 있으면 「탭에 있음」) */
export function useTabWord(kind: "doc" | "page", ref: string): { label: string; onClick?: () => void; disabled?: boolean } {
  const t = useT();
  const on = useTabs().some((x) => x.key === `${kind}:${ref}` && x.by === "me");
  return on
    ? { label: t("otto.inTabs"), disabled: true, onClick: () => {} }
    : { label: t("otto.keepTab"), onClick: () => void addTab(kind, ref).catch(() => toast(t("shell.tabFailed"), { tone: "error", key: "tab-add" })) };
}

const useHash = (): string =>
  useSyncExternalStore(
    (f) => {
      window.addEventListener("hashchange", f);
      return () => window.removeEventListener("hashchange", f);
    },
    () => location.hash,
    () => "",
  );

/** 답 아래 문서. live 가 아니면(뒤에 새 판이 있거나 좁은 자리) 한 줄 */
export function DocCard({ d, live, brief = false }: { d: TurnDoc; live: boolean; brief?: boolean }) {
  const t = useT();
  const word = useTabWord("doc", d.id);
  useEffect(() => rememberName("doc", d.id, d.title), [d.id, d.title]);
  // 크게 보는 중이면 여기서는 한 줄(같은 문서 둘이 저마다 상태를 저장하지 않게)
  const large = useHash() === docHash(d.id);
  if (!live || large)
    return (
      <p className="doc-line t-caption">
        <a className="doc-line__link" href={docHash(d.id)}>
          {d.title}
        </a>
        <span> · {large ? t("otto.docLargeNow") : brief ? t("otto.docVersion", { n: d.v }) : t("otto.docOlder", { n: d.v })}</span>
      </p>
    );
  return (
    <figure className="doc-card">
      <figcaption className="doc-card__head">
        <span className="t-label doc-card__title">{d.title}</span>
        <WordLinks className="doc-card__acts" items={[{ label: t("otto.docLarge"), href: docHash(d.id) }, word]} />
      </figcaption>
      <DocFrame id={d.id} v={d.v} title={d.title} />
    </figure>
  );
}

/** 문서 하나를 크게(#/doc/<id>): 판 고르기 · 되돌리기 · 탭에 두기 */
export function DocScreen({ id, onError }: { id: string; onError: (e: unknown) => void }) {
  const t = useT();
  const [doc, setDoc] = useState<DocMeta | null>(null);
  const [gone, setGone] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const word = useTabWord("doc", id);
  const put = useCallback((d: DocMeta) => {
    rememberName("doc", d.id, d.title);
    setDoc(d);
    setPick(null);
  }, []);
  useEffect(() => {
    let live = true;
    setDoc(null);
    setGone(false);
    const load = () => docsApi.get(id).then((r) => live && put(r.doc), () => live && setGone(true));
    void load();
    const off = onDoc((x) => x === id && void load());
    return () => {
      live = false;
      off();
    };
  }, [id, put]);
  if (gone) return <p className="doc-screen doc-screen__gone t-lead">{t("otto.docGone")}</p>;
  if (!doc) return <div className="doc-screen" aria-busy="true" />;
  const last = doc.versions[0]!.n;
  const v = pick ?? last;
  return (
    <article className="doc-screen" aria-label={doc.title}>
      <header className="doc-screen__head">
        <h1 className="doc-screen__title">{doc.title}</h1>
        <div className="doc-screen__bar">
          {doc.versions.length > 1 && (
            <select className="doc-screen__pick" value={v} aria-label={t("otto.docPick")} onChange={(e) => setPick(Number(e.target.value))}>
              {doc.versions.map((x) => (
                <option key={x.n} value={x.n}>
                  {x.n === last ? t("otto.docNow", { n: x.n }) : t("otto.docVersion", { n: x.n })}
                  {x.note ? ` — ${x.note}` : ""}
                </option>
              ))}
            </select>
          )}
          <WordLinks
            items={[
              ...(v !== last ? [{ label: t("otto.docRestore"), seal: true, onClick: () => void docsApi.restore(id, v, t("otto.docRestoredNote", { n: v })).then((r) => put(r.doc), onError) }] : []),
              word,
            ]}
          />
        </div>
      </header>
      <DocFrame id={id} v={v} title={doc.title} />
    </article>
  );
}
