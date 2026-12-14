// 힌트 장면 「자리를 떠날 때 챙길 것」(scene "leave", research/2026-11-04-힌트-쓸모-다시/조사.md 3장 후보 9, 지시문-새장면.md 3):
// 폰 위치로 한 곳에 오래(LEAVE_MIN_STAY_MS 넘게) 머물다 떠난 것을 알면(머문 곳 가운데에서 LEAVE_DIST_M 넘게 떨어진 첫 점), 머무는 동안 그 기기 대화에서
// 나온 「내 할 일」 하나를 안경에 「떠나기 전: 주차 등록(1,000원 지원)」 꼴로 띄운다. 위치가 계기다 — 1분마다 tick(main.ts). 모델은 쓰지 않는다.
//   - 머문 곳: places.ts stays(그 기기 최근 LOOKBACK_MS 점). 떠남은 머문 끝(to) 뒤 정확도 좋은 점이 가운데에서 300m 넘게.
//     떠난 점이 LEAVE_FRESH_MS 보다 오래됐으면(연결이 끊겼다 몰아 온 점 등) 안 띄운다 — 늦은 알림은 쓸모가 없다.
//   - 찾기: 머문 동안(from ~ to + 2분) 그 기기의 요점(scene keypoint) 기록, 그 시간과 겹치는 대화 정리 todos(who=me, 지나지 않음).
//     장소 말(주차·계산·반납·챙기·두고·가져가 …)이 든 것을 먼저, 다음 정리 할 일, 다음 부탁·기한 요점(규칙 due·ask). 같은 무리 안에서는 늦게 나온 것 먼저.
//     숫자·날짜만 되짚은 요점(규칙 num·date)은 장소 말이 없으면 안 띄운다. 없으면 안 띄운다.
//   - 한 번만: 떠남 하나(기기·머문 끝 시각)는 한 번만 본다(kv DONE_KEY — 다시 켜도). 같은 기기는 LEAVE_GAP_MS 안에 또 안 띄운다.
//     빈도·카드 간격에 막혔으면(limit·busy) 남기지 않고 다음 tick 에 다시(떠난 점이 LEAVE_FRESH_MS 안일 때까지).
//   - 띄우기: G2Service 를 거쳐 공통 장치 offer(보통 — 빈도·카드 간격을 본다).
import { wallClock } from "@otto/shared/tz";
import { kstDate } from "../calendar-pick.ts";
import type { ListenSuggestion, Repo } from "../db/repo.ts";
import { readInsights } from "../talk-insights.ts";
import { dueMinutesInText } from "./deadline.ts";
import { ACC_MAX_M, distM, stays, type Stay } from "./places.ts";
import type { HintDraft } from "./suggestions.ts";
import { t as tr } from "../i18n.ts";

export const LEAVE_SCENE = "leave";
/** 규칙이 바뀌면 올린다(기록 rule 이 l1 처럼) */
export const LEAVE_VERSION = 1;
/** 이만큼 넘게 머문 곳만 */
export const LEAVE_MIN_STAY_MS = 10 * 60_000;
/** 머문 곳 가운데에서 이만큼 넘게 떨어지면 떠남 */
export const LEAVE_DIST_M = 300;
/** 떠난 점이 이보다 오래면 안 띄움 */
export const LEAVE_FRESH_MS = 15 * 60_000;
/** 같은 기기에 떠날 때 힌트를 다시 띄우지 않는 시간 */
export const LEAVE_GAP_MS = 30 * 60_000;
/** 위치를 읽는 범위 */
const LOOKBACK_MS = 6 * 3600_000;
/** 머문 끝 뒤 이만큼까지 나온 말도 머문 동안으로 */
const SLACK_MS = 2 * 60_000;
/** 떠남 기록(kv) — { "<기기>|<머문 끝 ISO>": { at: 본 ISO, shown: 띄웠나 } } */
export const DONE_KEY = "g2.leave.done";
const DONE_KEEP_MS = 2 * 86_400_000;
const QUOTE_MAX = 200;

/** 자리를 떠날 때 챙길 말 */
export const PLACE_WORD_RE = /주차|계산|결제|정산|반납|챙기|챙겨|두고|놓고|놔두|가져가|가지고\s*가|들고\s*가|맡긴|맡겨|찾아가|영수증|우산|충전기|열쇠|지갑|포장/;

/** 후보 하나 */
export interface LeaveCandidate {
  text: string;
  /** 0 장소 말 · 1 정리 할 일 · 2 부탁·기한 요점 */
  rank: number;
  at: number;
  src: string;
}

