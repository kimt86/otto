// Aside 루틴 읽기(O-45) — 심부름 화면에 프로필마다 만들어 둔 루틴(정해진 때 저절로 도는 일)을 늘 보인다. 보기만 한다(만들기·멈추기는 Aside 에서).
// Aside CLI 에는 루틴 명령이 없다(2.26.1210 실측 2026-12-14) → 맥의 ~/.aside/u/<n>/state.db 표 routines 를 읽기 전용으로 연다.
//   routines: id · name · rrule("DTSTART;TZID=Asia/Seoul:…\nRRULE:FREQ=WEEKLY;BYDAY=TU") · status(active · deleted · …) · next_run_at(ISO) · paused_at · parent_session_id
//   sessions: routine_id 가 그 루틴인 것이 실행 하나. browser_binding.profileId 가 브라우저 프로필. 실행 세션은 `session list` 에 안 나온다.
//   실행 결과 글은 여기 없다 — service.ts routines 가 `session inspect <id>` 로 받아 한 줄만 보인다(기록 파일 messages.jsonl 은 2.26.1210 에서 안 남는다).
// 지시 글(prompt)은 계정·비밀이 섞일 수 있어 읽지 않는다. 표 꼴이 바뀌면(Aside 새 판) 그 계정은 못 읽은 것으로 — 던지지 않는다.
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { t as tr } from "../i18n.ts";

export interface AsideRoutine {
  id: string;
  /** 프로필(u<n>:<프로필 id>). 어느 프로필인지 모르면 그 계정의 첫 프로필 */
  account: string;
  name: string;
  /** 「매주 화요일 08:54」. 못 읽는 규칙이면 빈 글 */
  when: string;
  paused: boolean;
  /** 다음 실행(ISO). 없으면 null */
  nextAt: string | null;
  /** 지난 실행. 한 번도 안 돌았으면 null */
  last: { at: string; running: boolean; session: string; updatedAt: number } | null;
  /** 이 루틴을 만든 Aside 세션 */
  parentSession: string | null;
}

export interface RoutineRead {
  routines: AsideRoutine[];
  /** 읽지 못한 계정(u<n>) */
  failed: string[];
}

/** 요일 낱자(주인 언어 — 부를 때 읽는다) */
const DAY: Record<string, () => string> = {
  MO: () => tr("coreWork.workRrMo"),
  TU: () => tr("coreWork.workRrTu"),
  WE: () => tr("coreWork.workRrWe"),
  TH: () => tr("coreWork.workRrTh"),
  FR: () => tr("coreWork.workRrFr"),
  SA: () => tr("coreWork.workRrSa"),
  SU: () => tr("coreWork.workRrSu"),
};
const WEEK = Object.keys(DAY);
const p2 = (n: number) => String(n).padStart(2, "0");

/** RRULE 글 → 「매주 화요일 08:54」(순수 — 주인 언어). 모르는 꼴은 빈 글 */
export function whenText(rrule: string): string {
  const start = rrule.match(/DTSTART[^:\n]*:(\d{8})T(\d{2})(\d{2})/);
  const rule = rrule.match(/(?:RRULE:|^)(FREQ=[^\s]+)/m)?.[1];
  if (!rule) return start ? tr("coreWork.workRrOnce") : "";
  const r = new Map(rule.split(";").map((x) => x.split("=") as [string, string]));
  const n = Number(r.get("INTERVAL") ?? 1) || 1;
  const hours = r.get("BYHOUR")?.split(",").map(Number) ?? (start ? [Number(start[2])] : []);
  const min = Number(r.get("BYMINUTE")?.split(",")[0] ?? start?.[3] ?? 0);
  const time = hours.map((h) => `${p2(h)}:${p2(min)}`).join("·");
  const join = (a: string) => (time ? `${a} ${time}` : a);
  if (r.get("COUNT") === "1") return tr("coreWork.workRrOnce");
  // 「-1FR」·「2TU」처럼 몇째 요일은 옮기지 않는다(틀린 말보다 빈 글)
  const by = r.get("BYDAY")?.split(",") ?? [];
  if (by.some((d) => !DAY[d])) return "";
  const days = WEEK.filter((d) => by.includes(d));
  const everyDay = days.length === 7;
  const weekdays = !everyDay && days.join() === "MO,TU,WE,TH,FR";
  const dayText = everyDay
    ? tr("coreWork.workRrDaily")
    : weekdays
      ? tr("coreWork.workRrWeekdays")
      : days.length === 1
        ? tr("coreWork.workRrDayName", { day: DAY[days[0]!]!() })
        : days.map((d) => DAY[d]!()).join("·");
  switch (r.get("FREQ")) {
    case "MINUTELY":
      return tr("coreWork.workRrMinutes", { n });
    case "HOURLY":
      return n === 1 ? tr("coreWork.workRrHourly") : tr("coreWork.workRrHours", { n });
    case "DAILY":
      if (days.length && days.length < 7) return n === 1 ? join(weekdays ? dayText : tr("coreWork.workRrOn", { every: tr("coreWork.workRrWeekly"), days: dayText })) : "";
      return join(n === 1 ? tr("coreWork.workRrDaily") : tr("coreWork.workRrDays", { n }));
    case "WEEKLY": {
      const every = n === 1 ? tr("coreWork.workRrWeekly") : tr("coreWork.workRrWeeks", { n });
      if (n === 1 && (everyDay || weekdays)) return join(dayText);
      return join(dayText ? tr("coreWork.workRrOn", { every, days: dayText }) : every);
    }
    case "MONTHLY": {
      const d = r.get("BYMONTHDAY") ?? (start && !days.length ? String(Number(start[1]!.slice(6))) : "");
      if (!/^\d+(,\d+)*$/.test(d)) return "";
      return join(tr("coreWork.workRrMonthDays", { every: n === 1 ? tr("coreWork.workRrMonthly") : tr("coreWork.workRrMonths", { n }), days: d.split(",").join("·") }));
    }
    default:
      return "";
  }
}

