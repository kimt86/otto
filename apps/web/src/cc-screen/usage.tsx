// Claude Code 메뉴 「사용량」 칸 #/workshop/usage(모모 #/cc/usage — 2026-10-31 「세션 토큰량 쓰는 걸 추적 + 앱에서 보게」 — research/2026-10-31-토큰-추적/기준.md).
// 2026-11-18: 시안 A 「한도 띠」(research/2026-11-18-사용량-리디자인/a.html)로 구독 사용량 칸과 토큰 칸을 한 장으로 합침.
//   계정 줄(지금 계정 크게, 다른 계정은 오른쪽 위에 이름 + %) → 기간(이번 주기·오늘·30일) → 큰 % + 「N% 남음」 →
//   0–100% 띠 하나를 프로젝트 몫으로 나눔(80 경고 눈금) → 초기화 한 줄 → 5시간 한 줄(5시간 한도가 없는 계정이면 안 보임) →
//   목록 하나(프로젝트·세션·모델 탭, 줄마다 한도 % 와 새로 처리 토큰) → 날마다(% 위, 토큰 아래) → 토큰 내역 → 추정 안내 한 문단.
//   30일은 토큰만(줄마다 % 없음) + 7일 주기마다 끝 % 한 줄(표본 전 주기는 「% 기록 없음」).
//   숫자는 GET /api/cc/tokens · /api/cc/sub-usage · /api/usage 그대로. 크기는 SVG 속성(CSP: style 속성 안 씀) — 띠·날마다는 칸 폭을 재서 그린다.
import { useEffect, useId, useRef, useState } from "react";
import { freshTokens, totalTokens, type SubUsageSummary, type TokenRange, type TokenSummary } from "@otto/shared/cc-tokens";
import { api, AuthError, NotFoundError, type UsageStatus } from "../api.ts";
import { sessionHash } from "../nav.ts";
import { Empty, Skeleton } from "../ui/index.ts";
import { WordLinks } from "../design/index.ts";
import "../projects/workshop.css";
import { resetClock, untilText } from "../usage.ts";
import "./usage.css";

