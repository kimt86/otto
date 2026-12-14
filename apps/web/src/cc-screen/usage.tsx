// 작업실 「사용량」 #/workshop/usage — docs/design.md 의 지면 말투로 새로 짠 한 장(J1-4, 2026-12-09).
// 차례: 낱말 줄(CcNav) → display 「사용량」 + 계정 한 줄 → 기간 LensRail(이번 주기·오늘·30일) →
//   주인공 숫자(numeral-xl 「71%」) + 진척 선(1px 괘선 위 2px 먹, 80 경고 눈금은 인주 점) + 초기화·5시간 한 줄 →
//   장 「어디에 썼나」(프로젝트·세션·모델 LensRail, 줄마다 이름 · 오른쪽 % · 같은 0–100 눈금의 가는 선 · caption) →
//   장 「날마다」(먹 막대, 오늘만 인주. 값이 없으면 그리지 않고 한 문장) → 장 「토큰」(새로 처리 + 내역 줄) → 추정 안내 caption.
// 숫자는 GET /api/cc/tokens · /api/cc/sub-usage · /api/usage 그대로(뜻은 모모 #/cc/usage 와 같다 — 화면 꼴만 새로).
// HTML style 속성을 쓰지 않는다(CSP style-src 'self') — 선·막대 길이는 SVG 속성, 눈금 자리는 CSS 클래스.
import { wallClock } from "@otto/shared/tz";
import { useEffect, useRef, useState } from "react";
import { freshTokens, totalTokens, type SubUsageSummary, type TokenRange, type TokenSummary } from "@otto/shared/cc-tokens";
import { api, AuthError, NotFoundError, type UsageStatus } from "../api.ts";
import { sessionHash } from "../nav.ts";
import { Chapter, EmptyLine, LensRail, Numeral, WordLinks } from "../design/index.ts";
import { GeminiLine, geminiModel, useGemini } from "../gemini.tsx";
import { higgsModel, HiggsLine, useHiggsfield } from "../higgsfield.tsx";
import { resetClock, untilText } from "../usage.ts";
import { t as tr, useT } from "../i18n.ts";
import "./usage.css";

/** 화면 기간: 이번 주기(지금 7일 창 시작부터)·오늘·30일 */
export const USAGE_RANGES = ["cycle", "today", "30d"] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
const RANGE_LABEL: Record<UsageRange, string> = {
  get cycle() { return tr("session.usageRangeCycle"); },
  get today() { return tr("session.usageRangeToday"); },
  get "30d"() { return tr("session.usageRange30d"); },
};
const RANGE_KEY = "otto.ccUsageRange";
/** 「기록 없는 사용」 줄의 열쇠(React key)와 화면 이름 */
const UNTRACKED = "untracked";
const untrackedName = () => tr("session.usageUntracked");
/** 경고 눈금(%) — 이 값부터 남은 몫이 인주 */
const WARN = 80;

