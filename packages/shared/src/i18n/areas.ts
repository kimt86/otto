// 영어판 자리(area) 목록(O-51 ②-2a) — 글 묶음 파일 하나 = 자리 하나 = 맡는 사람(에이전트) 하나.
// 자리마다 ko/<id>.ts · en/<id>.ts 두 파일과 아래 paths 의 코드를 그 자리 담당이 고친다(다른 자리 파일은 건드리지 않는다 — 합칠 때 부딪치지 않게).
// paths 는 저장소 뿌리 기준 앞머리(폴더는 / 로 끝)이고 위에서부터 먼저 맞는 자리가 가진다. 아무 데도 안 맞으면 앱의 misc 자리.
// scripts/i18n-hangul.ts(남은 한글 세기)와 docs/open-items.md 작업 목록이 이 표를 쓴다.

export type AreaApp = "web" | "core" | "g2" | "connectors" | "relay" | "cli";

export interface Area {
  /** 열쇠 앞머리(t("setup.title")) 이자 파일 이름 */
  id: string;
  app: AreaApp;
  paths: readonly string[];
  /** 무엇이 든 자리인가 */
  note: string;
}

const W = "apps/web/src/";
const C = "apps/core/src/";

export const AREAS: readonly Area[] = [
  // ── 웹 ──
  { id: "setup", app: "web", paths: [`${W}setup/`], note: "첫 실행 마법사·로그인·「나·처음 설정」 줄" },
  {
    id: "shell",
    app: "web",
    paths: [`${W}shell/`, `${W}nav.ts`, `${W}App.tsx`, `${W}root.tsx`, `${W}main.tsx`, `${W}palette.ts`, `${W}badges.ts`, `${W}live-toasts.ts`, `${W}version.ts`, `${W}swipe.ts`, `${W}keep-scroll.ts`, `${W}live-data.ts`, `${W}events.ts`],
    note: "앱 틀 — 자리 줄·목차 단·여백 단·데스크·상태 점·뒤로 줄·단축키·⌘K·새 버전 쪽지",
  },
  { id: "common", app: "web", paths: [`${W}design/`, `${W}ui/`, `${W}api.ts`, `${W}link-text.tsx`, `${W}markdown-links.ts`, `${W}marks.ts`], note: "여러 화면이 함께 쓰는 낱말(닫기·다시·불러오는 중…)과 디자인 부품·api 오류 글" },
  { id: "today", app: "web", paths: [`${W}today/`, `${W}candidates/`, `${W}home.ts`, `${W}rhythm.ts`, `${W}hints.ts`, `${W}insights.ts`], note: "오늘 — 하루 줄·할 일·매일 질문·후보·리듬" },
  { id: "plan", app: "web", paths: [`${W}plan/`], note: "계획 — 목표·인터뷰·돌아보기·비움" },
  { id: "boards", app: "web", paths: [`${W}boards/`], note: "대시보드 — 답 아래·한 장·모아 보기" },
  { id: "records", app: "web", paths: [`${W}records/`, `${W}health-ingest-api.ts`], note: "기록 — 기록장·앱 화면(가계부·일기·캘린더…)·렌즈·보관함" },
  { id: "errands", app: "web", paths: [`${W}errands`, `${W}tasks-`, `${W}tasks.`], note: "심부름(Aside)" },
  {
    id: "workshop",
    app: "web",
    paths: [`${W}workshop`, `${W}machines/`, `${W}projects/`, `${W}sessions.tsx`, `${W}new-session.tsx`, `${W}approvals.tsx`, `${W}cc.ts`, `${W}drafts.ts`, `${W}usage.ts`, `${W}higgsfield.tsx`, `${W}gemini.tsx`],
    note: "작업실 — 방·세션 목록·승인함·자료실·사용량",
  },
  {
    id: "session",
    app: "web",
    paths: [`${W}cc-screen/`, `${W}shell-view.tsx`, `${W}shell-socket.ts`, `${W}shell-clipboard.ts`, `${W}term-keys.tsx`, `${W}terminal-screen.ts`, `${W}code-block.tsx`, `${W}prompt-file.ts`, `${W}prompt-image.ts`],
    note: "세션 화면 — 대화·작성기·파일·터미널·메모·모델 시트",
  },
  { id: "heard", app: "web", paths: [`${W}heard/`, `${W}talks.ts`, `${W}talk-lines.ts`, `${W}g2-live.ts`, `${W}sounds.ts`, `${W}mic-id.ts`], note: "들은 것 — 대화·힌트·소리·목소리·기기" },
  { id: "otto", app: "web", paths: [`${W}otto/`, `${W}otto-chat`, `${W}otto-attach.ts`, `${W}chat-parts.tsx`, `${W}mo-parts.tsx`, `${W}memory.ts`], note: "OTTO 대화 — 여백 단·대화 시트·찾기·영수증" },
  { id: "me", app: "web", paths: [`${W}me/`, `${W}settings-google.ts`, `${W}accounts.ts`, `${W}inbox`], note: "설정 — 두뇌·연결·계정·기억·알림함" },
  { id: "tools", app: "web", paths: [`${W}tools/`], note: "도구 — 유튜브 → 글, 원격 접속" },
  { id: "terminal", app: "web", paths: [`${W}term/`], note: "실제 터미널 — 화면·세션과 터미널 한 목록·새로 열기·CLI 신호" },
  { id: "voice", app: "web", paths: [`${W}voice/`, `${W}dictate`, `${W}phone-mic.ts`], note: "말로 조작·받아쓰기 단추·폰 마이크" },
  { id: "webMisc", app: "web", paths: [W], note: "위 어디에도 안 든 웹 파일(나오면 알맞은 자리로 옮긴다)" },

  // ── core ── 사람에게 보이는 글(푸시·브리핑 틀·API 오류)만. 모델 지시문은 index.ts withAnswerLanguage 정책(한국어 그대로)
  { id: "coreApi", app: "core", paths: [`${C}api/`, `${C}auth/`, `${C}owner/`, `${C}modules/`, `${C}brain/`, `${C}secrets/`, `${C}db/`, `${C}config.ts`, `${C}core.ts`, `${C}main.ts`, `${C}public/`], note: "API 오류 글·설정·두뇌 상태 글·공개 쪽" },
  {
    id: "coreNotify",
    app: "core",
    paths: [`${C}notify/`, `${C}automations/`, `${C}push/`, `${C}rhythm/`, `${C}today/`, `${C}todos/`, `${C}daily/`, `${C}approvals/`, `${C}candidates/`, `${C}events/`, `${C}policy/`, `${C}account-`, `${C}accounts.ts`, `${C}higgsfield.ts`],
    note: "푸시 알림·브리핑·정리·할 일 알림·매일 질문·승인 카드 글",
  },
  { id: "coreAgent", app: "core", paths: [`${C}agent/`, `${C}otto/`, `${C}memory/`, `${C}mcp/`, `${C}command/`, `${C}voice/`, `${C}talk-`, `${C}insights`], note: "비서 — 도구 결과 글·영수증·말 명령 답(지시문은 정책대로 한국어)" },
  { id: "coreG2", app: "core", paths: [`${C}g2/`, `${C}heard/`], note: "안경 HUD 에 core 가 내는 글·힌트·들은 것" },
  {
    id: "coreWork",
    app: "core",
    paths: [`${C}cc/`, `${C}projects/`, `${C}tasks/`, `${C}plan/`, `${C}records/`, `${C}vault/`, `${C}videos/`, `${C}photos/`, `${C}google/`, `${C}apps.ts`, `${C}dictate.ts`, `${C}calendar-pick.ts`],
    note: "작업실·계획·기록·영상·Google 쪽 core 글",
  },
  { id: "coreMisc", app: "core", paths: [C], note: "위 어디에도 안 든 core 파일" },

  // ── 안경 앱·연결·relay ──
  { id: "g2Hud", app: "g2", paths: ["apps/g2/src/"], note: "안경 앱 화면 글" },
  { id: "connectors", app: "connectors", paths: ["connectors/"], note: "Google·Claude Code 연결 글(도구 결과·오류)" },
  { id: "relay", app: "relay", paths: ["apps/relay/src/"], note: "relay(세션 다리) 글" },
  { id: "term", app: "cli", paths: ["apps/cli/src/"], note: "otto attach·otto term — 맥 터미널에서 지킴이 세션 다루기" },
];

/** 그 파일(저장소 뿌리 기준)이 든 자리. 없으면 null */
export function areaOf(file: string): Area | null {
  const f = file.replace(/\\/g, "/").replace(/^\.\//, "");
  for (const a of AREAS) if (a.paths.some((p) => f.startsWith(p))) return a;
  return null;
}