/** 화면 기간: 이번 주기(지금 7일 창 시작부터)·오늘·30일 */
export const USAGE_RANGES = ["cycle", "today", "30d"] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];
const RANGE_LABEL: Record<UsageRange, string> = { cycle: "이번 주기", today: "오늘", "30d": "30일" };
const RANGE_KEY = "otto.ccUsageRange";
const UNTRACKED = "기록 없는 사용";
/** 띠에 이름을 따로 그리는 프로젝트 수(나머지는 「그 밖」) */
const BAND_TOP = 5;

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
  if (n < 0.05) return "0.1% 미만";
  return `${n >= 10 ? n.toFixed(0) : n.toFixed(1)}%`;
}
const full = (n: number) => n.toLocaleString("ko-KR");
const WD = "일월화수목금토";
/** "10-31" → "10/31(금)" */
const dayLabel = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()}(${WD[t.getUTCDay()]})`;
};
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000);
/** "11/18" (KST) */
const md = (iso: string) => {
  const k = kst(iso);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
};
/** "11/18(수) 23:00" (KST) */
const mdhm = (iso: string) => {
  const k = kst(iso);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}(${WD[k.getUTCDay()]}) ${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
};
const modelName = (m: string) => m.replace(/^claude-/, "");
const accountName = (email: string) => email.split("@")[0] || email;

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
  const [range, setRange] = useState<UsageRange>(storedRange);
  const [data, setData] = useState<UsageData | null>(null);
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [old, setOld] = useState(false);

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
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => {
      alive = false;
      clearInterval(t);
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

  if (old)
    return (
      <div className="ccu">
        <Empty icon="info" title="OTTO 서버가 아직 옛 버전입니다">
          서버를 새로 올리면 사용량이 여기에 보입니다.
        </Empty>
      </div>
    );

  return (
    <div className="ccu">
      <div className="ccu__column">
        <header className="ws-sessions__head ccu-head">
          <h1 className="t-display ws-sessions__title">사용량</h1>
          <Accounts usage={usage} sub={data?.sub ?? null} />
        </header>
        {/* 기간은 낱말 토글(켜진 것 ink + 인주 점) — 알약 세그먼트 없음 */}
        <WordLinks className="ccu-range" items={USAGE_RANGES.map((r) => ({ label: RANGE_LABEL[r], current: r === range, dot: r === range, onClick: () => pick(r) }))} />
        {failed && <p className="t-caption ccu__fail">사용량을 아직 못 읽었어요 · {failed}</p>}
        {!data || data.range !== range ? <div className="ws-sessions__wait" aria-busy="true" aria-label="사용량을 읽는 중" /> : <UsageBody data={data} usage={usage} now={now ?? Date.now()} />}
      </div>
    </div>
  );
}

/** 계정 줄: 지금 계정(점 + 이름 + 7일 %) 크게, 다른 계정은 이름 + % 작게 */
export function Accounts({ usage, sub }: { usage: UsageStatus | null; sub: SubUsageSummary | null }) {
  const list = usage?.accounts?.length
    ? [...usage.accounts]
        .sort((a, b) => Number(b.current) - Number(a.current))
        .map((a) => ({ key: a.id, name: accountName(a.email), title: a.email, current: a.current, percent: a.sevenDay?.percent ?? null }))
    : sub?.account
      ? [{ key: sub.account, name: sub.account, title: sub.account, current: true, percent: usage?.sevenDay?.percent ?? sub.accounts.find((a) => a.account === sub.account)?.percent ?? null }]
      : [];
  if (!list.length) return null;
  return (
    <ul className="ccu-accts" aria-label="Claude 계정 7일 사용률">
      {list.map((a) => (
        <li key={a.key} className={a.current ? "ccu-accts__cur" : undefined} title={a.current ? `${a.title} — 지금 계정` : a.title}>
          {a.name} <span className="num">{a.percent === null ? "확인 안 됨" : pct(a.percent)}</span>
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
  side?: string;
  pct: number | null;
  fresh: number;
  /** 막대 길이 0~1 */
  w: number;
  meta?: string | undefined;
  /** 띠와 같은 색 칸(프로젝트 탭) */
  tone?: number | "untracked";
  title?: string;
}
type Split = "project" | "session" | "model";
const SPLIT_LABEL: Record<Split, string> = { project: "프로젝트", session: "세션", model: "모델" };
const REST = "(rest)";

type SessionLike = { name: string | null; workspace: string | null; project: string; sessionId: string };
/** 세션 줄 아래 작은 글: 이름에 이미 프로젝트가 보이면 빼고 */
const sessionMeta = (label: string, project: string) => (label === project || label.startsWith(`${project} · `) ? undefined : project);
const sessionLabel = (s: SessionLike) => (s.name ? (s.workspace && s.workspace !== s.name ? `${s.workspace} · ${s.name}` : s.name) : `${s.project} · ${s.sessionId.slice(0, 8)}`);

/** 탭마다 목록 줄. hasPct 면 한도 % 로 줄 세우고 막대, 아니면 토큰으로 */
function buildRows(split: Split, tokens: TokenSummary, sub: SubUsageSummary | null, hasPct: boolean): Row[] {
  const tokProject = new Map(tokens.byProject.map((p) => [p.project, p]));
  const projFresh = (name: string) => {
    const t = tokProject.get(name);
    return t ? freshTokens(t) : 0;
  };
  if (split === "project") {
    if (hasPct && sub) {
      const projs = sub.byProject.filter((p) => p.percent > 0);
      const main = projs.filter((p) => p.percent >= 0.05);
      const shown = new Set(main.map((p) => p.project));
      const rest = [
        ...projs.filter((p) => !shown.has(p.project)).map((p) => ({ name: p.project, pct: p.percent })),
        ...tokens.byProject.filter((p) => !projs.some((x) => x.project === p.project) && freshTokens(p) > 0).map((p) => ({ name: p.project, pct: 0 })),
      ];
      const maxP = Math.max(...main.map((p) => p.percent), sub.untracked, 0.0001);
      const rows: Row[] = main.map((p, i) => ({
        key: p.project,
        name: p.project,
        side: `세션 ${full(tokProject.get(p.project)?.sessions ?? p.sessions)}개`,
        pct: p.percent,
        fresh: projFresh(p.project),
        w: p.percent / maxP,
        tone: Math.min(i, BAND_TOP),
      }));
      if (sub.untracked > 0) rows.push({ key: UNTRACKED, name: UNTRACKED, pct: sub.untracked, fresh: 0, w: sub.untracked / maxP, tone: "untracked", meta: "토큰 기록이 없는 사이에 오른 몫(다른 기기·claude.ai 등)" });
      rows.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
      if (rest.length) {
        const rp = rest.reduce((a, p) => a + p.pct, 0);
        rows.push({ key: REST, name: `그 밖 ${rest.length}개`, pct: rp, fresh: rest.reduce((a, p) => a + projFresh(p.name), 0), w: rp / maxP, meta: rest.map((p) => p.name).join(", ") });
      }
      return rows;
    }
    const list = tokens.byProject.filter((p) => freshTokens(p) > 0).sort((a, b) => freshTokens(b) - freshTokens(a));
    const maxF = Math.max(...list.map(freshTokens), 1);
    return list.map((p) => ({
      key: p.project,
      name: p.project,
      side: `세션 ${full(p.sessions)}개`,
      pct: null,
      fresh: freshTokens(p),
      w: freshTokens(p) / maxF,
      title: `${p.project}: 새로 처리 ${full(freshTokens(p))}, 합계 ${full(totalTokens(p))}, 응답 ${full(p.responses)}개`,
    }));
  }
  if (split === "session") {
    if (hasPct && sub) {
      const maxP = Math.max(...sub.topSessions.map((s) => s.percent), 0.0001);
      return sub.topSessions.map((s) => ({ key: `${s.host}/${s.sessionId}`, name: sessionLabel(s), ...(s.name ? { href: sessionHash(s.host, s.sessionId) } : {}), pct: s.percent, fresh: s.fresh, w: s.percent / maxP, meta: sessionMeta(sessionLabel(s), s.project) }));
    }
    const maxF = Math.max(...tokens.topSessions.map(freshTokens), 1);
    return [...tokens.topSessions].sort((a, b) => freshTokens(b) - freshTokens(a)).map((s) => ({ key: `${s.host}/${s.sessionId}`, name: sessionLabel(s), ...(s.name ? { href: sessionHash(s.host, s.sessionId) } : {}), pct: null, fresh: freshTokens(s), w: freshTokens(s) / maxF, meta: sessionMeta(sessionLabel(s), s.project) }));
  }
  const subModel = new Map((hasPct && sub ? sub.byModel : []).map((m) => [m.model, m.percent]));
  const freshOf = new Map(tokens.byModel.map((m) => [m.model, freshTokens(m)]));
  const names = [...new Set([...tokens.byModel.filter((m) => freshTokens(m) > 0).map((m) => m.model), ...subModel.keys()])];
  const list = names.map((m) => ({ m, p: subModel.get(m) ?? 0, f: freshOf.get(m) ?? 0 })).sort((a, b) => (hasPct ? b.p - a.p : 0) || b.f - a.f);
  const maxV = Math.max(...list.map((x) => (hasPct ? x.p : x.f)), hasPct ? 0.0001 : 1);
  return list.map((x) => ({ key: x.m, name: modelName(x.m), pct: hasPct ? x.p : null, fresh: x.f, w: (hasPct ? x.p : x.f) / maxV, title: x.m }));
}

/** 받은 집계 그리기(서버 렌더 시험이 바로 부른다) */
export function UsageBody({ data, usage, now, split: initialSplit = "project" }: { data: UsageData; usage: UsageStatus | null; now: number; split?: Split }) {
  const [split, setSplit] = useState<Split>(initialSplit);
  const { range, tokens } = data;
  const d30 = range === "30d";
  const today = range === "today";
  const sub = data.sub && data.sub.range === range ? data.sub : null;
  // 한도 % 를 줄마다 보이나: 30일은 아니고, 사용률 표본이 한 번도 없으면(나눌 것이 없음) 토큰만
  const hasPct = !d30 && !!sub?.since;
  const subAcct = sub?.accounts.find((a) => a.account === sub.account) ?? null;
  const headline = usage?.sevenDay?.percent ?? subAcct?.percent ?? null;
  const resetsAt = usage?.sevenDay?.resetsAt ?? subAcct?.resetsAt ?? null;
  const rows = buildRows(split, tokens, sub, hasPct);
  const fresh = freshTokens(tokens.totals);
  const sinceIso = sub?.since ?? data.cycleSub?.since ?? null;
  const anyEst = (sub?.byDay ?? []).some((d) => d.est);
  const five = !usage?.noFiveHour && usage?.fiveHour ? usage.fiveHour : null;
  const fiveUntil = five?.resetsAt ? untilText(five.resetsAt, now) : null;
  const left = resetsAt ? untilText(resetsAt, now) : null;
  return (
    <>
      <section className="ccu-hero" aria-label="한도 사용률">
        {d30 ? (
          <Thirty tokens={tokens} sub={sub} />
        ) : (
          <>
            <div className="ccu-hero__row">
              <span className="ccu-big num">{today ? pct(sub?.total ?? 0) : headline === null ? "—" : pct(headline)}</span>
              <span className="ccu-hero__of">
                {today ? (
                  <>
                    오늘 쓴 몫 <span className="ccu-tag">추정</span>
                  </>
                ) : (
                  "7일 한도에서 씀"
                )}
              </span>
              {headline !== null && <span className={`ccu-hero__left num${headline >= 80 ? " ccu-warn" : ""}`}>{Math.max(0, Math.round(100 - headline))}% 남음</span>}
            </div>
            <Band projs={(sub?.byProject ?? []).filter((p) => p.percent > 0)} untracked={sub?.untracked ?? 0} headline={headline} today={today ? (sub?.total ?? 0) : null} hasSub={!!sub?.since} />
            <div className="ccu-hero__lines">
              {resetsAt && left && (
                <p className="ccu-hero__reset">
                  {resetClock(resetsAt, now)}에 0%로 돌아갑니다. {left} 남았습니다.
                </p>
              )}
              {five && (
                <p className="ccu-hero__five">
                  5시간 한도 <b className={`num${five.percent >= 80 ? " ccu-warn" : ""}`}>{pct(five.percent)}</b>
                  {five.resetsAt && fiveUntil && `, ${resetClock(five.resetsAt, now)}에 풀립니다(${fiveUntil} 남음)`}
                </p>
              )}
              {(sub?.fallback || tokens.fallback) && <p className="ccu-hero__five">사용률 기록이 아직 없어 이번 주기 대신 최근 7일로 셉니다.</p>}
            </div>
          </>
        )}
      </section>

      <div className="ccu-grid">
        <section className="ccu-list" aria-label="나눠 보기">
          <div className="ccu-tabs" role="group" aria-label="나누기">
            {(Object.keys(SPLIT_LABEL) as Split[]).map((k) => (
              <button key={k} type="button" aria-pressed={split === k} onClick={() => setSplit(k)}>
                {SPLIT_LABEL[k]}
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="ccu-note ccu-list__empty">이 기간엔 기록이 없습니다. Claude Code 세션이 응답하면 1분 안에 여기에 쌓입니다.</p>
          ) : (
            <>
              <div className={`ccu-rowhead${hasPct ? "" : " ccu-rowhead--tok"}`}>
                <span>{split === "session" ? "많이 쓴 세션 10개" : SPLIT_LABEL[split]}</span>
                {hasPct && <span>한도 %</span>}
                <span>새로 처리</span>
              </div>
              <ul className="ccu-rows">
                {rows.map((r) => (
                  <UsageRow key={r.key} row={r} hasPct={hasPct} />
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="ccu-side">
          <Days data={data} now={now} />
          <section className="ccu-sec" aria-labelledby="ccu-kv">
            <h3 className="ccu-sec__h" id="ccu-kv">
              토큰 내역 <span className="ccu-sec__note">{RANGE_LABEL[range]}</span>
            </h3>
            <dl className="ccu-kv">
              <dt>입력</dt>
              <dd className="num">{tokenShort(tokens.totals.input)}</dd>
              <dt>캐시 쓰기</dt>
              <dd className="num">{tokenShort(tokens.totals.cacheWrite)}</dd>
              <dt>출력</dt>
              <dd className="num">{tokenShort(tokens.totals.output)}</dd>
              <dt className="ccu-kv__sum">새로 처리</dt>
              <dd className="num ccu-kv__sum">{tokenShort(fresh)}</dd>
              <dt>캐시 읽기</dt>
              <dd className="num">{tokenShort(tokens.totals.cacheRead)}</dd>
              <dt>응답</dt>
              <dd className="num">{full(tokens.totals.responses)}개</dd>
            </dl>
          </section>
          <p className="ccu-note">
            {hasPct && (
              <>
                <b>프로젝트·세션·날·모델의 %는 추정입니다.</b> 계정 사용률이 오른 만큼을 그 사이 토큰 기록에 나눴습니다(모델 단가 × 토큰으로 무게를 줌). 구독 한도가 실제로 세는 방식은 공개돼 있지 않습니다.
                {anyEst && sinceIso && ` 사용률은 ${mdhm(sinceIso)}부터 쌓기 시작해, 그 전에 오른 몫은 그 주기 토큰 기록에 한 번에 나눈 값입니다.`}
                {(sub?.untracked ?? 0) > 0 && " 「기록 없는 사용」은 토큰 기록이 없는 사이에 오른 몫(다른 기기·claude.ai 등)입니다."} 계정을 바꾼 무렵은 두 계정의 토큰이 섞일 수 있습니다.{" "}
              </>
            )}
            새로 처리 = 입력 + 캐시 쓰기 + 출력. 캐시 읽기는 긴 대화에서 앞 맥락을 다시 읽는 양이라 따로 셉니다. 기록을 남기지 않는 실행(claude -p --no-session-persistence)은 세지 못합니다.
            {tokens.hosts.length > 0 &&
              ` 마지막 기록: ${tokens.hosts.map((h) => `${h.host} ${new Date(h.lastAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}`).join(", ")}.`}
          </p>
        </div>
      </div>
    </>
  );
}

function UsageRow({ row: r, hasPct }: { row: Row; hasPct: boolean }) {
  const name = (
    <span className="ccu-row__name">
      {r.tone !== undefined && <i className={`ccu-sw ccu-sw--${r.tone}`} aria-hidden="true" />}
      <span className="ccu-row__label">{r.name}</span>
      {r.side && <small>{r.side}</small>}
    </span>
  );
  return (
    <li className={`ccu-row${hasPct ? "" : " ccu-row--tok"}`} title={r.title}>
      {r.href ? (
        <a className="ccu-row__link" href={r.href}>
          {name}
        </a>
      ) : (
        name
      )}
      {hasPct && <span className="ccu-row__pct num">{r.pct === null ? "" : pct(r.pct)}</span>}
      <span className="ccu-row__tok num">{r.fresh > 0 ? tokenShort(r.fresh) : "—"}</span>
      <svg className="ccu-row__bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
        <rect className="ccu-row__track" x="0" y="0" width="100" height="6" rx="3" />
        {r.w > 0 && <rect className={`ccu-row__fill${r.tone === "untracked" ? " ccu-row__fill--untracked" : ""}`} x="0" y="0" width={Math.max(0.8, Math.min(1, r.w) * 100)} height="6" rx="3" />}
      </svg>
      {r.meta && <span className="ccu-row__meta">{r.meta}</span>}
    </li>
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
const svgId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

/** 글자 폭 어림(한글·넓은 글자 1em, 그 밖 0.6em)으로 maxPx 안에 자르기 */
export function fit(s: string, maxPx: number, fs: number): string {
  const cw = (ch: string) => (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6) * fs;
  if ([...s].reduce((a, ch) => a + cw(ch), 0) <= maxPx) return s;
  // 자르면 「…」 자리(0.8em)를 남긴다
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

/** 0–100% 띠 하나: 오늘이면 앞에 「어제까지」, 프로젝트 몫(위 다섯 + 그 밖), 기록 없는 사용(빗금), 80 경고 눈금 */
function Band({ projs, untracked, headline, today, hasSub }: { projs: { project: string; percent: number }[]; untracked: number; headline: number | null; today: number | null; hasSub: boolean }) {
  const [ref, w] = useWidth(640);
  const uid = svgId(useId());
  const wide = w >= 600;
  const H = wide ? 76 : 60;
  const fsName = wide ? 13 : 11.5;
  const fsPct = wide ? 18 : 15;
  type Seg = { key: string; label: string; pct: number; cls: string; light: boolean };
  const segs: Seg[] = [];
  if (today !== null && headline !== null && headline - today > 0) segs.push({ key: "past", label: "어제까지", pct: headline - today, cls: "ccu-band__past", light: false });
  if (hasSub) {
    projs.slice(0, BAND_TOP).forEach((p, i) => segs.push({ key: p.project, label: p.project, pct: p.percent, cls: `ccu-sw--${i}`, light: i < 3 }));
    const rest = projs.slice(BAND_TOP);
    const rp = rest.reduce((a, p) => a + p.percent, 0);
    if (rp > 0) segs.push({ key: REST, label: `그 밖 ${rest.length}개`, pct: rp, cls: `ccu-sw--${BAND_TOP}`, light: false });
    if (untracked > 0) segs.push({ key: UNTRACKED, label: UNTRACKED, pct: untracked, cls: "ccu-band__untracked", light: false });
  } else if (headline !== null && today === null) segs.push({ key: "all", label: "나눈 기록 없음", pct: headline, cls: "ccu-band__past", light: false });
  const gap = 2;
  let x = 0;
  const drawn = segs.map((s) => {
    const sw = Math.max(0, Math.min(w - x, (s.pct / 100) * w));
    const g = { ...s, x, sw: Math.max(0, sw - gap) };
    x += sw;
    return g;
  });
  const label = `7일 한도 100% 중 ${headline === null ? "확인 안 됨" : `${pct(headline)} 사용`}${segs.length ? ` — ${segs.map((s) => `${s.label} ${pct(s.pct)}`).join(", ")}` : ""}`;
  return (
    <div className="ccu-band" ref={ref}>
      <svg className="ccu-band__svg" viewBox={`0 0 ${w} ${H}`} height={H} role="img" aria-label={label}>
        <defs>
          <clipPath id={`${uid}c`}>
            <rect width={w} height={H} rx={wide ? 14 : 12} />
          </clipPath>
          <pattern id={`${uid}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="ccu-band__hbg" width="6" height="6" />
            <rect className="ccu-band__hline" width="2.5" height="6" />
          </pattern>
        </defs>
        <g clipPath={`url(#${uid}c)`}>
          <rect className="ccu-band__track" width={w} height={H} />
          {drawn.map((s) => {
            const room = s.sw - 18;
            const name = room >= 40 ? fit(s.label, room, fsName) : "";
            return (
              <g key={s.key}>
                <title>{`${s.label} ${pct(s.pct)}`}</title>
                <rect className={s.cls} x={s.x} y={0} width={s.sw} height={H} {...(s.cls === "ccu-band__untracked" ? { fill: `url(#${uid}h)` } : {})} />
                {name && (
                  <g className={s.light ? "ccu-band__t ccu-band__t--light" : "ccu-band__t"}>
                    <text x={s.x + 10} y={H / 2 - 5} fontSize={fsName}>
                      {name}
                    </text>
                    <text className="ccu-band__pct" x={s.x + 10} y={H / 2 + fsPct - 1} fontSize={fsPct}>
                      {pct(s.pct)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          <line className="ccu-band__warn" x1={w * 0.8} x2={w * 0.8} y1={0} y2={H} />
        </g>
      </svg>
      <div className="ccu-scale" aria-hidden="true">
        <span className="ccu-scale__0">0</span>
        <span className="ccu-scale__50">50</span>
        <span className="ccu-scale__80">80 경고</span>
        <span className="ccu-scale__100">100%</span>
      </div>
    </div>
  );
}

/** 30일: 큰 토큰 수 + 주기마다 한 줄(끝 % 또는 「% 기록 없음」) */
function Thirty({ tokens, sub }: { tokens: TokenSummary; sub: SubUsageSummary | null }) {
  const cycles = sub?.cycles ?? [];
  const maxF = Math.max(...cycles.map((c) => c.fresh), 1);
  return (
    <>
      <div className="ccu-hero__row">
        <span className="ccu-big num">{tokenShort(freshTokens(tokens.totals))}</span>
        <span className="ccu-hero__of">토큰을 30일 동안 새로 처리</span>
      </div>
      {cycles.length > 0 && (
        <>
          <ul className="ccu-cyc" aria-label="7일 주기마다">
            {cycles.map((c) => (
              <li key={c.start} className={c.current ? "ccu-cyc__cur" : undefined}>
                <span>
                  {md(c.start)} – {md(c.end)}
                  {c.current && " 이번 주기"}
                </span>
                <span className="num">{tokenShort(c.fresh)}</span>
                {c.percent === null ? <em>% 기록 없음</em> : <strong className={`num${c.percent >= 80 ? " ccu-warn" : ""}`}>{pct(c.percent)}</strong>}
                <svg className="ccu-cyc__bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
                  <rect className="ccu-row__track" x="0" y="0" width="100" height="10" rx="5" />
                  {c.fresh > 0 && <rect className={`ccu-row__fill${c.percent === null ? " ccu-cyc__fill--old" : ""}`} x="0" y="0" width={Math.max(1, (c.fresh / maxF) * 100)} height="10" rx="5" />}
                </svg>
              </li>
            ))}
          </ul>
          <p className="ccu-hero__note">
            한도 %는 주기마다 0에서 다시 시작해서 30일로 더하지 않습니다. 줄 끝의 %는 그 주기의 마지막 사용률입니다.
            {sub?.since && ` 사용률은 ${md(sub.since)}부터 쌓기 시작해 그 전 주기는 % 기록이 없습니다. 그 주기들의 경계는 가장 오래된 기록의 초기화 시각에서 7일씩 거슬러 잡았습니다.`}
          </p>
        </>
      )}
    </>
  );
}

/** 날마다: 이번 주기·오늘은 한도 %(위)와 토큰(아래), 30일은 토큰 막대만(이번 주기 날은 진하게) */
function Days({ data, now }: { data: UsageData; now: number }) {
  const [ref, w] = useWidth(340);
  const d30 = data.range === "30d";
  const tok = d30 || data.range === "cycle" ? data.tokens : (data.cycleTokens ?? data.tokens);
  const sub = d30 ? null : data.range === "cycle" ? data.sub : (data.cycleSub ?? data.sub);
  const subDays = new Map((sub?.since ? sub.byDay : []).map((d) => [d.date, d.percent]));
  const usePct = !d30 && subDays.size > 0;
  const todayDate = tok.to;
  const cycleStart = d30 ? (data.sub?.cycles?.find((c) => c.current)?.start ?? null) : null;
  const cycleFrom = cycleStart ? kst(cycleStart).toISOString().slice(0, 10) : null;
  const days = tok.byDay.map((d) => ({ date: d.date, fresh: freshTokens(d), pct: subDays.get(d.date) ?? 0 }));
  if (days.length < 2 && !usePct) return null;
  const n = days.length;
  const gap = d30 ? 2 : 6;
  const colW = (w - gap * (n - 1)) / n;
  const bw = Math.min(44, colW);
  const top = usePct ? 20 : 0;
  const barH = usePct ? 80 : 110;
  const H = usePct ? top + barH + 40 : barH;
  const max = Math.max(...days.map((d) => (usePct ? d.pct : d.fresh)), usePct ? 0.0001 : 1);
  const on = (date: string) => (d30 ? !!cycleFrom && date >= cycleFrom : data.range === "today" ? date === todayDate : true);
  const start = sub?.start ?? tok.start ?? null;
  const reset = sub?.accounts.find((a) => a.account === sub.account)?.resetsAt ?? null;
  return (
    <section className="ccu-sec" aria-labelledby="ccu-days">
      <h3 className="ccu-sec__h" id="ccu-days">
        날마다 <span className="ccu-sec__note">{usePct ? "한도 %와 토큰" : "새로 처리한 토큰"}</span>
      </h3>
      <div className="ccu-days" ref={ref}>
        <svg className="ccu-days__svg" viewBox={`0 0 ${w} ${H}`} height={H} role="img" aria-label={usePct ? "날마다 한도 %와 새로 처리한 토큰" : "날마다 새로 처리한 토큰 막대"}>
          {days.map((d, i) => {
            const v = usePct ? d.pct : d.fresh;
            const h = v > 0 ? Math.max(2, (v / max) * barH) : 0;
            const cx = i * (colW + gap) + colW / 2;
            const cls = `ccu-days__col${on(d.date) ? " ccu-days__col--on" : ""}${data.range === "today" && d.date === todayDate ? " ccu-days__col--today" : ""}`;
            return (
              <g key={d.date} className={cls}>
                <title>{`${dayLabel(d.date)}${usePct ? ` ${pct(d.pct)}` : ""}, 새로 처리 ${full(d.fresh)}`}</title>
                <rect className="ccu-days__hit" x={cx - colW / 2} y={0} width={colW} height={H} />
                <rect className="ccu-days__bar" x={cx - bw / 2} y={top + barH - h} width={bw} height={h} rx={Math.min(4, bw / 4)} />
                {usePct && (
                  <>
                    <text className="ccu-days__pct" x={cx} y={top + barH - h - 5} textAnchor="middle">
                      {pct(d.pct)}
                    </text>
                    <text className="ccu-days__wd" x={cx} y={top + barH + 15} textAnchor="middle">
                      {WD[new Date(`${d.date}T00:00:00Z`).getUTCDay()]}
                    </text>
                    <text className="ccu-days__tok" x={cx} y={top + barH + 33} textAnchor="middle">
                      {tokenShort(d.fresh)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
        <div className="ccu-days__axis" aria-hidden="true">
          {usePct && start ? (
            <>
              <span>{mdhm(start)} 시작</span>
              {reset && Date.parse(reset) > now && <span>{mdhm(reset)} 초기화</span>}
            </>
          ) : (
            <>
              <span>{dayLabel(days[0]!.date)}</span>
              {d30 && cycleFrom && <span>진한 막대가 이번 주기</span>}
              <span>{dayLabel(days.at(-1)!.date)}</span>
            </>
          )}
        </div>
        <table className="visually-hidden">
          <caption>날마다 {usePct ? "한도 %와 " : ""}새로 처리한 토큰</caption>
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
    </section>
  );
}
