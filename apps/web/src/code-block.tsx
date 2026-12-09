// 대화 속 코드 블록(```)마다 머리줄에 복사 버튼 — 폰에서 긴 지시문을 길게 눌러 고르기 어려워서(2026-10-20 사용자).
// 버튼은 복사 아이콘(두 겹 사각형)만. 누르면 그 블록 글만 클립보드로, 아이콘이 체크로 2초 바뀌고 화면 읽기 프로그램에도 알린다.
import { isValidElement, useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import "./chat-parts.css";

/** 블록 글: 마크다운이 붙이는 마지막 줄바꿈 하나는 뺀다 */
export const blockText = (raw: string) => raw.replace(/\n$/, "");

/** 클립보드에 쓰기. 안 되면(오래된 브라우저·권한) 숨긴 글칸을 골라 복사 명령으로 */
export async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = t;
    ta.setAttribute("readonly", "");
    Object.assign(ta.style, { position: "fixed", top: "0", left: "0", opacity: "0" });
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, t.length);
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
export const copyLabel = (state: CopyState) => (state === "copied" ? "복사됨" : state === "failed" ? "복사 못 함" : "코드 복사");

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

type PreProps = ComponentPropsWithoutRef<"pre"> & { node?: unknown };

/** react-markdown 의 pre 자리 */
export function CodeBlock({ node: _node, children, ...rest }: PreProps) {
  const ref = useRef<HTMLPreElement>(null);
  const [state, setState] = useState<CopyState>("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  // 언어 이름(```ts → language-ts) — 머리줄 왼쪽에 작게
  const first = Array.isArray(children) ? children[0] : children;
  const cls = isValidElement<{ className?: string }>(first) ? (first.props.className ?? "") : "";
  const lang = /language-([\w+-]+)/.exec(cls)?.[1];
  const copy = async () => setState((await copyText(blockText(ref.current?.textContent ?? ""))) ? "copied" : "failed");
  return (
    <div className="cb">
      <div className="cb__bar">
        <span className="cb__lang">{lang ?? ""}</span>
        <button
          type="button"
          className={`cb__copy${state === "copied" ? " cb__copy--done" : state === "failed" ? " cb__copy--failed" : ""}`}
          onClick={() => void copy()}
          aria-label={copyLabel(state)}
          title={copyLabel(state)}
        >
          {state === "copied" ? CHECK_ICON : COPY_ICON}
        </button>
      </div>
      <pre ref={ref} className="cb__pre" {...rest}>
        {children}
      </pre>
      <span className="visually-hidden" role="status" aria-live="polite">
        {state === "copied" ? "복사했습니다" : state === "failed" ? "복사하지 못했습니다" : ""}
      </span>
    </div>
  );
}
