// 화면 이름(화면 읽기·찾기·위쪽 탭) — 주소만 보고 짓는다. 이름이 있는 것(프로젝트·주제 쪽·문서·세션)은 tabTitle 이 읽은 이름으로.
import type { CcSession } from "../api.ts";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { t } from "../i18n.ts";
import { isAuto, parseHash, SETTINGS_GROUPS, settingsGroup, tabLabel, type Route } from "../nav.ts";
import { sessionKey } from "../sessions.tsx";
import { toolById } from "../tools/registry.ts";
import { recordName, type TabItem } from "./tabs.ts";
import { nameOf, targetKey, targetOf, vaultView } from "./view-target.ts";

/** 작업실 안 칸 이름 */
const WORKSHOP_TITLES = { sessions: "shell.sessions", usage: "shell.usage" } as const;

export function screenTitle(r: Route): string {
  if (r.view === "session") return t("shell.session");
  if (r.view === "tab" && r.tab === "workshop") {
    if (r.path[0] === "projects" && r.path.length === 2) return t("shell.project");
    if (r.path[0] === "term") return nameOf(`term:${r.path[1]}/${r.path[2]}`) ?? t("terminal.terminal");
    if (r.path[0] === "machines") return t("workshop.mcTitle");
    const k = r.path.length === 1 ? r.path[0] : null;
    const name = k && Object.hasOwn(WORKSHOP_TITLES, k) ? t(WORKSHOP_TITLES[k as keyof typeof WORKSHOP_TITLES]) : undefined;
    if (name) return name;
  }
  if (isAuto(r)) return t("errands.auto");
  if (r.view === "tab" && r.tab === "errands") return t("shell.tabErrands");
  if (r.view === "tab" && r.tab === "plan") {
    if (r.path[0] === "interview") return t("shell.planInterview");
    if (r.path[0] === "review") return t("shell.planReview");
  }
  if (r.view === "settings") {
    const g = settingsGroup(r);
    return SETTINGS_GROUPS.find((x) => x.id === g)?.label ?? t("shell.settings");
  }
  if (r.view === "inbox") return t("shell.inbox");
  if (r.view === "talk") return t("shell.talk");
  if (r.view === "pages") return t("shell.recByTopic");
  if (r.view === "doc") return t("shell.doc");
  if (r.view === "board") return t("shell.board");
  if (r.view === "tools") return toolById(r.path[0])?.name ?? t("shell.tools");
  return tabLabel(r.tab);
}

/** 탭 이름: 읽은 이름 → core 가 푼 이름 → 전에 적어 둔 제목 → 화면 이름 */
export function tabTitle(x: Pick<TabItem, "hash"> & Partial<Pick<TabItem, "name" | "title">>, sessions: readonly CcSession[]): string {
  const r = parseHash(x.hash).route;
  if (vaultView(r)) return t("shell.recVault");
  if (r.view === "session") {
    const s = sessions.find((y) => sessionKey(y) === `${r.host}/${r.sessionId}`);
    return s ? sessionOwnTitle(s) : x.title || t("shell.session");
  }
  if (r.view === "tab" && r.tab === "workshop" && r.path[0] === "term") return nameOf(`term:${r.path[1]}/${r.path[2]}`) ?? (x.title || screenTitle(r));
  const target = targetOf(r);
  if (target?.kind === "record") return recordName(target.id);
  if (target && (target.kind === "project" || target.kind === "page" || target.kind === "doc" || target.kind === "board")) return nameOf(targetKey(target)) ?? x.name ?? (x.title || screenTitle(r));
  return screenTitle(r);
}
