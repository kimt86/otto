// 새 세션 신뢰 질문을 사용자에게 카드로(2026-10-26, research/2026-10-26-신뢰카드/계획.md).
// 사용자 결정: 처음 여는 폴더의 Claude Code 신뢰 질문은 사용자가 승인 카드로 답한다. 모모(에이전트·자동 승인)는 여전히 답하지 않는다.
//   relay: herdr 새 탭에 claude 를 띄워 신뢰 질문이 뜨면 탭을 둔 채 「신뢰 질문 대기」(TrustAsk)를 core 로 보낸다.
//          화면 원문·파일 본문은 보내지 않는다. 보내는 것은 폴더 경로·pane·「살펴본 것」(TrustSpot — 파일이 있는지와 크기·개수)뿐.
//   core : 승인 카드(claude_code.trust)를 만들고, 사용자가 고르면 relay 로 답(session.trust)을 보낸다.
//   relay: 수락이면 그 pane 화면이 아직 같은 폴더의 신뢰 질문인지 다시 보고 수락 키 하나(TRUST_ACCEPT_KEY)만 보낸다. 거절·만료면 키 없이 탭을 닫는다.
//
// 수락 키: Claude Code 2.1.310 신뢰 화면(fixtures/cc-trust/*.screen.txt — 읽기 전용으로 띄워 잡음, 답하지 않음)은
//   「❯ No, exit / Yes, I trust this folder」 두 줄이고 처음 고른 것이 No 다(Enter 를 누르면 끝남).
//   선택 상자는 번호를 숨겨도(hideIndexes) 숫자 키를 받는다 — 「2」 = 두 번째 줄 = Yes(바이너리 읽기: 보기 [취소, 확인] 순, 숫자 키는 그 줄을 바로 고름).
// 이 파일은 zod 를 쓰지 않는다(web 이 카드 글을 가져가도 번들에 zod 가 들어가 CSP 위반을 남기지 않게 — cc-commands.ts 와 같다).
// relay↔core 메시지 검사 스키마(TrustSpotSchema·TrustAskSchema)는 relay.ts.

/** 신뢰 질문을 기다리는 시간. 넘으면 거절과 같다(카드는 만료) */
export const TRUST_WAIT_MS = 10 * 60_000;
/**
 * 수락 키(감사 로그에 남기는 이름). 2026-12-11 Claude Code 2.1.341 에서 숫자 키 「2」가 더는 고르지 않아(임시 폴더로 실측:
 * 「2」 뒤 ~/.claude.json 신뢰 기록 없음, 「↓ Enter」 뒤 hasTrustDialogAccepted=true) 신뢰 질문이 그대로 남고 탭이 닫혔다.
 * 지금은 화살표로 「Yes, I trust this folder」 줄로 옮긴 뒤 Enter — trustAcceptKeys 가 화면을 보고 정한다.
 */
export const TRUST_ACCEPT_KEY = "down+enter";

/**
 * 신뢰 화면에서 수락하려면 누를 키: 고른 줄(❯)이 이미 Yes 면 Enter 만, No 면 ↓ 뒤 Enter.
 * 고른 줄을 못 찾으면 null(아무것도 누르지 않는다 — 잘못 누르면 No=끝냄).
 */
export function trustAcceptKeys(screen: string): string[] | null {
  const line = screen.split("\n").find((l) => l.includes("❯"));
  if (!line) return null;
  if (/Yes,?\s*I\s*trust/i.test(line)) return ["enter"];
  if (/No,?\s*exit/i.test(line)) return ["down", "enter"];
  return null;
}
/** 살펴볼 설정 파일(.claude 아래) */
export const TRUST_SETTINGS_FILES = ["settings.json", "settings.local.json"] as const;
export type TrustSettingsFile = (typeof TRUST_SETTINGS_FILES)[number];
/** 센 개수 상한(이보다 많으면 이 값으로) */
export const TRUST_COUNT_MAX = 10_000;
/** 신뢰 질문 대기 ID 모양(relay 가 만든다) */
export const TRUST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * 살펴본 것 한 곳(그 폴더, 그리고 다르면 git 최상위). 본문은 없다 — 있는지·크기·개수만.
 * Claude Code 가 신뢰한 뒤 스스로 실행할 수 있는 것: 설정 파일의 hooks, .mcp.json 의 MCP 서버, 명령·에이전트·스킬, CLAUDE.md.
 * 메시지 검사 스키마는 relay.ts(TrustSpotSchema).
 */
export interface TrustSpot {
  /** 살펴본 폴더(절대 경로) */
  dir: string;
  /** .claude/settings*.json 중 있는 것과 크기(바이트) */
  settings: { name: TrustSettingsFile; bytes: number }[];
  /** 그 가운데 hooks 가 들어 있는 것 */
  hooks: TrustSettingsFile[];
  /** .mcp.json 의 MCP 서버 수(파일이 없으면 null) */
  mcpServers: number | null;
  /** 읽지 못한 파일(JSON 이 깨짐·너무 큼 등 — 그 안에 hooks·MCP 가 있을 수도 있다) */
  unreadable: string[];
  /** .claude/commands·agents 의 .md 파일 수, .claude/skills 의 스킬 폴더 수 */
  commands: number;
  agents: number;
  skills: number;
  /** CLAUDE.md 크기(없으면 null) */
  claudeMd: number | null;
}

