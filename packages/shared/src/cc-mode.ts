// 코드 세션 권한 모드(2026-11-10 사용자 「세션의 오토모드 설정 기능 넣어줘.. 가끔 세션이 오토모드가 꺼지는 것 같아. 켜고 싶어」).
// Claude Code 사양(2.1.321, code.claude.com/docs/en/permission-modes — 11-10 tmux·herdr 시험 세션으로 확인):
//   - 상태 줄(입력 상자 아래)에 지금 모드: 「⏵⏵ auto mode on」·「⏸ manual mode on」·「⏵⏵ accept edits on」·「⏸ plan mode on」(fixtures/cc-mode 실측),
//     문서엔 「⏵⏵ don't ask on」·「⏵⏵ bypass permissions on」도.
//   - 대화 중 바꾸는 길은 Shift+Tab 돌리기뿐(슬래시 명령 없음): auto → manual → accept edits → plan → (bypass) → auto.
//     계획 모드는 빠질 수 있다(2.1.346부터, 문서 #plan-in-a-sidebar · 2.1.358 실측): 전체 화면이고 폭 110칸 이상으로 뜬 세션. `--permission-mode plan` 으로 띄우면
//     다시 들어온다. 뜬 뒤에 폭을 바꿔도 그대로다. 그런 세션의 `/plan` 은 모드를 바꾸지 않는다. 모델 별명 haiku·opusplan 으로 띄우면 늘 있다(문서에 없음).
//   - herdr pane.send_keys 의 「shift+tab」은 그냥 Tab 으로 간다(cat -v 실측 ^I) — Shift+Tab 바이트(ESC [ Z)를 pane.send_text 로 보낸다(실측: 모드가 바뀌고 입력칸엔 안 남음).
// zod 를 쓰지 않는다(web 번들 — cc-trust.ts 와 같은 까닭). 메시지 검사는 relay.ts·cc-live.ts.

/** Claude Code 설정 값 그대로 */
export const PERMISSION_MODES = ["auto", "default", "acceptEdits", "plan", "bypassPermissions", "dontAsk"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];
/** 앱에서 고를 수 있는 모드 */
export const SETTABLE_MODES = ["auto", "default", "acceptEdits", "plan"] as const satisfies readonly PermissionMode[];
export type SettableMode = (typeof SETTABLE_MODES)[number];

/** 화면 이름(앱) */
export const MODE_LABEL: Record<PermissionMode, string> = {
  auto: "자동(auto)",
  default: "수동",
  acceptEdits: "편집 자동 허용",
  plan: "계획",
  bypassPermissions: "권한 건너뜀",
  dontAsk: "묻지 않음",
};

/** Shift+Tab 바이트(pane.send_text 로) */
export const SHIFT_TAB = "\x1b[Z";
/** 한 번 바꾸기에 누르는 Shift+Tab 상한(돌이 다섯 칸 + 넉넉히) */
export const MODE_MAX_PRESSES = 6;

const LINE: [RegExp, PermissionMode][] = [
  [/(?:⏵⏵|⏸)\s+auto mode on\b/, "auto"],
  [/(?:⏵⏵|⏸)\s+manual mode on\b/, "default"],
  [/(?:⏵⏵|⏸)\s+accept edits on\b/, "acceptEdits"],
  [/(?:⏵⏵|⏸)\s+plan mode on\b/, "plan"],
  [/(?:⏵⏵|⏸)\s+bypass permissions on\b/, "bypassPermissions"],
  [/(?:⏵⏵|⏸)\s+don't ask on\b/, "dontAsk"],
];

/** 줄 하나가 상태 줄의 모드 글이면 그 모드 */
export function modeOfLine(text: string): PermissionMode | null {
  for (const [re, m] of LINE) if (re.test(text)) return m;
  return null;
}

/**
 * 화면 글에서 지금 모드: 입력 상자 마지막 테두리(─) 아래 줄들에서만 찾는다(대화 글 속에 같은 글이 있어도 안 속게).
 * 테두리를 못 찾으면 맨 아래 네 줄. 못 찾으면 null(추측하지 않는다 — 옛 판의 「? for shortcuts」 만 있는 줄 등).
 */
export function modeOfScreen(screen: string): PermissionMode | null {
  const lines = screen.split("\n");
  const rule = lines.findLastIndex((l) => /^\s*─{10,}/.test(l));
  const below = rule >= 0 ? lines.slice(rule + 1) : lines.slice(-4);
  for (const l of below) {
    const m = modeOfLine(l);
    if (m) return m;
  }
  return null;
}
