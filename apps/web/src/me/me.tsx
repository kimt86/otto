// 「나와 OTTO」 — docs/design.md §5.7. 자리가 아니라 상태 점(폰)·목차 단 맨 아래(넓은 화면)에서 들어온다. 주소 #/settings(/<옛 묶음>).
// 꼴: 차례 페이지. display 「나와 OTTO」 → OTTO 한 마디(확인할 것이 있으면 그 말부터) → 묶음 여섯이 Chapter(label) + 줄.
// 줄 = 이름 + 오른쪽 지금 값. 누르면 그 줄이 그 자리에서 펼쳐져 고친다(다른 화면으로 가지 않는다, 한 번에 한 줄).
// 연결 상태는 낱말(이어짐 ink · 끊김 인주 · 「연결하기」 밑줄). 시각은 큰 숫자를 끌거나 이웃 숫자를 누르는 조작(time-dial.tsx).
// 옛 주소 #/settings/<묶음> 은 그 묶음의 줄을 펼친 채 연다(Google 동의에서 돌아오는 ?google=… · 기억 칩 ?fact=<id>).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type AuditEntry, type MemoryData, type OttoShift, type OttoWorking, type PushState, type RhythmState, type Settings } from "../api.ts";
import { healthIngestApi, type HealthIngestState } from "../health-ingest-api.ts";
import { recentFacts } from "../memory.ts";
import type { SettingsGroup } from "../nav.ts";
import { fieldValue, nextLine, saveRhythmField, type RhythmField } from "../rhythm.ts";
import { usageRing } from "../usage.ts";
import { Chapter, Page } from "../design/page.tsx";
import { Lead } from "../design/words.tsx";
import { useUsageStatus } from "../shell/use-usage.ts";
import { higgsModel, HiggsDetail, useHiggsfield } from "../higgsfield.tsx";
import { toast } from "../ui/toast.tsx";
import { readTextSize, readTheme, setTextSize, setTheme, THEME_CHOICES, type TextSize, type ThemeChoice } from "../ui/theme.ts";
import { AccountsPanel, useAccounts } from "./account-list.tsx";
import { BrainPanel } from "./brain-panel.tsx";
import { GooglePanel, HealthPanel, HostsPanel, McpPanel, PushPanel, pushSupported, useMyPush } from "./links.tsx";
import { CorePanel, FactsPanel, TidyPanel, WorkingPanel } from "./memory-list.tsx";
import {
  asideWord,
  auditValue,
  brainWord,
  coreValue,
  factsValue,
  glassesWord,
  googleWord,
  healthWord,
  hostsWord,
  mcpWord,
  ME_GROUPS,
  policyValue,
  pushWord,
  rhythmValues,
  SECTION_ROW,
  shortWhen,
  TEXT_WORD,
  THEME_WORD,
  type LinkWord,
  type MeGroup,
  type MeRowId,
} from "./me-model.ts";
import { AuditPanel, PolicyPanel, UsagePanel, VersionPanel } from "./more.tsx";
import { RowSay, SettingRow } from "./setting-row.tsx";
import { CountDial, TimeDial } from "./time-dial.tsx";
import { setupRowValue, SetupRowPanel } from "../setup/account-panel.tsx";
import { setupApi, type SetupStatus } from "../setup/setup-api.ts";
import "./me.css";

/** 사용량 줄 값: 「5시간 46% · 7일 71%」, 아직 못 읽었으면 그렇게 */
export const usageValue = (u: { windows: { label: string; text: string; percent: number | null }[] }): string =>
  u.windows.every((w) => w.percent === null) ? "아직 못 읽었어요" : u.windows.map((w) => `${w.label} ${w.text}`).join(" · ");

/** 옛 주소의 펼칠 줄 */
export function rowFromQuery(q: URLSearchParams): MeRowId | null {
  const s = q.get("section") as SettingsGroup | null;
  if (!s) return q.has("fact") ? "facts" : null;
  return SECTION_ROW[s] ?? null;
}

