// 대화 속 코드 블록(```)마다 머리줄에 복사 버튼 — 폰에서 긴 지시문을 길게 눌러 고르기 어려워서(2026-10-20 사용자).
// 버튼은 복사 아이콘(두 겹 사각형)만. 누르면 그 블록 글만 클립보드로, 아이콘이 체크로 2초 바뀌고 화면 읽기 프로그램에도 알린다.
import { isValidElement, useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { t, useT } from "./i18n.ts";
import "./chat-parts.css";

/** 블록 글: 마크다운이 붙이는 마지막 줄바꿈 하나는 뺀다 */
export const blockText = (raw: string) => raw.replace(/\n$/, "");

/** 클립보드에 쓰기. 안 되면(오래된 브라우저·권한) 숨긴 글칸을 골라 복사 명령으로 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    Object.assign(ta.style, { position: "fixed", top: "0", left: "0", opacity: "0" });
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

type CopyState = "idle" | "copied" | "failed";

/** 버튼 이름(aria-label·title) — 아이콘만 있어 글로 된 이름이 따로 필요하다 */
export const copyLabel = (state: CopyState) => (state === "copied" ? t("session.codeBlockCopied") : state === "failed" ? t("session.codeBlockCopyFailed") : t("session.codeBlockCopyCode"));

const COPY_ICON = (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CHECK_ICON = (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <path d="m4.5 10.5 3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

type PreProps = ComponentPropsWithoutRef<"pre"> & { node?: unknown; copyAs?: "icon" | "word" };

/** 낱말 복사 단추의 글: 평소 「복사」, 복사 뒤 「복사됨」 — 문서 지면은 아이콘 대신 낱말(design.md §2.6 한 벌 밖이라) */
export const copyWord = (state: CopyState) => (state === "copied" ? t("session.codeBlockCopied") : state === "failed" ? t("session.codeBlockCopyFailed") : t("session.codeBlockCopy"));

/** react-markdown 의 pre 자리. copyAs="word" 면 복사를 낱말로, 긴 줄이 오른쪽으로 넘치면 오른 끝에 페이드(cb--more) */
export function CodeBlock({ node: _node, children, copyAs = "icon", ...rest }: PreProps) {
  useT();
  const ref = useRef<HTMLPreElement>(null);
  const [state, setState] = useState<CopyState>("idle");
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  // 가로로 더 밀 수 있으면 표시 — 끝까지 밀면 걷는다
  const measure = () => {
    const el = ref.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  useEffect(() => {
    if (copyAs !== "word") return;
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [copyAs, children]);
  const word = copyAs === "word";
  // 언어 이름(```ts → language-ts) — 머리줄 왼쪽에 작게
  const first = Array.isArray(children) ? children[0] : children;
  const cls = isValidElement<{ className?: string }>(first) ? (first.props.className ?? "") : "";
  const lang = /language-([\w+-]+)/.exec(cls)?.[1];
  const copy = async () => setState((await copyText(blockText(ref.current?.textContent ?? ""))) ? "copied" : "failed");
  return (
    <div className={`cb${word ? " cb--word" : ""}${more ? " cb--more" : ""}`}>
      <div className="cb__bar">
        <span className="cb__lang">{lang ?? ""}</span>
        {word ? (
          <button type="button" className="d-word cb__word" onClick={() => void copy()} aria-label={copyLabel(state)}>
            <span className="d-word__text">{copyWord(state)}</span>
          </button>
        ) : (
          <button
            type="button"
            className={`cb__copy${state === "copied" ? " cb__copy--done" : state === "failed" ? " cb__copy--failed" : ""}`}
            onClick={() => void copy()}
            aria-label={copyLabel(state)}
            title={copyLabel(state)}
          >
            {state === "copied" ? CHECK_ICON : COPY_ICON}
          </button>
        )}
      </div>
      <pre ref={ref} className="cb__pre" onScroll={word ? measure : undefined} {...rest}>
        {children}
      </pre>
      <span className="visually-hidden" role="status" aria-live="polite">
        {state === "copied" ? t("session.codeBlockCopiedLive") : state === "failed" ? t("session.codeBlockCopyFailedLive") : ""}
      </span>
    </div>
  );
}
