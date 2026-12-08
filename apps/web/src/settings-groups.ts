// 설정 첫 화면(docs/settings-ia.md §3.1)의 순수 함수: 묶음 줄 요약, 묶음 줄 순서, "확인할 것". 화면은 settings.tsx.
// G2 묶음·G2 연결 요청·G2 새 버전 줄은 2026-10-28 없앴다(G2 는 큰 메뉴 「G2」 화면 #/g2 — 연결 허용·버전은 그 「기기」 칸).
import type { CcHost, PushState, Settings } from "./api.ts";
import type { SettingsGroup } from "./nav.ts";

/** "모든 설정" 줄 순서 — 자주 여는 묶음부터(묶음 id·주소는 nav.ts SETTINGS_GROUPS 그대로) */
export const GROUP_ORDER: readonly SettingsGroup[] = ["push", "account", "usage", "memory", "news", "connect", "otto", "app", "log"];

/** 첫 화면 "확인할 것" 한 줄. act 가 있으면 그 자리에서 해결(버튼), 없으면 href 로 간다. */
export type Attention =
  | { id: "google"; text: string; act: "connect" }
  | { id: "app"; text: string; act: "update" }
  | { id: "policy" | "ccpolicy"; text: string; href: string };

export function attention(x: {
  settings: Pick<Settings, "google" | "policy" | "ccPolicy"> | null;
  newBuild: boolean;
}): Attention[] {
  const out: Attention[] = [];
  if (x.settings?.google?.needsReconnect) out.push({ id: "google", text: "Google 다시 연결 필요", act: "connect" });
  if (x.newBuild) out.push({ id: "app", text: "앱 새 버전 있음", act: "update" });
  const p = x.settings?.policy;
  if (p && (p.error || p.unknownAutoApprove.length)) out.push({ id: "policy", text: "승인 정책 파일 오류", href: "#/settings/otto" });
  if (x.settings?.ccPolicy?.error) out.push({ id: "ccpolicy", text: "Claude Code 권한 정책 파일 오류", href: "#/settings/connect" });
  return out;
}

export interface GroupSummary {
  text: string;
  /** 확인할 것이 있다(새 버전·다시 연결·오류) */
  dot: boolean;
}

export function groupSummaries(x: {
  settings: Pick<Settings, "google" | "actions" | "policy"> | null;
  hosts: Pick<CcHost, "connected">[];
  push: Pick<PushState, "devices"> | null;
  newBuild: boolean;
  now: number;
}): Record<SettingsGroup, GroupSummary> {
  const g = x.settings?.google ?? null;
  const google = !x.settings
    ? null
    : !g || !g.clientConfigured
      ? "Google 설정 전"
      : g.needsReconnect
        ? "Google 다시 연결 필요"
        : g.connected
          ? "Google 연결됨"
          : "Google 연결 안 됨";
  const live = x.hosts.filter((h) => h.connected).length;
  const hosts = x.hosts.length ? `호스트 ${live}/${x.hosts.length}` : "호스트 없음";

  const writes = x.settings?.actions.filter((a) => a.kind === "write") ?? [];
  const auto = writes.filter((a) => a.mode === "auto").length;

  return {
    connect: { text: [google ?? "…", hosts].join(", "), dot: !!g?.needsReconnect },
    account: { text: "Claude 계정 바꾸기, 준비", dot: false },
    usage: { text: "Claude 5시간·7일 사용량", dot: false },
    memory: { text: "기억, 지금 챙기는 것, 정리 기록", dot: false },
    news: { text: "보고·브리핑, 바로 해야 할 것", dot: false },
    otto: x.settings
      ? { text: x.settings.policy.error ? "정책 파일 오류" : `쓰기 행동 ${writes.length}, 자동 ${auto}`, dot: !!x.settings.policy.error }
      : { text: "…", dot: false },
    push: { text: x.push ? (x.push.devices.length ? `기기 ${x.push.devices.length}` : "기기 없음") : "…", dot: false },
    app: { text: x.newBuild ? "새 버전 있음" : "최신", dot: x.newBuild },
    log: { text: "감사 로그", dot: false },
  };
}