export const factFromQuery = (q: URLSearchParams): number | null => {
  const n = Number(q.get("fact"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** OTTO 한 마디: 확인할 것이 있으면 그것부터, 없으면 아는 것과 리듬 */
export function meLead(x: { google: LinkWord; memory: MemoryData | null; rhythm: RhythmState | null; newBuild: boolean }): string | null {
  const first: string[] = [];
  if (x.google.tone === "seal") first.push("Google 연결이 끊겼어요. 연결에서 다시 이어 주세요.");
  if (x.newBuild) first.push("새 버전이 올라와 있어요.");
  const facts = x.memory?.facts.length ?? 0;
  const know = facts ? `당신에 대해 ${facts}가지를 기억하고 있어요.` : "아직 기억하는 것이 없어요. 이야기할수록 하나씩 적어 둘게요.";
  const r = x.rhythm?.settings;
  const rhythm = r ? `아침 ${r.weekday.briefing}에 하루를 열고, 밤 ${r.weekday.wrap}에 닫아요.` : "";
  if (!x.memory && !x.rhythm && !first.length) return null;
  return [...first, know, rhythm].filter(Boolean).join(" ");
}

type RhythmDraft = Partial<Record<RhythmField, string>>;

export function MeView({ query, refreshKey = 0, newBuild = false, onError }: { query: URLSearchParams; refreshKey?: number; newBuild?: boolean; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState<MeRowId | null>(() => rowFromQuery(query));
  const focusFact = factFromQuery(query);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [rhythm, setRhythm] = useState<RhythmState | null>(null);
  const [draft, setDraft] = useState<RhythmDraft>({});
  const [memory, setMemory] = useState<MemoryData | null>(null);
  const [mind, setMind] = useState<{ working: OttoWorking | null; shifts: OttoShift[] } | null>(null);
  const [hosts, setHosts] = useState<Awaited<ReturnType<typeof api.ccHosts>> | null>(null);
  const [aside, setAside] = useState<boolean | null>(null);
  const [g2, setG2] = useState<Awaited<ReturnType<typeof api.g2>> | null>(null);
  const [health, setHealth] = useState<HealthIngestState | null | undefined>(undefined);
  const [mcp, setMcp] = useState<Awaited<ReturnType<typeof api.mcpTokens>> | null | undefined>(undefined);
  const [brain, setBrain] = useState<Awaited<ReturnType<typeof api.brain>> | null | undefined>(undefined);
  const [push, setPush] = useState<PushState | null>(null);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [mineState, setMine] = useState<string | null | undefined>(undefined);
  const myPush = useMyPush();
  const mine = mineState === undefined ? myPush : mineState;
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme);
  const [text, setTextState] = useState<TextSize>(readTextSize);
  const { status: usageStatus, failed: usageFailed } = useUsageStatus(refreshKey);
  const { state: accounts } = useAccounts(onError);
  const higgs = higgsModel(useHiggsfield(), Date.now());
  const quiet = useCallback(() => {}, []);

  const loadSettings = useCallback(
    () =>
      api
        .settings()
        .then((s) => (setSettings(s), s))
        .catch((e: unknown) => {
          onError(e);
          return null;
        }),
    [onError],
  );
  const loadMemory = useCallback(() => void api.memory().then(setMemory).catch(onError), [onError]);
  const loadMind = useCallback(() => void api.ottoShifts().then(setMind).catch(quiet), [quiet]);
  const loadHosts = useCallback(() => void api.ccHosts().then(setHosts).catch(() => setHosts([])), []);
  const loadHealth = useCallback(
    () =>
      void healthIngestApi
        .status()
        .then(setHealth)
        .catch(() => setHealth(null)),
    [],
  );
  const loadMcp = useCallback(() => void api.mcpTokens().then(setMcp).catch(() => setMcp(null)), []);
  const loadBrain = useCallback(() => void api.brain().then(setBrain).catch(() => setBrain(null)), []);
  const loadPush = useCallback(() => void api.push().then(setPush).catch(quiet), [quiet]);
  const loadSetup = useCallback(() => void setupApi.status().then((r) => setSetup(r.ok ? r.value : null)), []);

  useEffect(() => {
    void loadSettings();
    api.rhythm().then(setRhythm).catch(quiet);
    loadMemory();
    loadMind();
    loadHosts();
    loadHealth();
    loadMcp();
    loadBrain();
    loadPush();
    loadSetup();
    api
      .taskList()
      .then((r) => setAside(r.available))
      .catch(() => setAside(false));
    api.g2().then(setG2).catch(quiet);
    api.audit(60).then(setAudit).catch(quiet);
  }, [refreshKey, loadSettings, loadMemory, loadMind, loadHosts, loadHealth, loadMcp, loadBrain, loadPush, loadSetup, quiet]);

  // 옛 주소로 다시 들어오면(같은 화면, 다른 묶음) 그 줄을 편다
  const qKey = query.toString();
  useEffect(() => {
    const r = rowFromQuery(query);
    if (r) setOpen(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qKey]);
  // 펼친 줄이 화면 안에 오게
  const first = useRef(true);
  useEffect(() => {
    if (!open) return;
    const delay = first.current ? 260 : 40;
    first.current = false;
    const t = setTimeout(() => {
      const el = document.getElementById(`me-${open}`);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }, delay);
    return () => clearTimeout(t);
  }, [open]);

  // Google 동의를 마치고 돌아온 창(?google=connected|error): 한 번 알리고 주소는 연결 묶음으로
  const flashKind = query.get("google");
  const flashMsg = query.get("message");
  useEffect(() => {
    if (flashKind === "connected") toast("Google 을 이었어요", { tone: "success" });
    else if (flashKind === "error") toast("Google 에 잇지 못했어요", { tone: "error", ...(flashMsg ? { body: flashMsg } : {}) });
    if (flashKind) history.replaceState(null, "", "#/settings/connect");
  }, [flashKind, flashMsg]);

  // ── 리듬: 숫자를 돌리면 줄 값이 바로 바뀌고, 손을 멈추고 0.8초 뒤 그 칸만 저장한다 ──
  const timers = useRef<Partial<Record<RhythmField, ReturnType<typeof setTimeout>>>>({});
  const rhythmRef = useRef(rhythm);
  rhythmRef.current = rhythm;
  useEffect(() => () => Object.values(timers.current).forEach((t) => t && clearTimeout(t)), []);
  const setField = (f: RhythmField, v: string) => {
    setDraft((d) => ({ ...d, [f]: v }));
    const old = timers.current[f];
    if (old) clearTimeout(old);
    timers.current[f] = setTimeout(async () => {
      const cur = rhythmRef.current;
      if (!cur) return;
      const before = fieldValue(cur.settings, f);
      const r = await saveRhythmField(api, cur.settings, f, v);
      if (r && r.ok) {
        setRhythm(r.state);
        // 영수증 한 줄 + 「되돌리기」(바꾸기 전 값으로 다시 저장)
        toast("리듬을 바꿨어요", {
          tone: "success",
          body: nextLine(r.state),
          key: "rhythm",
          ...(before !== v
            ? {
                action: {
                  label: "되돌리기",
                  onClick: () =>
                    void saveRhythmField(api, r.state.settings, f, before).then((back) => {
                      if (back?.ok) {
                        setRhythm(back.state);
                        toast("되돌렸어요", { tone: "success", body: nextLine(back.state), key: "rhythm" });
                      } else if (back) toast("되돌리지 못했어요", { tone: "error", body: back.error, key: "rhythm" });
                    }),
                },
              }
            : {}),
        });
      } else if (r && !r.ok) toast("리듬을 저장하지 못했어요", { tone: "error", body: r.error, key: "rhythm" });
      setDraft((d) => {
        const { [f]: _gone, ...rest } = d;
        return rest;
      });
    }, 800);
  };
  const rs = rhythm
    ? {
        ...rhythm.settings,
        weekday: { briefing: draft.weekdayBriefing ?? rhythm.settings.weekday.briefing, wrap: draft.weekdayWrap ?? rhythm.settings.weekday.wrap },
        weekend: { briefing: draft.weekendBriefing ?? rhythm.settings.weekend.briefing, wrap: draft.weekendWrap ?? rhythm.settings.weekend.wrap },
        quiet: { from: draft.quietFrom ?? rhythm.settings.quiet.from, to: draft.quietTo ?? rhythm.settings.quiet.to },
        suggestCap: draft.suggestCap !== undefined ? Number(draft.suggestCap) : rhythm.settings.suggestCap,
      }
    : null;
  const rv = rs ? rhythmValues(rs) : null;

  // ── 값 글 ──
  const google = googleWord(settings?.google, settings !== null);
  const usage = usageRing(usageStatus, { now: Date.now(), failed: usageFailed });
  const current = accounts?.accounts.findIndex((a) => a.current) ?? -1;
  const recent = memory ? recentFacts(memory.facts, Date.now()).length : 0;
  const policy = policyValue(settings);
  const lead = meLead({ google, memory, rhythm, newBuild });

  const toggle = (id: MeRowId) => () => setOpen((o) => (o === id ? null : id));
  const row = (id: MeRowId, name: string, value: string | LinkWord | { word: string; tone: "plain" }, body: ReactNode | undefined, note?: ReactNode) => {
    const w = typeof value === "string" ? { word: value, tone: "plain" as const } : value;
    return (
      <SettingRow key={id} id={id} name={name} value={w.word} tone={w.tone} open={open === id} onToggle={toggle(id)} note={note}>
        {body ?? <span />}
      </SettingRow>
    );
  };

  const groups: Record<MeGroup, ReactNode[]> = {
    know: [
      row("facts", "기억", factsValue(memory, recent), memory && <FactsPanel data={memory} focus={focusFact} reload={loadMemory} onError={onError} />),
      row(
        "working",
        "지금 챙기는 것",
        mind ? (mind.working ? `${shortWhen(mind.working.at)} 고침` : "아직 없음") : "",
        mind && <WorkingPanel working={mind.working} onSaved={loadMind} onError={onError} />,
      ),
      row("core", "핵심 기억", coreValue(memory), memory && <CorePanel data={memory} onSaved={loadMemory} onError={onError} />),
      row(
        "tidy",
        "쉴 때 정리",
        memory ? (memory.consolidated ? `${shortWhen(memory.consolidated.at)} 정리함` : "아직") : "",
        memory && <TidyPanel data={memory} shifts={mind?.shifts ?? null} reload={loadMemory} reloadMind={loadMind} onError={onError} />,
      ),
      row(
        "pause",
        "기억 멈춤",
        memory ? (memory.paused ? { word: "멈춤", tone: "seal" } : { word: "기억하는 중", tone: "ink" }) : "",
        memory && (
          <div className="me-link">
            <RowSay>{memory.paused ? "멈춰 있는 동안 OTTO 가 새로 기억하지 않아요." : "멈추면 그동안 OTTO 가 새로 기억하지 않아요. 이미 아는 것은 그대로예요."}</RowSay>
            <ChoiceRow
              label="기억"
              value={memory.paused ? "pause" : "on"}
              items={[
                { id: "on", label: "기억하기" },
                { id: "pause", label: "멈추기" },
              ]}
              onPick={(v) => {
                const paused = v === "pause";
                if (paused === memory.paused) return;
                void api
                  .memoryPause(paused)
                  .then((r) => {
                    toast(r.paused ? "기억을 멈췄어요" : "다시 기억해요", { tone: "success" });
                    loadMemory();
                  })
                  .catch(onError);
              }}
            />
          </div>
        ),
      ),
    ],
    rhythm: [
      row(
        "briefing",
        "아침 브리핑",
        rv?.briefing ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label="평일" value={rs.weekday.briefing} onChange={(v) => setField("weekdayBriefing", v)} />
            <TimeDial label="주말" value={rs.weekend.briefing} onChange={(v) => setField("weekendBriefing", v)} />
            {rhythm && <p className="t-caption me-dials__note">{nextLine(rhythm).split(", ")[0]}</p>}
          </div>
        ),
      ),
      row(
        "wrap",
        "저녁 정리",
        rv?.wrap ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label="평일" value={rs.weekday.wrap} onChange={(v) => setField("weekdayWrap", v)} />
            <TimeDial label="주말" value={rs.weekend.wrap} onChange={(v) => setField("weekendWrap", v)} />
            {rhythm && <p className="t-caption me-dials__note">{nextLine(rhythm).split(", ")[1]}</p>}
          </div>
        ),
      ),
      row(
        "quiet",
        "조용한 시간",
        rv?.quiet ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label="시작" value={rs.quiet.from} onChange={(v) => setField("quietFrom", v)} />
            <TimeDial label="끝" value={rs.quiet.to} onChange={(v) => setField("quietTo", v)} />
            <p className="t-caption me-dials__note">이 사이에 생긴 알림은 모았다가 끝날 때 한꺼번에 보내요. 승인 요청·명령 결과는 바로 와요.</p>
          </div>
        ),
      ),
      row(
        "cap",
        "OTTO 가 먼저 권하기",
        rv?.cap ?? "",
        rs && (
          <div className="me-dials">
            <CountDial label="하루" value={rs.suggestCap} unit="번까지" onChange={(n) => setField("suggestCap", String(n))} />
            <p className="t-caption me-dials__note">넘는 권유는 저녁 정리로 미뤄요.</p>
          </div>
        ),
      ),
    ],
    links: [
      row(
        "google",
        "Google 캘린더",
        google,
        settings && <GooglePanel settings={settings} onSettings={setSettings} reload={loadSettings} flash={flashKind === "error" ? { kind: "error", message: flashMsg } : null} />,
        "일정 · 할 일 · 메일 · Drive",
      ),
      row("hosts", "Claude Code", hostsWord(hosts), hosts && <HostsPanel hosts={hosts} policyError={settings?.ccPolicy?.error ?? null} reload={loadHosts} onError={onError} />, "작업실 세션을 보내 주는 맥"),
      row(
        "aside",
        "Aside",
        asideWord(aside),
        <div className="me-link">
          <RowSay>{aside ? "맡긴 일을 Aside 가 브라우저에서 해요." : "맥서버에서 Aside 가 꺼져 있어 맡긴 일을 보낼 수 없어요."}</RowSay>
        </div>,
        "맡긴 일",
      ),
      row(
        "glasses",
        "안경 · 마이크",
        glassesWord(g2),
        <div className="me-link">
          <RowSay>안경·폰·바깥 마이크는 들은 것에서 고르고, 힌트·소리·목소리는 「듣기 설정」 한 곳에 있어요.</RowSay>
          <p className="d-words">
            <a className="d-word" href="#/heard">
              <span className="d-word__text">들은 것으로</span>
            </a>
          </p>
        </div>,
      ),
      row("health", "건강 가져오기", healthWord(health), health ? <HealthPanel s={health} reload={loadHealth} onError={onError} /> : <RowSay>이 서버에는 건강 가져오기 입구가 없어요.</RowSay>, "워치 운동 → 기록의 몸"),
      row("mcp", "외부 도구(MCP)", mcpWord(mcp), mcp ? <McpPanel m={mcp} reload={loadMcp} onError={onError} /> : <RowSay>이 서버에는 MCP 입구가 없어요.</RowSay>),
      row(
        "push",
        "푸시 알림",
        pushWord(push, !!mine && !!push?.devices.some((d) => d.endpoint === mine), pushSupported()),
        push && <PushPanel state={push} mine={mine} onMine={setMine} reload={loadPush} onError={onError} />,
      ),
    ],
    look: [
      row(
        "theme",
        "테마",
        THEME_WORD[theme],
        <div className="me-link">
          <ChoiceRow
            label="테마"
            value={theme}
            items={THEME_CHOICES.map((c) => ({ id: c.id, label: THEME_WORD[c.id], sample: <span className={`me-swatch me-swatch--${c.id}`} aria-hidden="true" /> }))}
            onPick={(c) => {
              setTheme(c as ThemeChoice);
              setThemeState(c as ThemeChoice);
            }}
          />
          <p className="t-caption">이 기기에만 적용돼요. 「시간 따라」면 서울의 해를 따라 해질녘에 종이가 물들고 밤에는 먹지가 돼요.</p>
        </div>,
      ),
      row(
        "text",
        "글자 크기",
        TEXT_WORD[text],
        <div className="me-link">
          <ChoiceRow
            label="글자 크기"
            value={text}
            items={(["normal", "large"] as const).map((s) => ({ id: s, label: TEXT_WORD[s], sample: <span className={`me-textsample me-textsample--${s}`} aria-hidden="true">가</span> }))}
            onPick={(s) => {
              setTextSize(s as TextSize);
              setTextState(s as TextSize);
            }}
          />
        </div>,
      ),
    ],
    account: [
      ...(setup ? [row("setup", "나·처음 설정", setupRowValue(setup), <SetupRowPanel status={setup} reload={loadSetup} />, "이름·언어·시간대·로그인")] : []),
      row(
        "brain",
        "두뇌",
        brainWord(brain),
        brain ? <BrainPanel status={brain} reload={loadBrain} onError={onError} /> : <RowSay>이 서버에는 두뇌 고르기 입구가 없어요.</RowSay>,
        "OTTO 가 생각할 때 쓰는 모델",
      ),
      row("claude", "Claude 계정", accounts && current >= 0 ? `${String.fromCharCode(65 + current)} · ${accounts.accounts[current]!.email.split("@")[0]}` : "", <AccountsPanel onError={onError} />),
      row("usage", "사용량", usageValue(usage), <UsagePanel usage={usage} />),
      ...(higgs ? [row("higgs", "힉스필드", higgs.low ? { word: higgs.value, tone: "seal" as const } : higgs.value, <HiggsDetail m={higgs} />, "그림·영상 만들기 크레딧")] : []),
    ],
    more: [
      row("policy", "허락 받기", policy, settings && <PolicyPanel settings={settings} />, "OTTO 가 밖에 쓰기 전에 묻는 일"),
      row("audit", "OTTO 가 한 일", auditValue(audit, Date.now()), <AuditPanel rows={audit} />),
      row("version", "버전", newBuild ? { word: "새 버전 있음", tone: "seal" } : "최신", <VersionPanel />),
    ],
  };

  return (
    <Page eyebrow="OTTO" title="나와 OTTO" className="me">
      {lead && (
        <div className="me-lead d-enter">
          <Lead>{lead}</Lead>
        </div>
      )}
      {ME_GROUPS.map((g, i) => (
        <Chapter key={g.id} id={`me-g-${g.id}`} title={g.label} small className={`me-chapter${i === 0 ? " me-chapter--first" : ""}`}>
          <ul className="me-rows">{groups[g.id]}</ul>
        </Chapter>
      ))}
      <p className="me-foot t-caption">OTTO 는 이 맥 한 대에서 당신 한 사람을 위해 돌아요.</p>
    </Page>
  );
}

/** 고르는 낱말 줄(테마·글자 크기·기억 멈춤): 고른 것 ink + 아래 인주 점 */
export function ChoiceRow({ label, value, items, onPick }: { label: string; value: string; items: { id: string; label: string; sample?: ReactNode }[]; onPick: (id: string) => void }) {
  return (
    <div className="me-choices" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} className="me-choice" onClick={() => onPick(it.id)}>
          {it.sample}
          <span className="me-choice__label t-ui">{it.label}</span>
        </button>
      ))}
    </div>
  );
}