/** 1,234 → 1.2K · 12,345,678 → 12.3M */
export function tokenShort(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
  return String(n);
}
/** 12.34 → "12%" · 5.04 → "5.0%" · 0.04 → "0.1% 미만" · 0 → "0%" */
export function pct(n: number): string {
  if (n <= 0) return "0%";
  if (n < 0.05) return tr("session.usagePctUnder");
  return `${n >= 10 ? n.toFixed(0) : n.toFixed(1)}%`;
}
const full = (n: number) => n.toLocaleString("ko-KR");
/** 요일 한 글자(0=일). ko 「일월화수목금토」, en 은 쉼표로 나눈 줄 */
const wd = (i: number): string => {
  const s = tr("session.usageWeekdays");
  return (s.includes(",") ? s.split(",")[i] : s[i]) ?? "";
};
/** "10-31" → "10/31(금)" */
const dayLabel = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${wd(x.getUTCDay())})`;
};
const kst = (iso: string) => wallClock(Date.parse(iso));
/** "11/18" (주인 시간대) */
const md = (iso: string) => {
  const k = kst(iso);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
};
/** "11/18(수) 23:00" (주인 시간대) */
const mdhm = (iso: string) => {
  const k = kst(iso);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}(${wd(k.getUTCDay())}) ${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
};
const modelName = (m: string) => m.replace(/^claude-/, "");
/** core 가 OTTO 에이전트 기록에 붙이는 프로젝트 이름(apps/core/src/cc/tokens.ts AGENT_PROJECT) → 화면 이름 */
export const AGENT_PROJECT = "OTTO 앱"; // i18n-ignore — core 가 기록에 붙이는 프로젝트 열쇠(화면 글 아님)
export const projectName = (p: string) => (p === AGENT_PROJECT ? tr("session.usageOttoChat") : p);
const accountName = (email: string) => email.split("@")[0] || email;

/** 글자 폭 어림(한글·넓은 글자 1em, 그 밖 0.6em)으로 maxPx 안에 자르기 */
export function fit(s: string, maxPx: number, fs: number): string {
  const cw = (ch: string) => (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6) * fs;
  if ([...s].reduce((a, ch) => a + cw(ch), 0) <= maxPx) return s;
  let w = 0.8 * fs;
  let out = "";
  for (const ch of s) {
    w += cw(ch);
    if (w > maxPx) break;
    out += ch;
  }
  out = out.replace(/[\s\-_(·]+$/, "");
  return out ? `${out}…` : "";
}

/** 기억해 둔 기간. 옛 화면의 「7d」는 이번 주기로 */
export function readRange(v: string | null): UsageRange {
  if (v === "7d") return "cycle";
  return USAGE_RANGES.includes(v as UsageRange) ? (v as UsageRange) : "cycle";
}
function storedRange(): UsageRange {
  try {
    return readRange(localStorage.getItem(RANGE_KEY));
  } catch {
    return "cycle";
  }
}

/** 한 기간의 두 집계(구독 사용량은 옛 core 면 null). today 는 날마다 막대용으로 이번 주기 것도 */
export interface UsageData {
  range: UsageRange;
  tokens: TokenSummary;
  sub: SubUsageSummary | null;
  cycleTokens?: TokenSummary | null;
  cycleSub?: SubUsageSummary | null;
}

export function UsagePane({ refreshKey, now, onError }: { refreshKey: number; now?: number; onError: (e: unknown) => void }) {
  const t = useT();
  const [range, setRange] = useState<UsageRange>(storedRange);
  const [data, setData] = useState<UsageData | null>(null);
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const gemini = geminiModel(useGemini(), now ?? Date.now());
  const higgs = higgsModel(useHiggsfield(), now ?? Date.now());

  useEffect(() => {
    let alive = true;
    const subOrNull = (r: TokenRange) =>
      api.ccSubUsage(r).catch((e: unknown) => {
        if (e instanceof NotFoundError) return null;
        throw e;
      });
    const load = () =>
      Promise.all([
        api.ccTokens(range),
        subOrNull(range),
        range === "today" ? api.ccTokens("cycle").catch(() => null) : null,
        range === "today" ? subOrNull("cycle").catch(() => null) : null,
        api.usage().catch(() => null),
      ])
        .then(([tokens, sub, cycleTokens, cycleSub, u]) => {
          if (!alive) return;
          setData({ range, tokens, sub, cycleTokens, cycleSub });
          if (u) setUsage(u);
          setFailed(null);
        })
        .catch((e: unknown) => {
          if (!alive) return;
          if (e instanceof NotFoundError) setOld(true);
          else if (e instanceof AuthError) onError(e);
          else setFailed(e instanceof Error ? e.message : String(e));
        });
    void load();
    // 보는 동안 1분마다(relay 가 1분마다 보낸다)
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range, refreshKey, onError]);

  const pick = (r: UsageRange) => {
    setRange(r);
    try {
      localStorage.setItem(RANGE_KEY, r);
    } catch {
      // 기억 못 해도 그대로
    }
  };

  return (
    <article className="ccu" aria-label={t("session.usageTitle")}>
      <header className="ccu-head">
        <p className="t-label ccu-head__eyebrow">Claude Code</p>
        <h1 className="t-display ccu-head__title">{t("session.usageTitle")}</h1>
        <Accounts usage={usage} sub={data?.sub ?? null} />
        {gemini && <GeminiLine m={gemini} />}
        {higgs && <HiggsLine m={higgs} />}
      </header>
      {old ? (
        <EmptyLine sentence={t("session.usageOldServer")} sub={t("session.usageOldServerSub")} />
      ) : (
        <>
          <div className="ccu-range">
            <LensRail label={t("session.usagePeriod")} items={USAGE_RANGES.map((r) => ({ id: r, label: RANGE_LABEL[r] }))} value={range} onChange={pick} />
          </div>
          {failed && <p className="t-caption ccu-fail">{t("session.usageFailed", { why: failed })}</p>}
          {!data || data.range !== range ? <div className="ccu-wait" aria-busy="true" aria-label={t("session.usageLoading")} /> : <UsageBody data={data} usage={usage} now={now ?? Date.now()} />}
        </>
      )}
    </article>
  );
}

/** 계정 한 줄: 「지금 acct-a · acct-b 23% · acct-c 54%」 — 색 점 없이 낱말로 */
export function Accounts({ usage, sub }: { usage: UsageStatus | null; sub: SubUsageSummary | null }) {
  const list = usage?.accounts?.length
    ? [...usage.accounts]
        .sort((a, b) => Number(b.current) - Number(a.current))
        .map((a) => ({ key: a.id, name: accountName(a.email), title: a.email, current: a.current, percent: a.sevenDay?.percent ?? null }))
    : sub?.account
      ? [{ key: sub.account, name: sub.account, title: sub.account, current: true, percent: usage?.sevenDay?.percent ?? sub.accounts.find((a) => a.account === sub.account)?.percent ?? null }]
      : [];
  const t = useT();
  if (!list.length) return null;
  return (
    <ul className="ccu-accts t-caption" aria-label={t("session.usageAccountsLabel")}>
      {list.map((a) => (
        <li key={a.key} className={a.current ? "ccu-accts__cur" : undefined} title={a.current ? t("session.usageCurrentAccount", { title: a.title }) : a.title}>
          {a.current && <span className="t-label ccu-accts__now">{t("session.usageNow")}</span>}
          <span className="ccu-accts__name">{a.name}</span>
          {!a.current && <span className="ccu-num">{a.percent === null ? t("session.usageUnknown") : pct(a.percent)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** 목록 한 줄 */
interface Row {
  key: string;
  name: string;
  href?: string;
  pct: number | null;
  fresh: number;
  /** 가는 선 길이 0~1(한도 % 면 100% 눈금, 토큰이면 가장 큰 줄 기준) */
  w: number;
  meta?: string | undefined;
  quiet?: boolean;
  title?: string;
}
type Split = "project" | "session" | "model";
const SPLITS: readonly { id: Split; label: string }[] = [
  { id: "project", get label() { return tr("session.usageSplitProject"); } },
  { id: "session", get label() { return tr("session.usageSplitSession"); } },
  { id: "model", get label() { return tr("session.usageSplitModel"); } },
];
const REST = "(rest)";

type SessionLike = { name: string | null; workspace: string | null; project: string; sessionId: string };
const sessionLabel = (s: SessionLike) => (s.name ? (s.workspace && s.workspace !== s.name ? `${s.workspace} · ${s.name}` : s.name) : `${projectName(s.project)} · ${s.sessionId.slice(0, 8)}`);
/** 세션 줄 아래 작은 글의 프로젝트: 이름에 이미 보이면 빼고 */
const sessionProject = (label: string, project: string) => {
  const p = projectName(project);
  return label === p || label.startsWith(`${p} · `) ? null : p;
};
const metaOf = (...xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(" · ") || undefined;
/** 「세션 3개」 */
const sessionsCount = (n: number) => tr("session.usageSessionsN", { count: n, n: full(n) });

/** 나눠 보기 줄. hasPct 면 한도 % 로 줄 세우고 100% 눈금, 아니면 토큰으로 */
function buildRows(split: Split, tokens: TokenSummary, sub: SubUsageSummary | null, hasPct: boolean): Row[] {
  const tokProject = new Map(tokens.byProject.map((p) => [p.project, p]));
  const projFresh = (name: string) => {
    const t = tokProject.get(name);
    return t ? freshTokens(t) : 0;
  };
  const fresh = (n: number) => (n > 0 ? tr("session.usageFresh", { n: tokenShort(n) }) : null);
  if (split === "project") {
    if (hasPct && sub) {
      const projs = sub.byProject.filter((p) => p.percent > 0);
      const main = projs.filter((p) => p.percent >= 0.05);
      const shown = new Set(main.map((p) => p.project));
      const rest = [
        ...projs.filter((p) => !shown.has(p.project)).map((p) => ({ name: p.project, pct: p.percent })),
        ...tokens.byProject.filter((p) => !projs.some((x) => x.project === p.project) && freshTokens(p) > 0).map((p) => ({ name: p.project, pct: 0 })),
      ];
      const rows: Row[] = main.map((p) => ({
        key: p.project,
        name: projectName(p.project),
        pct: p.percent,
        fresh: projFresh(p.project),
        w: p.percent / 100,
        meta: metaOf(sessionsCount(tokProject.get(p.project)?.sessions ?? p.sessions), fresh(projFresh(p.project))),
      }));
      if (sub.untracked > 0) rows.push({ key: UNTRACKED, name: untrackedName(), pct: sub.untracked, fresh: 0, w: sub.untracked / 100, quiet: true, meta: tr("session.usageUntrackedMeta") });
      rows.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
      if (rest.length) {
        const rp = rest.reduce((a, p) => a + p.pct, 0);
        rows.push({ key: REST, name: tr("session.usageRest", { count: rest.length }), pct: rp, fresh: rest.reduce((a, p) => a + projFresh(p.name), 0), w: rp / 100, quiet: true, meta: rest.map((p) => projectName(p.name)).join(", ") });
      }
      return rows;
    }
    const list = tokens.byProject.filter((p) => freshTokens(p) > 0).sort((a, b) => freshTokens(b) - freshTokens(a));
    const maxF = Math.max(...list.map(freshTokens), 1);
    return list.map((p) => ({
      key: p.project,
      name: projectName(p.project),
      pct: null,
      fresh: freshTokens(p),
      w: freshTokens(p) / maxF,
      meta: sessionsCount(p.sessions),
      title: tr("session.usageProjectTitle", { name: projectName(p.project), fresh: full(freshTokens(p)), total: full(totalTokens(p)), count: p.responses, n: full(p.responses) }),
    }));
  }
  if (split === "session") {
    if (hasPct && sub)
      return sub.topSessions.map((s) => {
        const label = sessionLabel(s);
        return { key: `${s.host}/${s.sessionId}`, name: label, ...(s.name ? { href: sessionHash(s.host, s.sessionId) } : {}), pct: s.percent, fresh: s.fresh, w: s.percent / 100, meta: metaOf(sessionProject(label, s.project), fresh(s.fresh)) };
      });
    const maxF = Math.max(...tokens.topSessions.map(freshTokens), 1);
    return [...tokens.topSessions]
      .sort((a, b) => freshTokens(b) - freshTokens(a))
      .map((s) => {
        const label = sessionLabel(s);
        return { key: `${s.host}/${s.sessionId}`, name: label, ...(s.name ? { href: sessionHash(s.host, s.sessionId) } : {}), pct: null, fresh: freshTokens(s), w: freshTokens(s) / maxF, meta: metaOf(sessionProject(label, s.project)) };
      });
  }
  const subModel = new Map((hasPct && sub ? sub.byModel : []).map((m) => [m.model, m.percent]));
  const freshOf = new Map(tokens.byModel.map((m) => [m.model, freshTokens(m)]));
  const names = [...new Set([...tokens.byModel.filter((m) => freshTokens(m) > 0).map((m) => m.model), ...subModel.keys()])];
  const list = names.map((m) => ({ m, p: subModel.get(m) ?? 0, f: freshOf.get(m) ?? 0 })).sort((a, b) => (hasPct ? b.p - a.p : 0) || b.f - a.f);
  const maxF = Math.max(...list.map((x) => x.f), 1);
  return list.map((x) => ({ key: x.m, name: modelName(x.m), pct: hasPct ? x.p : null, fresh: x.f, w: hasPct ? x.p / 100 : x.f / maxF, meta: hasPct ? metaOf(fresh(x.f)) : undefined, title: x.m }));
}

/** 받은 집계 그리기(서버 렌더 시험이 바로 부른다) */
export function UsageBody({ data, usage, now, split: initialSplit = "project" }: { data: UsageData; usage: UsageStatus | null; now: number; split?: Split }) {
  const t = useT();
  const [split, setSplit] = useState<Split>(initialSplit);
  const { range, tokens } = data;
  const d30 = range === "30d";
  const today = range === "today";
  const sub = data.sub && data.sub.range === range ? data.sub : null;
  // 한도 % 를 줄마다 보이나: 30일은 아니고, 사용률 표본이 한 번도 없으면(나눌 것이 없음) 토큰만
  const hasPct = !d30 && !!sub?.since;
  const rows = buildRows(split, tokens, sub, hasPct);
  const fresh = freshTokens(tokens.totals);
  const sinceIso = sub?.since ?? data.cycleSub?.since ?? null;
  const anyEst = (sub?.byDay ?? []).some((d) => d.est);
  return (
    <>
      {d30 ? <Thirty tokens={tokens} sub={sub} /> : <Hero data={data} sub={sub} usage={usage} now={now} />}

      <Chapter title={t("session.usageWhere")} meta={split === "session" ? t("session.usageTopSessions") : hasPct ? t("session.usageShareOfLimit") : t("session.usageFreshTokens")} className="ccu-ch">
        <div className="ccu-split">
          <LensRail label={t("session.usageSplitBy")} items={SPLITS} value={split} onChange={setSplit} />
        </div>
        {rows.length === 0 ? (
          <EmptyLine sentence={t("session.usageNoRecords")} sub={t("session.usageNoRecordsSub")} />
        ) : (
          <ul className="ccu-rows">
            {rows.map((r) => (
              <UsageRow key={r.key} row={r} />
            ))}
          </ul>
        )}
      </Chapter>

      <Days data={data} now={now} />

      <Chapter title={t("session.usageTokens")} meta={RANGE_LABEL[range]} className="ccu-ch">
        <dl className="ccu-kv">
          <div className="ccu-kv__lead">
            <dt className="t-body">{t("session.usageFreshLabel")}</dt>
            <dd className="ccu-kv__big">{tokenShort(fresh)}</dd>
          </div>
          {(
            [
              [t("session.usageInput"), tokenShort(tokens.totals.input)],
              [t("session.usageCacheWrite"), tokenShort(tokens.totals.cacheWrite)],
              [t("session.usageOutput"), tokenShort(tokens.totals.output)],
              [t("session.usageCacheRead"), tokenShort(tokens.totals.cacheRead)],
              [t("session.usageResponses"), t("session.usageCountN", { count: tokens.totals.responses, n: full(tokens.totals.responses) })],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="ccu-kv__row">
              <dt>{k}</dt>
              <dd className="ccu-num">{v}</dd>
            </div>
          ))}
        </dl>
        <HowNote hasPct={hasPct} lines={howLines(tokens, sub, hasPct, anyEst, sinceIso)} />
      </Chapter>
    </>
  );
}

/** 「어떻게 셈하나」를 눌렀을 때 펼치는 줄(순수 — 시험이 본다) */
export function howLines(tokens: TokenSummary, sub: SubUsageSummary | null, hasPct: boolean, anyEst: boolean, sinceIso: string | null): string[] {
  const out: string[] = [];
  if (hasPct) {
    out.push(tr("session.usageHowWeight"));
    if (anyEst && sinceIso) out.push(tr("session.usageHowSince", { since: mdhm(sinceIso) }));
    if ((sub?.untracked ?? 0) > 0) out.push(tr("session.usageHowUntracked"));
    out.push(tr("session.usageHowSwitch"));
  }
  out.push(tr("session.usageHowFresh"));
  out.push(tr("session.usageHowOneShot"));
  if (tokens.hosts.length > 0)
    out.push(tr("session.usageHowLast", { list: tokens.hosts.map((h) => `${h.host} ${mdhm(h.lastAt)}`).join(", ") }));
  return out;
}

/** 맨 아래 안내: caption 두 문장 + 「어떻게 셈하나」(누르면 나머지 줄) */
function HowNote({ hasPct, lines }: { hasPct: boolean; lines: string[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="ccu-how">
      <p className="t-caption ccu-note">
        {hasPct ? t("session.usageNoteEst") : t("session.usageNoteTokens")}
      </p>
      <WordLinks className="ccu-how__link" items={[{ label: open ? t("session.usageCollapse") : t("session.usageHow"), onClick: () => setOpen((o) => !o) }]} />
      {open && (
        <ul className="ccu-how__lines">
          {lines.map((l) => (
            <li key={l} className="t-caption">
              {l}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 주인공: 큰 % + 남은 몫 + 진척 선 + 초기화·5시간 한 줄 */
function Hero({ data, sub, usage, now }: { data: UsageData; sub: SubUsageSummary | null; usage: UsageStatus | null; now: number }) {
  const t = useT();
  const today = data.range === "today";
  const subAcct = sub?.accounts.find((a) => a.account === sub.account) ?? null;
  const headline = usage?.sevenDay?.percent ?? subAcct?.percent ?? null;
  const resetsAt = usage?.sevenDay?.resetsAt ?? subAcct?.resetsAt ?? null;
  const five = !usage?.noFiveHour && usage?.fiveHour ? usage.fiveHour : null;
  const fiveUntil = five?.resetsAt ? untilText(five.resetsAt, now) : null;
  const left = resetsAt ? untilText(resetsAt, now) : null;
  const todayPct = today ? (sub?.total ?? 0) : null;
  const big = today ? pct(todayPct ?? 0) : headline === null ? "—" : pct(headline);
  const m = /^([\d.]+)%$/.exec(big);
  const projs = (sub?.since ? sub.byProject : []).filter((p) => p.percent > 0);
  const parts = [
    ...(todayPct !== null && headline !== null && headline - todayPct > 0 ? [t("session.usageUntilYesterday", { pct: pct(headline - todayPct) })] : []),
    ...projs.map((p) => `${projectName(p.project)} ${pct(p.percent)}`),
    ...(sub?.since && sub.untracked > 0 ? [`${untrackedName()} ${pct(sub.untracked)}`] : []),
  ];
  const label = t("session.usageMeterLabel", {
    used: headline === null ? t("session.usageUnknown") : t("session.usageUsedPct", { pct: pct(headline) }),
    rest: parts.length ? ` — ${parts.join(", ")}` : !sub?.since && headline !== null ? t("session.usageNoSplit") : "",
  });
  return (
    <section className="ccu-hero" aria-label={t("session.usageHeroLabel")}>
      <p className="t-label ccu-hero__eyebrow">{today ? t("session.usageHeroToday") : t("session.usageHeroWeek")}</p>
      <div className="ccu-hero__row">
        {m ? <Numeral value={m[1]!} unit="%" label={big} /> : <span className="t-numeral-xl ccu-hero__plain">{big}</span>}
        {headline !== null && (
          <p className={`ccu-hero__left${headline >= WARN ? " t-seal" : ""}`}>
            <span className="ccu-num">{Math.max(0, Math.round(100 - headline))}%</span>{t("session.usageLeftSuffix")}
          </p>
        )}
      </div>
      <Meter value={headline} today={todayPct} label={label} />
      {todayPct !== null && headline !== null && (
        <p className="t-caption ccu-hero__share">
          {t("session.usageShareA", { pct: pct(headline) })}<span className="ccu-hero__share-today">{t("session.usageShareToday", { pct: pct(todayPct) })}</span>{t("session.usageShareB")}
        </p>
      )}
      <div className="ccu-hero__lines">
        {resetsAt && left && (
          <p className="t-body ccu-hero__reset">
            {t("session.usageResetAt", { when: resetClock(resetsAt, now) ?? "" })}<span className="ccu-hero__until">{t("session.usageResetLeft", { left })}</span>
          </p>
        )}
        {five && (
          <p className="t-caption ccu-hero__five">
            {t("session.usageFiveHour")}<span className={`ccu-num${five.percent >= WARN ? " t-seal" : ""}`}>{pct(five.percent)}</span>
            {five.resetsAt && fiveUntil && t("session.usageFiveReset", { when: resetClock(five.resetsAt, now) ?? "", left: fiveUntil })}
          </p>
        )}
        {!sub?.since && headline !== null && <p className="t-caption ccu-hero__five">{t("session.usageNoProjectSplit")}</p>}
        {(sub?.fallback || data.tokens.fallback) && <p className="t-caption ccu-hero__five">{t("session.usageFallback")}</p>}
      </div>
    </section>
  );
}

/**
 * 진척 선: 폭 전체 1px 괘선 위에 쓴 만큼 2px 먹(오늘 보기면 어제까지는 ink-3, 오늘 몫이 먹).
 * 80 경고 눈금은 선 위 인주 점, 아래 caption 눈금 0 · 80 · 100.
 */
function Meter({ value, today, label }: { value: number | null; today: number | null; label: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  const t = today === null ? null : Math.max(0, Math.min(v, today));
  const past = t === null ? v : v - t;
  return (
    <div className="ccu-meter" role="img" aria-label={label}>
      <svg className="ccu-meter__svg" viewBox="0 0 100 6" preserveAspectRatio="none" height="6" aria-hidden="true">
        <rect className="ccu-meter__track" x="0" y="2.5" width="100" height="1" />
        {past > 0 && <rect className={t === null ? "ccu-meter__fill" : "ccu-meter__past"} x="0" y="2" width={past} height="2" />}
        {t !== null && t > 0 && <rect className="ccu-meter__fill" x={past} y="2" width={t} height="2" />}
      </svg>
      <span className="ccu-meter__warn" aria-hidden="true" />
      <span className="ccu-meter__scale t-caption" aria-hidden="true">
        <span className="ccu-meter__s0">0</span>
        <span className="ccu-meter__s80">{tr("session.usageWarn80")}</span>
        <span className="ccu-meter__s100">100</span>
      </span>
    </div>
  );
}

/** 가는 선(줄 맨 아래 — 줄 사이 괘선을 겸한다): 1px 괘선 위 2px 먹, w 0~1 */
function Line({ w, quiet }: { w: number; quiet?: boolean | undefined }) {
  const x = Math.max(0, Math.min(1, w)) * 100;
  return (
    <svg className="ccu-line" viewBox="0 0 100 4" preserveAspectRatio="none" height="4" aria-hidden="true">
      <rect className="ccu-line__track" x="0" y="1.5" width="100" height="1" />
      {x > 0 && <rect className={quiet ? "ccu-line__fill ccu-line__fill--quiet" : "ccu-line__fill"} x="0" y="1" width={Math.max(0.6, x)} height="2" />}
    </svg>
  );
}

function UsageRow({ row: r }: { row: Row }) {
  const name = <span className={`ccu-row__name t-body-strong${r.quiet ? " ccu-row__name--quiet" : ""}`}>{r.name}</span>;
  return (
    <li className="ccu-row" title={r.title}>
      <div className="ccu-row__top">
        {r.href ? (
          <a className="ccu-row__link" href={r.href}>
            {name}
          </a>
        ) : (
          name
        )}
        <span className="ccu-row__num">{r.pct === null ? (r.fresh > 0 ? tokenShort(r.fresh) : "—") : pct(r.pct)}</span>
      </div>
      {r.meta && <p className="t-caption ccu-row__meta">{r.meta}</p>}
      <Line w={r.w} quiet={r.quiet} />
    </li>
  );
}

/** 30일: 큰 토큰 수 + 주기마다 한 줄(끝 % 와 그 % 의 선, 표본 전 주기는 「% 기록 없음」) */
function Thirty({ tokens, sub }: { tokens: TokenSummary; sub: SubUsageSummary | null }) {
  const t = useT();
  const cycles = sub?.cycles ?? [];
  return (
    <section className="ccu-hero" aria-label={t("session.usageThirtyLabel")}>
      <p className="t-label ccu-hero__eyebrow">{t("session.usageThirtyEyebrow")}</p>
      <div className="ccu-hero__row">
        <Numeral value={tokenShort(freshTokens(tokens.totals))} />
      </div>
      {cycles.length > 0 && (
        <>
          <ul className="ccu-rows ccu-cycles" aria-label={t("session.usageCyclesLabel")}>
            {cycles.map((c) => (
              <li key={c.start} className={`ccu-row${c.current ? " ccu-row--cur" : ""}`}>
                <div className="ccu-row__top">
                  <span className="ccu-row__name t-body-strong">
                    {md(c.start)} – {md(c.end)}
                    {c.current && <span className="t-label ccu-row__now">{t("session.usageThisCycle")}</span>}
                  </span>
                  {c.percent === null ? <span className="t-caption ccu-row__none">{t("session.usageNoPct")}</span> : <span className={`ccu-row__num${c.percent >= WARN ? " t-seal" : ""}`}>{pct(c.percent)}</span>}
                </div>
                <p className="t-caption ccu-row__meta">{t("session.usageFresh", { n: tokenShort(c.fresh) })}</p>
                <Line w={(c.percent ?? 0) / 100} />
              </li>
            ))}
          </ul>
          <p className="t-caption ccu-note">
            {t("session.usageThirtyNote")}
            {sub?.since && t("session.usageThirtySince", { since: md(sub.since) })}
          </p>
        </>
      )}
    </section>
  );
}

/** 칸 폭(px)을 잰다 — SVG 를 1:1 로 그려 글자가 늘어나지 않게. 서버 렌더·첫 그리기는 initial */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((es) => {
      const x = Math.round(es[0]?.contentRect.width ?? 0);
      if (x > 0) setW(x);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** 날마다 그릴 값(순수 — 시험이 본다): 값이 하나도 없거나 이틀이 안 되면 null(그리지 않는다) */
export function dayBars(data: UsageData): { usePct: boolean; days: { date: string; fresh: number; pct: number }[] } | null {
  const d30 = data.range === "30d";
  const tok = d30 || data.range === "cycle" ? data.tokens : (data.cycleTokens ?? data.tokens);
  const sub = d30 ? null : data.range === "cycle" ? data.sub : (data.cycleSub ?? data.sub);
  const subDays = new Map((sub?.since ? sub.byDay : []).map((d) => [d.date, d.percent]));
  const usePct = !d30 && [...subDays.values()].some((v) => v > 0);
  const days = tok.byDay.map((d) => ({ date: d.date, fresh: freshTokens(d), pct: subDays.get(d.date) ?? 0 }));
  if (days.length < 2 || !days.some((d) => (usePct ? d.pct : d.fresh) > 0)) return null;
  return { usePct, days };
}

/** 날마다: 먹 막대(오늘만 인주). 이번 주기·오늘은 위에 그날 한도 %, 아래 요일·토큰. 30일은 토큰 막대만 */
function Days({ data, now }: { data: UsageData; now: number }) {
  const t = useT();
  const [ref, w] = useWidth(342);
  const bars = dayBars(data);
  const d30 = data.range === "30d";
  const tok = d30 || data.range === "cycle" ? data.tokens : (data.cycleTokens ?? data.tokens);
  const sub = d30 ? null : data.range === "cycle" ? data.sub : (data.cycleSub ?? data.sub);
  const todayDate = tok.to;
  const meta = bars?.usePct ? t("session.usageDaysMetaPct") : t("session.usageFreshTokens");
  if (!bars)
    return (
      <Chapter title={t("session.usageDays")} className="ccu-ch">
        <p className="t-body ccu-quiet">{t("session.usageDaysEmpty")}</p>
      </Chapter>
    );
  const { usePct, days } = bars;
  const n = days.length;
  const colW = w / n;
  const bw = Math.max(2, Math.min(d30 ? 6 : 14, colW * 0.4));
  const top = usePct ? 22 : 4;
  const barH = usePct ? 88 : 96;
  const H = top + barH + (usePct ? 42 : 0);
  const max = Math.max(...days.map((d) => (usePct ? d.pct : d.fresh)), usePct ? 0.0001 : 1);
  const start = sub?.start ?? tok.start ?? null;
  const reset = sub?.accounts.find((a) => a.account === sub.account)?.resetsAt ?? null;
  return (
    <Chapter title={t("session.usageDays")} meta={meta} className="ccu-ch">
      <div className="ccu-days" ref={ref}>
        <svg className="ccu-days__svg" viewBox={`0 0 ${w} ${H}`} height={H} role="img" aria-label={usePct ? t("session.usageDaysCaptionPct") : t("session.usageDaysBars")}>
          <line className="ccu-days__base" x1="0" x2={w} y1={top + barH + 0.5} y2={top + barH + 0.5} />
          {days.map((d, i) => {
            const v = usePct ? d.pct : d.fresh;
            const h = v > 0 ? Math.max(2, (v / max) * barH) : 0;
            const cx = i * colW + colW / 2;
            const isToday = d.date === todayDate;
            return (
              <g key={d.date} className={`ccu-days__col${isToday ? " ccu-days__col--today" : ""}`}>
                <title>{`${dayLabel(d.date)}${usePct ? ` ${pct(d.pct)}` : ""}, ${t("session.usageFresh", { n: full(d.fresh) })}`}</title>
                {h > 0 && <rect className="ccu-days__bar" x={cx - bw / 2} y={top + barH - h} width={bw} height={h} />}
                {usePct && (
                  <>
                    {d.pct > 0 && (
                      <text className="ccu-days__pct" x={cx} y={top + barH - h - 7} textAnchor="middle">
                        {pct(d.pct)}
                      </text>
                    )}
                    <text className="ccu-days__wd" x={cx} y={top + barH + 18} textAnchor="middle">
                      {wd(new Date(`${d.date}T00:00:00Z`).getUTCDay())}
                    </text>
                    <text className="ccu-days__tok" x={cx} y={top + barH + 36} textAnchor="middle">
                      {tokenShort(d.fresh)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
        <p className="ccu-days__axis t-caption" aria-hidden="true">
          {usePct && start ? (
            <>
              <span>{t("session.usageAxisStart", { when: mdhm(start) })}</span>
              {reset && Date.parse(reset) > now && <span>{t("session.usageAxisReset", { when: mdhm(reset) })}</span>}
            </>
          ) : (
            <>
              <span>{dayLabel(days[0]!.date)}</span>
              <span>{dayLabel(days.at(-1)!.date)}</span>
            </>
          )}
        </p>
        <table className="visually-hidden">
          <caption>{usePct ? t("session.usageDaysCaptionPct") : t("session.usageDaysCaption")}</caption>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <th scope="row">{d.date}</th>
                {usePct && <td>{pct(d.pct)}</td>}
                <td>{d.fresh}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Chapter>
  );
}
