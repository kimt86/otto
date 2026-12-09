// 터미널 창. 화면 위에 떠서 세션·대화를 보면서 같이 쓴다.
// 내려 두면 오른쪽 가장자리에 "터미널" 손잡이만 남고(셸 연결은 유지), 누르면 다시 올라온다. 닫으면 창만 닫히고 셸은 맥에 남는다.
// PC: 오른쪽 아래 창(크게 누르면 본문 전체). 폰: 화면 전체.
import { lazy, Suspense, useState } from "react";
import { TERM_ICON } from "./sessions.tsx";
import "./shell-view.css";

// 터미널(xterm)은 무거워서 열 때만 내려받는다
const ShellView = lazy(() => import("./shell-view.tsx").then((m) => ({ default: m.ShellView })));

export interface Dock {
  host: string;
  /** "new" 이면 새 셸(진짜 ID 를 받으면 바뀐다) */
  shellId: string;
  fromSession: string | null;
  /** 창을 새로 띄울 때마다 바뀐다(같은 창 안에서 ID 가 바뀌어도 다시 그리지 않게) */
  seq: number;
}

export function ShellDock({
  dock,
  minimized,
  onMinimize,
  onRestore,
  onClose,
  onShellId,
  onError,
}: {
  dock: Dock;
  minimized: boolean;
  onMinimize: () => void;
  onRestore: () => void;
  onClose: () => void;
  onShellId: (id: string) => void;
  onError: (e: unknown) => void;
}) {
  const [large, setLarge] = useState(false);
  const controls = (
    <>
      <button className="btn btn--quiet dock__large" onClick={() => setLarge(!large)} aria-label={large ? "창 작게" : "창 크게"} title={large ? "작게" : "크게"}>
        {large ? (
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M8 3v5H3M12 17v-5h5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 8V3h5M17 12v5h-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <button className="btn btn--quiet" onClick={onClose} aria-label="터미널 창 닫기(셸은 맥에 남음)" title="창 닫기(셸은 맥에 남음)">
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <path d="m5 5 10 10M15 5 5 15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </>
  );
  return (
    <>
      <div className={`dock ${large ? "dock--large" : ""} ${minimized ? "dock--min" : ""}`} role="dialog" aria-label="터미널" aria-hidden={minimized}>
        <Suspense fallback={<div className="conversation term" />}>
          <ShellView
            key={dock.seq}
            host={dock.host}
            shellId={dock.shellId}
            fromSession={dock.fromSession}
            hidden={minimized}
            onShellId={onShellId}
            onMinimize={onMinimize}
            controls={controls}
            onError={onError}
          />
        </Suspense>
      </div>
      {minimized && (
        <button className="dock-tab" onClick={onRestore} aria-label="터미널 다시 열기">
          {TERM_ICON}
          <span>터미널</span>
        </button>
      )}
    </>
  );
}
