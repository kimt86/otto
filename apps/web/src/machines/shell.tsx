// 기기의 터미널 — 창 전체를 덮는 판에 셸 하나(「기기」와 도구 「원격 접속」이 함께 쓴다). core 가 표를 내고, 새 셸이면 그 기기로 들어가는 한 줄까지 친다.
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./machines.css";

const ShellView = lazy(() => import("../shell-view.tsx").then((m) => ({ default: m.ShellView })));

/** 기기 → 이 앱에서 연 셸 ID(앱을 띄운 동안만). 죽은 셸이면 core 가 새로 연다 */
const shellsOf = new Map<string, string>();

export function MachineShell({ id, name, label, backLabel, onBack, ticket, onError }: { id: string; name: string; label: string; backLabel: string; onBack: () => void; ticket: (id: string, shellId: string) => Promise<{ token: string; path: string; host: string }>; onError: (e: unknown) => void }) {
  const [first] = useState(() => shellsOf.get(id) ?? "new");
  const relay = useRef<string | null>(null);
  const source = useCallback(
    async (shellId: string) => {
      const r = await ticket(id, shellId);
      relay.current = r.host;
      return r;
    },
    [id, ticket],
  );
  return createPortal(
    <div className="mc-shell" role="dialog" aria-label={`${name} — ${label}`}>
      <Suspense fallback={<div className="d-stage d-stage--paper shv" />}>
        <ShellView host={name} shellId={first} hidden={false} onShellId={(x) => shellsOf.set(id, x)} onMinimize={onBack} backLabel={backLabel} place="side" ticket={source} killHost={() => relay.current} onError={onError} />
      </Suspense>
    </div>,
    document.body,
  );
}