/** 신뢰 질문 대기: relay 가 session.start.result 에 실어 보낸다(옛 core 는 이 필드를 버리고 실패로 본다). 스키마는 relay.ts(TrustAskSchema) */
export interface TrustAsk {
  id: string;
  /** 폴더 실제 경로(심볼릭 링크를 따라간 것) */
  cwd: string;
  pane: string;
  /** 이때까지 답이 없으면 relay 가 탭을 닫는다 */
  expiresAt: string;
  spots: TrustSpot[];
}

/** 신뢰 답의 결과: accepted 수락 키를 보냄 / declined 탭을 닫음 / mismatch 화면이 바뀌어 아무것도 안 함 / gone 그 대기를 모름(만료·relay 재시작) */
export const TRUST_OUTCOMES = ["accepted", "declined", "mismatch", "gone"] as const;
export type TrustOutcome = (typeof TRUST_OUTCOMES)[number];

/** 화면이 Claude Code 신뢰 질문인가(2.1.310: "one you trust" · "Yes, I trust this folder") */
export function isTrustScreen(screen: string): boolean {
  return /trust this folder|one you trust/i.test(screen);
}

/**
 * 신뢰 화면에 보이는 폴더 경로. 「Accessing workspace:」(2.1.310) 또는 「Trust this folder?」(2.1.358) 다음 빈 줄 뒤 경로 줄들(화면 폭에서 끊겨 여러 줄일 수 있음)을 이어 붙인다.
 * 모르는 모양이면 null. 줄 끝·앞 공백은 버린다(경로 속 공백이 줄 경계에 걸리면 사라질 수 있어 비교는 sameTrustPath 로).
 */
export function trustScreenPath(screen: string): string | null {
  const lines = screen.split("\n").map((l) => l.replace(/\s+$/, ""));
  const at = lines.findIndex((l) => /^\s*(Accessing workspace:|Trust this folder\?)\s*$/.test(l));
  if (at < 0) return null;
  let i = at + 1;
  while (i < lines.length && !lines[i]!.trim()) i++;
  const parts: string[] = [];
  for (; i < lines.length && lines[i]!.trim(); i++) parts.push(lines[i]!.trim());
  const p = parts.join("");
  return p.startsWith("/") || p.startsWith("~") ? p : null;
}

/** 화면 경로가 이 폴더인가: 공백을 모두 빼고 견준다. ~ 는 home 으로 */
export function sameTrustPath(shown: string, candidates: string[], home: string): boolean {
  const norm = (p: string) => (p === "~" || p.startsWith("~/") ? home + p.slice(1) : p).replace(/\s+/g, "").replace(/\/+$/, "");
  const s = norm(shown);
  return candidates.some((c) => norm(c) === s);
}

/** 살펴본 것 가운데 신뢰하면 바로 실행될 수 있는 것(hooks·MCP·읽지 못한 설정)이 있나 — 카드 경고색 */
export function trustRisky(spots: TrustSpot[]): boolean {
  return spots.some((s) => s.hooks.length > 0 || (s.mcpServers ?? 0) > 0 || s.unreadable.length > 0);
}

/** 살펴본 것을 사람이 읽는 줄로(카드 본문·옛 웹·알림). warn: 경고색으로 보일 줄 */
export function trustLines(spots: TrustSpot[]): { text: string; warn: boolean }[] {
  const out: { text: string; warn: boolean }[] = [];
  const many = spots.length > 1;
  for (const [i, s] of spots.entries()) {
    // 둘이면 첫째는 그 폴더, 둘째는 저장소 최상위(scanTrust 순서)
    const where = !many ? "" : i === 0 ? "이 폴더: " : `저장소 최상위(${s.dir.split("/").filter(Boolean).pop() ?? s.dir}): `;
    const before = out.length;
    for (const h of s.hooks) out.push({ text: `${where}hooks 있음 (.claude/${h}) — 신뢰하면 명령이 자동으로 돕니다`, warn: true });
    if (s.mcpServers) out.push({ text: `${where}MCP 서버 ${s.mcpServers}개 (.mcp.json)`, warn: true });
    for (const u of s.unreadable) out.push({ text: `${where}읽지 못한 설정 ${u} — 안에 hooks·MCP 가 있을 수 있습니다`, warn: true });
    const rest = s.settings.filter((x) => !s.hooks.includes(x.name)).map((x) => `.claude/${x.name}`);
    if (rest.length) out.push({ text: `${where}설정 파일 ${rest.join(", ")} (hooks 없음)`, warn: false });
    const kit = [s.commands ? `명령 ${s.commands}개` : "", s.agents ? `에이전트 ${s.agents}개` : "", s.skills ? `스킬 ${s.skills}개` : ""].filter(Boolean);
    if (kit.length) out.push({ text: `${where}${kit.join(" · ")} (.claude)`, warn: false });
    if (s.claudeMd !== null) out.push({ text: `${where}CLAUDE.md 있음`, warn: false });
    if (out.length === before) out.push({ text: `${where}Claude Code 가 실행할 설정 파일 없음`, warn: false });
  }
  return out;
}
