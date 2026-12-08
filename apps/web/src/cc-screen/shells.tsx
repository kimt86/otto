// 떠 있는 터미널: 목록 맨 아래, 있을 때만. 누르면 터미널 창, ×는 끝내기(예전 Claude Code 탭과 같은 동작).
import { ago, type HostShells } from "../sessions.tsx";
import { Button, Icon } from "../ui/index.ts";

export function ShellList({
  shells,
  dockShell,
  now,
  showHost,
  onOpen,
  onKill,
}: {
  shells: HostShells[];
  dockShell: { host: string; shellId: string } | null;
  now: number;
  showHost: boolean;
  onOpen: (host: string, shellId: string) => void;
  onKill: (host: string, shellId: string) => void;
}) {
  const running = shells.flatMap((h) => h.shells.map((s) => ({ host: h.host, ...s })));
  if (running.length === 0) return null;
  return (
    <section className="ccs-shells" aria-label="떠 있는 터미널">
      <h2 className="ccs-shells__head">
        <Icon name="terminal" size={14} />
        터미널 {running.length}
      </h2>
      {running.map((s, i) => {
        const open = dockShell?.host === s.host && dockShell.shellId === s.shellId;
        return (
          <div key={s.shellId} className={`ccs-shell${open ? " ccs-shell--open" : ""}`}>
            <button className="ccs-shell__open" onClick={() => onOpen(s.host, s.shellId)}>
              <Icon name="terminal" size={15} />
              <span className="ccs-shell__name">터미널 {i + 1}</span>
              <span className="ccs-shell__when">
                {open ? "열려 있음" : `${ago(s.startedAt, now)} 시작`}
                {showHost ? `, ${s.host}` : ""}
              </span>
            </button>
            <Button variant="ghost" size="sm" icon="x" title={`터미널 ${i + 1} 끝내기`} onClick={() => onKill(s.host, s.shellId)} />
          </div>
        );
      })}
    </section>
  );
}