const profileIn = (binding: unknown): string | null => {
  try {
    const id = (JSON.parse(String(binding ?? "null")) as { profileId?: unknown } | null)?.profileId;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
};
/** Aside 시각(unix 초) → ISO */
const isoOf = (sec: unknown) => new Date(Number(sec) * 1000).toISOString();

/** 프로필 목록(u<n>:<id>)의 계정마다 루틴을 읽는다 — 지운 것은 빼고, 도는 것(다음 실행 이른 것) 먼저·쉬는 것 뒤 */
export function readRoutines(home: string, accounts: string[]): RoutineRead {
  const out: AsideRoutine[] = [];
  const failed: string[] = [];
  const users = new Map<string, string[]>();
  for (const a of accounts) {
    const u = a.match(/^(u\d{1,3}):/)?.[1];
    if (u) users.set(u, [...(users.get(u) ?? []), a]);
  }
  for (const [u, mine] of users) {
    const file = path.join(home, ".aside", "u", u.slice(1), "state.db");
    if (!existsSync(file)) continue;
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      db.exec("PRAGMA busy_timeout = 500");
      const rows = db
        .prepare("SELECT id, name, rrule, status, next_run_at, paused_at, parent_session_id FROM routines WHERE deleted_at IS NULL AND status NOT IN ('deleted', 'completed')")
        .all() as Record<string, unknown>[];
      const lastRun = db.prepare("SELECT id, status, browser_binding, created_at, updated_at FROM sessions WHERE routine_id = ? ORDER BY created_at DESC LIMIT 1");
      const parent = db.prepare("SELECT browser_binding FROM sessions WHERE id = ?");
      for (const r of rows) {
        const run = lastRun.get(String(r.id)) as Record<string, unknown> | undefined;
        const ps = r.parent_session_id === null ? null : String(r.parent_session_id);
        const pid = profileIn(run?.browser_binding) ?? (ps ? profileIn(parent.get(ps)?.browser_binding) : null);
        const account = mine.find((a) => a === `${u}:${pid}`) ?? mine[0]!;
        out.push({
          id: String(r.id),
          account,
          name: String(r.name),
          when: whenText(String(r.rrule)),
          paused: r.status !== "active" || r.paused_at !== null,
          nextAt: r.next_run_at === null ? null : String(r.next_run_at),
          last: run ? { at: isoOf(run.created_at), running: run.status === "running", session: String(run.id), updatedAt: Number(run.updated_at) } : null,
          parentSession: ps,
        });
      }
    } catch {
      failed.push(u);
    } finally {
      db?.close();
    }
  }
  const key = (r: AsideRoutine) => `${r.paused ? 1 : 0}${r.nextAt ?? "9"}`;
  return { routines: out.sort((a, b) => key(a).localeCompare(key(b))), failed };
}
