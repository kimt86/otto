// 맡긴 일(U34 — 모모 tasks-model.ts 를 옮김, 모모 첫 판 2026-12-03) 순수 함수 — 상태 이름, 답 속 대본(```js) 뽑기, 스크린샷 경로 → core 그림 주소, 실행 시간 글, 프로젝트 고르기 값.
import type { AsideProfiles, TaskChat, TaskScriptRun } from "./api.ts";
import { t } from "./i18n.ts";

/** 대화 상태 → 이름 · 배지 색 · 목록 점(hr__dot 꼴) */
export const CHAT_STATE: Record<TaskChat["status"], { label: string; tone: "blue" | "green" | "red" | "gray"; dot: "spin" | "warn" | "" }> = {
  running: {
    get label() {
      return t("errands.chatRunning");
    },
    tone: "blue",
    dot: "spin",
  },
  done: {
    get label() {
      return t("errands.chatDone");
    },
    tone: "green",
    dot: "",
  },
  failed: {
    get label() {
      return t("errands.chatFailed");
    },
    tone: "red",
    dot: "warn",
  },
  stopped: {
    get label() {
      return t("errands.chatStopped");
    },
    tone: "gray",
    dot: "",
  },
};

/** 대본 실행 상태 이름 */
export const RUN_STATE: Record<TaskScriptRun["status"], { label: string; tone: "blue" | "green" | "red"; dot: "spin" | "warn" | "" }> = {
  running: {
    get label() {
      return t("errands.runRunning");
    },
    tone: "blue",
    dot: "spin",
  },
  ok: {
    get label() {
      return t("errands.runOk");
    },
    tone: "green",
    dot: "",
  },
  failed: {
    get label() {
      return t("errands.runFailed");
    },
    tone: "red",
    dot: "warn",
  },
};

