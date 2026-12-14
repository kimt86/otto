// 떠 있는 터미널 창 — 화면 위에 떠서 세션·대화를 보면서 같이 쓴다. 창 안은 shell-view.tsx 의 어두운 판 그대로.
// 폰: 화면 전체. 넓은 화면: 오른쪽 아래 창(「크게」면 본문 단 전체).
// 내려 두면 오른쪽 가장자리에 낱말 「터미널」 손잡이만 남고(셸 연결은 유지), 누르면 다시 올라온다. 닫으면 창만 닫히고 셸은 맥에 남는다.
// 손잡이 점은 셸 상태를 따른다: 이어짐이면 숨 쉬는 인주 점, 끊김이면 빈 인주 고리(머리 줄 상태 낱말과 같은 꼴), 끝남이면 ink-3 점.
import { lazy, Suspense, useState } from "react";
import { WordLink } from "./design/index.ts";
import "./shell-view.css";
import type { ShellStatus } from "./shell-view.tsx";
import { t, useT } from "./i18n.ts";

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

/** 창 낱말: 「크게 / 작게 · 닫기」(넓은 화면만 「크게」) */
export function DockControls({ large, onLarge, onClose }: { large: boolean; onLarge: (v: boolean) => void; onClose: () => void }) {
  const t = useT();
  return (
    <>
      <span className="shdock__size">
        <WordLink label={large ? t("session.shellDockSmaller") : t("session.shellDockLarger")} onClick={() => onLarge(!large)} />
        <span className="d-words__sep" aria-hidden="true">
          ·
        </span>
      </span>
      <WordLink label={t("session.shellDockClose")} ariaLabel={t("session.shellDockCloseAria")} onClick={onClose} />
    </>
  );
}

const TAB_STATE: Record<ShellStatus, string> = {
  get connecting() { return t("session.shellViewConnecting"); },
  get open() { return t("session.shellViewOpen"); },
  get closed() { return t("session.shellViewClosed"); },
  get exited() { return t("session.shellViewExited"); },
};

/** 내려 둔 손잡이의 점 — 이어짐일 때만 숨 쉰다 */
export function ShellTabDot({ status }: { status: ShellStatus }) {
  return (
    <>
      <span className={`shdock__tabdot shdock__tabdot--${status}`} aria-hidden="true" />
      <span className="d-sr">{TAB_STATE[status]}</span>
    </>
  );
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
  const t = useT();
  const [large, setLarge] = useState(false);
  const [status, setStatus] = useState<ShellStatus>("connecting");
  return (
    <>
      <div className={`shdock${large ? " shdock--large" : ""}${minimized ? " shdock--min" : ""}`} role="dialog" aria-label={t("session.shellDockTerminal")} aria-hidden={minimized}>
        <Suspense fallback={<div className="d-stage d-stage--paper shv" />}>
          <ShellView
            key={dock.seq}
            host={dock.host}
            shellId={dock.shellId}
            fromSession={dock.fromSession}
            hidden={minimized}
            onShellId={onShellId}
            onMinimize={onMinimize}
            backLabel={t("session.shellDockMinimize")}
            place="dock"
            onStatus={setStatus}
            controls={<DockControls large={large} onLarge={setLarge} onClose={onClose} />}
            onError={onError}
          />
        </Suspense>
      </div>
      {minimized && (
        <button type="button" className="shdock__tab" onClick={onRestore} aria-label={t("session.shellDockRestore")}>
          <ShellTabDot status={status} />
          <span>{t("session.shellDockTerminal")}</span>
        </button>
      )}
    </>
  );
}
