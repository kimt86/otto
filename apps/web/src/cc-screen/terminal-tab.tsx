// 세션 화면 「터미널」 탭(설계서 §5.4·그림 10): 세션 폴더에서 새로 여는 셸(Claude 화면이 아님). 기존 xterm 셸 부품(shell-view.tsx)을 그대로 쓴다.
// 처음엔 「터미널 열기」를 눌러야 연다(셸을 맥에 띄우는 일이라). 연 셸은 세션마다 기억해 탭을 오가도 이어 붙는다(셸은 맥에 남음).
// 「창으로 띄우기」는 같은 셸을 떠 있는 터미널 창(shell-dock.tsx)으로 연다 — 떠 있는 창도 그대로 쓸 수 있다.
import { lazy, Suspense, useState } from "react";
import { Button as DButton, Chapter, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";

const ShellView = lazy(() => import("../shell-view.tsx").then((m) => ({ default: m.ShellView })));

/** 세션 키 → 그 세션 탭에서 연 셸 ID(이 앱을 띄운 동안만) */
const tabShells = new Map<string, string>();

export function TerminalTab({
  host,
  sessionId,
  blocked,
  onBackToChat,
  onPopOut,
  onError,
}: {
  host: string;
  sessionId: string;
  /** 열 수 없는 까닭(끝남·보기 전용·relay 끊김) */
  blocked: string | null;
  onBackToChat: () => void;
  /** 떠 있는 창으로(셸 ID — "new" 면 새로) */
  onPopOut: (shellId: string) => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const key = `${host}/${sessionId}`;
  const [shellId, setShellId] = useState<string | null>(() => tabShells.get(key) ?? null);

  if (blocked)
    return (
      <div className="ccs-term ccs-term--empty">
        <Chapter small title={t("session.terminalTabTitle")}>
          <p className="t-body ccs-term__note">{t("session.terminalTabBlocked", { reason: blocked })}</p>
        </Chapter>
      </div>
    );
  if (shellId === null)
    return (
      <div className="ccs-term ccs-term--empty">
        <Chapter small title={t("session.terminalTabTitle")}>
          <p className="t-body ccs-term__note">{t("session.terminalTabIntro")}</p>
          <div className="ccs-term__act">
            <DButton onClick={() => setShellId("new")}>{t("session.terminalTabOpen")}</DButton>
          </div>
        </Chapter>
      </div>
    );
  return (
    <div className="ccs-term">
      <Suspense fallback={<div className="d-stage d-stage--paper shv" />}>
        <ShellView
          host={host}
          shellId={shellId}
          fromSession={sessionId}
          hidden={false}
          onShellId={(id) => {
            tabShells.set(key, id);
            setShellId(id);
          }}
          onMinimize={onBackToChat}
          // 「창으로」는 이어졌을 때만(끊긴 셸을 창으로 옮겨도 할 수 있는 일이 없다)
          controls={(status) =>
            status === "open" ? (
              <WordLink
                label={t("session.terminalTabPopOut")}
                ariaLabel={t("session.terminalTabPopOutAria")}
                onClick={() => {
                  onPopOut(shellId);
                  onBackToChat();
                }}
              />
            ) : null
          }
          onError={onError}
        />
      </Suspense>
    </div>
  );
}