const kstMin = (ms: number) => {
  const d = wallClock(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

/** 머문 동안의 후보(순위 순). now: 지난 일 거르기 */
export function leaveCandidates(
  repo: Pick<Repo, "listSuggestions" | "listTalkSummaries" | "getConversation">,
  deviceId: string,
  stay: Pick<Stay, "from" | "to">,
  now: number,
): LeaveCandidate[] {
  const from = Date.parse(stay.from);
  const to = Date.parse(stay.to) + SLACK_MS;
  const today = kstDate(now);
  const out: LeaveCandidate[] = [];
  const kp = repo.listSuggestions({ scene: "keypoint", limit: 300 }).filter((s: ListenSuggestion) => {
    const at = Date.parse(s.saidAt);
    return s.deviceId === deviceId && at >= from && at <= to;
  });
  for (const s of kp) {
    if (s.due && s.due < today) continue;
    const said = Date.parse(s.saidAt);
    // 「오늘 2시까지」가 이미 지났으면 뺀다
    const m = kstDate(said) === today ? dueMinutesInText(s.title, said) : null;
    if (m !== null && m <= kstMin(now)) continue;
    const place = PLACE_WORD_RE.test(s.title) || PLACE_WORD_RE.test(s.quote);
    const rules = (s.rule.split(":")[1] ?? "").split("+");
    const taskish = rules.includes("due") || rules.includes("ask");
    if (!place && !taskish) continue;
    out.push({ text: s.title, rank: place ? 0 : 2, at: said, src: tr("coreG2.quoteKeypoint", { id: s.id, text: s.title }) });
  }
  for (const s of repo.listTalkSummaries()) {
    const a = Date.parse(s.startedAt);
    const b = Date.parse(s.endedAt);
    if (!(a <= to && b >= from)) continue;
    const c = repo.getConversation(s.firstConversationId);
    if (c && c.deviceId !== deviceId) continue;
    const ins = readInsights(s.insights);
    if (!ins) continue;
    for (const t of ins.todos) {
      if (t.who !== "me" || !t.text?.trim()) continue;
      if (t.due && t.due < today) continue;
      if (t.due === today && t.time && /^\d{2}:\d{2}$/.test(t.time)) {
        const [h, mm] = t.time.split(":").map(Number);
        if (h! * 60 + mm! <= kstMin(now)) continue;
      }
      out.push({ text: t.text.trim(), rank: PLACE_WORD_RE.test(t.text) ? 0 : 1, at: b, src: tr("coreG2.quoteSummary", { id: s.firstConversationId, text: t.text }) });
    }
  }
  return out.sort((x, y) => x.rank - y.rank || y.at - x.at);
}

/** 떠남: 그 기기의 마지막 오래 머문 곳과 그 뒤 처음 멀어진 점 — 없으면 null */
export function lastLeave(points: { at: string; lat: number; lon: number; acc: number | null }[]): { stay: Stay; leftAt: number } | null {
  const list = stays(points).filter((s) => Date.parse(s.to) - Date.parse(s.from) >= LEAVE_MIN_STAY_MS);
  const stay = list.at(-1);
  if (!stay) return null;
  const end = Date.parse(stay.to);
  const p = points.find((x) => Date.parse(x.at) > end && (x.acc === null || x.acc <= ACC_MAX_M) && distM(stay, x) > LEAVE_DIST_M);
  return p ? { stay, leftAt: Date.parse(p.at) } : null;
}

/** 안경 글 「떠나기 전: 주차 등록(1,000원 지원)」 */
export const leaveLine = (text: string) => tr("coreG2.leaveLine", { text: text.replace(/\s+/g, " ").trim() });

export interface LeaveDeps {
  repo: Pick<Repo, "locations" | "listSuggestions" | "listTalkSummaries" | "getConversation" | "getKv" | "setKv">;
  /** 지금 붙어 있는 기기 */
  devices: () => string[];
  /** 공통 장치 offer(보통) — G2Service.sceneHint */
  offer: (deviceId: string, d: HintDraft) => string;
  now?: () => number;
  log?: (m: string) => void;
}

/** 1분마다 tick: 붙은 기기마다 막 떠난 자리가 있으면 챙길 것 하나 */
export class LeaveWatcher {
  private readonly deps: LeaveDeps;
  private readonly now: () => number;
  private readonly log: (m: string) => void;

  constructor(deps: LeaveDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
  }

  private done(): Record<string, { at: string; shown: boolean }> {
    try {
      const v = JSON.parse(this.deps.repo.getKv(DONE_KEY) ?? "null") as unknown;
      return v && typeof v === "object" ? (v as Record<string, { at: string; shown: boolean }>) : {};
    } catch {
      return {};
    }
  }

  /** 띄운 수 */
  tick(): number {
    const now = this.now();
    let shown = 0;
    try {
      const devices = this.deps.devices();
      if (!devices.length) return 0;
      const done = this.done();
      let dirty = false;
      for (const [k, v] of Object.entries(done))
        if (!(v && typeof v === "object" && Date.parse(v.at) >= now - DONE_KEEP_MS)) {
          delete done[k];
          dirty = true;
        }
      const pts = this.deps.repo.locations(new Date(now - LOOKBACK_MS).toISOString(), new Date(now + 60_000).toISOString());
      for (const d of devices) {
        const left = lastLeave(pts.filter((p) => p.deviceId === d));
        if (!left || now - left.leftAt > LEAVE_FRESH_MS || left.leftAt > now + 60_000) continue;
        const k = `${d}|${left.stay.to}`;
        if (done[k]) continue;
        // 같은 기기에 막 띄웠으면(머문 끝이 조금 달라 보여도) 다시 안 봄
        if (Object.entries(done).some(([key, v]) => v.shown && key.startsWith(`${d}|`) && now - Date.parse(v.at) < LEAVE_GAP_MS)) continue;
        const c = leaveCandidates(this.deps.repo, d, left.stay, now)[0];
        if (!c) {
          done[k] = { at: new Date(now).toISOString(), shown: false };
          dirty = true;
          this.log(`leave: 떠남 — 챙길 것 없음`);
          continue;
        }
        const r = this.deps.offer(d, { title: leaveLine(c.text), quote: c.src.slice(0, QUOTE_MAX), rule: `l${LEAVE_VERSION}:${c.rank}`, kind: "leave", key: k });
        if (r === "ok" || r === "dup") {
          done[k] = { at: new Date(now).toISOString(), shown: true };
          dirty = true;
          if (r === "ok") shown++;
          this.log(`leave: 떠남 — 챙길 것 띄움(순위 ${c.rank})`);
        }
      }
      if (dirty) this.deps.repo.setKv(DONE_KEY, JSON.stringify(done));
    } catch (e) {
      this.log(`leave 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    return shown;
  }
}
