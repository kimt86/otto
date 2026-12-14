// 폰 진단 「버전」 줄 꼬리(0.4.3~, 11-05 사용자 「OTTO 플러그인 앱에서 최신 버전인지 확인할 방법」):
// 껍데기(0.4.1~ shell.ts)가 넘겨 준 출처(src)·거쳐 간 것(notes)만 읽는다 — 껍데기를 바꾸지 않고 서버 판만으로 올라간다.
// 보기: 「서버에서 받은 최신 · 설치 0.4.1」, 「최신(서버와 같음) · 설치 0.4.1」, 「서버 확인 못 함 — 저장한 판 · 설치 0.4.1」.
import { t } from "./i18n.ts";

export interface ShellView {
  build: { version: string; sha: string };
  src: "remote" | "cache" | "bundled";
  notes: readonly string[];
}

export function versionNote(shell: ShellView | undefined, runningSha: string): string {
  if (!shell) return "";
  const n = shell.notes.join(" | ");
  const where = shell.src === "remote" ? t("g2Hud.vFromServer") : shell.src === "cache" ? t("g2Hud.vCached") : t("g2Hud.vBundled");
  let state: string;
  if (shell.src === "remote") state = t("g2Hud.vLatestRemote");
  else if (/remote skip unpaired/.test(n)) state = t("g2Hud.vUnpaired", { where });
  else if (new RegExp(`remote ${runningSha} not newer`).test(n) || /remote \S+ not newer/.test(n)) state = t("g2Hud.vNotNewer", { where });
  else if (/remote (\S+) is bad/.test(n)) state = t("g2Hud.vBad", { sha: /remote (\S+) is bad/.exec(n)![1]!, where });
  else if (/remote (\S+) mismatch/.test(n)) state = t("g2Hud.vMismatch", { where });
  else if (/remote (meta|code) \d+|remote err|remote meta bad json/.test(n)) state = t("g2Hud.vCheckFailed", { where });
  else state = where;
  return t("g2Hud.vInstalled", { state, version: shell.build.version });
}
