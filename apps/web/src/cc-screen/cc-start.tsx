// 넓은 화면 코드 첫 자리 #/workshop/sessions(2026-12-01 — 예전 첫 화면 cc-home.tsx 를 없앰): 왼쪽에 세션 목록(cc-list.tsx)이 있으니 가운데는 세션 하나를 바로 연다.
// 고르는 차례: 답을 기다리는 세션(승인·질문 카드, 응답 필요 — 12-04 「다음 할 일」을 지운 뒤로 목록 「진행 중」 맨 위와 같음) → 끝나지 않은 세션 가운데 가장 최근에 움직인 것. 열 세션이 없으면 빈 안내.
// 주소는 location.replace 로 바꾼다(뒤로 가기 기록에 #/workshop/sessions 를 남기지 않는다 — 남기면 뒤로 갈 때마다 다시 이리로 온다).
import { useEffect } from "react";
import type { Approval, CcHost, CcSession } from "../api.ts";
import { Button, Empty, LinkButton } from "../ui/index.ts";
import { ccRows } from "./cc-home-model.ts";
import { isLive } from "./list-model.ts";
import { sessionHash } from "../sessions.tsx";

/** 넓은 화면 #/workshop/sessions 에서 열 세션 주소(없으면 null) */
export function startHref(sessions: CcSession[], pending: Approval[], pendingBySession: Map<string, number>, now: number): string | null {
  const rows = ccRows(sessions, pending, pendingBySession, now, false);
  const first = rows.waiting.find((r) => r.s);
  if (first) return first.href;
  const recent = sessions.filter(isLive).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))[0];
  return recent ? sessionHash(recent) : null;
}

export function CcStart({
  sessions,
  pending,
  pendingBySession,
  hosts,
  loaded,
  now,
  onNewSession,
}: {
  sessions: CcSession[];
  pending: Approval[];
  pendingBySession: Map<string, number>;
  hosts: CcHost[];
  loaded: boolean;
  now: number;
  onNewSession: () => void;
}) {
  const href = loaded ? startHref(sessions, pending, pendingBySession, now) : null;
  useEffect(() => {
    if (href) location.replace(href);
  }, [href]);
  if (!loaded || href) return <div className="ccs-start" aria-busy="true" />;
  return (
    <div className="ccs-start">
      {hosts.length === 0 ? (
        <Empty icon="hosts" title="먼저 호스트를 연결하세요" actions={<LinkButton variant="primary" icon="plus" href="#/settings/connect">호스트 연결하기</LinkButton>}>
          맥에 otto-relay 를 설치하고 설정 「연결」에서 호스트를 추가하면, 그 맥의 Claude Code 세션이 여기에 모입니다.
        </Empty>
      ) : (
        <Empty
          icon="sessions"
          title="실행 중인 세션이 없습니다"
          actions={
            <Button variant="primary" icon="plus" disabled={!hosts.some((h) => h.connected)} onClick={onNewSession}>
              새 세션
            </Button>
          }
        >
          새 세션을 띄우거나, 맥의 herdr 에서 claude 를 실행하면 왼쪽 목록에 나타납니다.
        </Empty>
      )}
    </div>
  );
}