/** 답 마크다운에서 ```js · ```javascript 코드 블록(대본으로 저장할 수 있는 것)만, 나온 차례대로 */
export function extractScripts(md: string): string[] {
  const out: string[] = [];
  const re = /^([ \t]*)(```|~~~)[ \t]*(js|javascript|mjs)[ \t]*\n([\s\S]*?)\n[ \t]*\2[ \t]*$/gim;
  for (let m = re.exec(md); m; m = re.exec(md)) {
    const code = m[4]!.trimEnd();
    if (code.trim()) out.push(code);
  }
  return out;
}

/**
 * 답 속 그림 주소: Aside 가 로컬 경로(/Users/…/.aside/u/0/sessions/…/x.jpeg)로 주면 core 의 좁은 그림 엔드포인트로, 그 밖(웹 주소 등)은 그대로.
 * core 가 경로를 다시 확인한다(세션 폴더 아래 그림만).
 */
export function asideImageSrc(src: string | undefined): string | undefined {
  if (!src) return src;
  if (src.startsWith("/") && src.includes("/.aside/")) return `/api/aside/image?path=${encodeURIComponent(src)}`;
  if (src.startsWith("file:///") && src.includes("/.aside/")) return `/api/aside/image?path=${encodeURIComponent(decodeURIComponent(src.slice("file://".length)))}`;
  return src;
}

/** 걸린 시간 글: 14ms → 「0.01초」, 12345 → 「12.3초」, 125000 → 「2분 5초」 */
export function durationText(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "";
  if (ms < 60_000) return t("errands.secs", { n: ms < 10_000 ? (ms / 1000).toFixed(ms < 100 ? 2 : 1) : Math.round(ms / 1000) });
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? t("errands.minSecs", { m, s }) : t("errands.mins", { m });
}

/** 대본 이름 기본값: 대화 제목(+ 여러 개면 번호) */
export function scriptName(title: string, index: number, total: number): string {
  const base = title.trim() || t("errands.scriptDefault");
  return total > 1 ? `${base} ${index + 1}` : base;
}

/** 목록 묶음: 하는 중 · 지난 대화(새것부터) */
export function chatGroups(chats: TaskChat[]): { running: TaskChat[]; rest: TaskChat[] } {
  const by = (a: TaskChat, b: TaskChat) => b.updatedAt.localeCompare(a.updatedAt);
  return { running: chats.filter((c) => c.status === "running").sort(by), rest: chats.filter((c) => c.status !== "running").sort(by) };
}

// ── 프로필(12-03 둘째 판) ──

/**
 * 프로필 이름 = 구글 계정 아이디(이메일 @ 앞, 12-03 사용자 — 「구글 계정 id 와 일치」). 이메일이 없으면 Aside 이름 괄호 속, 그것도 없으면 Aside 이름.
 * 한 계정에 프로필이 여럿이라 아이디가 겹치면(all 안에서) 손잡이로 Aside 이름(예: 「Profile 4」)을 붙인다.
 */
export function profileName(p: { label: string; email: string | null }, all: { label: string; email: string | null }[] = []): { name: string; handle: string } {
  const idOf = (x: { label: string; email: string | null }) => x.email?.split("@")[0]?.trim() || x.label.match(/\(([^()]+)\)\s*$/)?.[1]?.trim() || x.label.trim();
  const name = idOf(p);
  const dup = all.filter((x) => idOf(x) === name).length > 1;
  return { name, handle: dup ? p.label.replace(/\s*\([^()]*\)\s*$/, "").trim() || p.label : "" };
}

/** 고르는 줄에 보일 프로필: 열린 것 + 닫혔어도 대화·대본이 있는 것(Aside 차례 그대로) */
export function shownProfiles(p: AsideProfiles, used: (string | null)[]): AsideProfiles["profiles"] {
  const has = new Set(used.map((a) => a ?? p.defaultAccount));
  return p.profiles.filter((x) => x.connected || has.has(x.account));
}

/** 지금 프로필: 저장한 것이 보이면 그것, 아니면 기본, 아니면 열린 첫 것 */
export function pickProfile(saved: string | null, shown: AsideProfiles["profiles"], defaultAccount: string | null): string | null {
  if (saved && shown.some((x) => x.account === saved)) return saved;
  if (defaultAccount && shown.some((x) => x.account === defaultAccount)) return defaultAccount;
  return shown.find((x) => x.connected)?.account ?? shown[0]?.account ?? null;
}

/** 이 프로필의 것만(account 가 빈 옛 줄은 기본 프로필 것) */
export function ofProfile<T extends { account: string | null }>(items: T[], account: string | null, defaultAccount: string | null): T[] {
  if (!account) return items;
  return items.filter((x) => (x.account ?? defaultAccount) === account);
}

/** 프로필 묶음(목록, 12-04 리디자인): 보일 프로필마다(그 차례 그대로, 비어도 묶음은 남김) + 그 밖 프로필 것은 끝 묶음(profile null) */
export function profileGroups<T extends { account: string | null }>(
  items: T[],
  shown: AsideProfiles["profiles"],
  defaultAccount: string | null,
): { profile: AsideProfiles["profiles"][number] | null; items: T[] }[] {
  const known = new Set(shown.map((p) => p.account));
  const out: { profile: AsideProfiles["profiles"][number] | null; items: T[] }[] = shown.map((p) => ({ profile: p, items: items.filter((x) => (x.account ?? defaultAccount) === p.account) }));
  const rest = items.filter((x) => !known.has(x.account ?? defaultAccount ?? ""));
  if (rest.length) out.push({ profile: null, items: rest });
  return out;
}

// ── 맡길 때 프로젝트 고르기(U34) ──
/** 프로젝트 고르기 값: OTTO 권함(보낼 때 낱말 겹침 권함을 받아 묻는다) */
export const PROJECT_AUTO = "";
/** 프로젝트 고르기 값: 「그 밖」(프로젝트 없음) */
export const PROJECT_NONE = "none";
/** 고르기 값 → API projectId(권함·그 밖은 null) */
export const projectIdOf = (v: string): string | null => (v === PROJECT_AUTO || v === PROJECT_NONE ? null : v);
