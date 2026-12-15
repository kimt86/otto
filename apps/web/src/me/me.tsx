// 「나와 OTTO」 — docs/design.md §5.7. 자리가 아니라 상태 점(폰)·목차 단 맨 아래(넓은 화면)에서 들어온다. 주소 #/settings(/<옛 묶음>).
// 꼴: 차례 페이지. display 「나와 OTTO」 → OTTO 한 마디(확인할 것이 있으면 그 말부터) → 묶음 여섯이 Chapter(label) + 줄.
// 줄 = 이름 + 오른쪽 지금 값. 누르면 그 줄이 그 자리에서 펼쳐져 고친다(다른 화면으로 가지 않는다, 한 번에 한 줄).
// 연결 상태는 낱말(이어짐 ink · 끊김 인주 · 「연결하기」 밑줄). 시각은 큰 숫자를 끌거나 이웃 숫자를 누르는 조작(time-dial.tsx).
// 옛 주소 #/settings/<묶음> 은 그 묶음의 줄을 펼친 채 연다(Google 동의에서 돌아오는 ?google=… · 기억 칩 ?fact=<id>).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type AuditEntry, type MemoryData, type OttoShift, type OttoWorking, type PushState, type RhythmState, type Settings } from "../api.ts";
import { healthIngestApi, type HealthIngestState } from "../health-ingest-api.ts";
import { phoneNotifyApi, type PhoneNotifyState } from "../phone-notify-api.ts";
import { recentFacts } from "../memory.ts";
import type { SettingsGroup } from "../nav.ts";
import { fieldValue, nextLine, saveRhythmField, type RhythmField } from "../rhythm.ts";
import { usageRing } from "../usage.ts";
import { Chapter, Page } from "../design/page.tsx";
import { Lead } from "../design/words.tsx";
import { useUsageStatus } from "../shell/use-usage.ts";
import { geminiModel, useGemini } from "../gemini.tsx";
import { higgsModel, HiggsDetail, useHiggsfield } from "../higgsfield.tsx";
import { toast } from "../ui/toast.tsx";
import { t, useT } from "../i18n.ts";
import { readTextSize, readTheme, setTextSize, setTheme, THEME_CHOICES, type TextSize, type ThemeChoice } from "../ui/theme.ts";
import { AccountsPanel, useAccounts } from "./account-list.tsx";
import { BrainPanel } from "./brain-panel.tsx";
import { GooglePanel, HealthPanel, PhoneNotifyPanel, HostsPanel, McpPanel, PushPanel, pushSupported, useMyPush } from "./links.tsx";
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
import { AGENTS } from "@otto/shared/agents";
import { agentRowValue, useAgentHosts } from "../workshop-agents.ts";
import { AgentGuide } from "./agent-row.tsx";
import "./me.css";

/** 사용량 줄 값: 「5시간 46% · 7일 71%」, 아직 못 읽었으면 그렇게 */
export const usageValue = (u: { windows: { label: string; text: string; percent: number | null }[] }): string =>
  u.windows.every((w) => w.percent === null) ? t("me.usageUnread") : u.windows.map((w) => `${w.label} ${w.text}`).join(" · ");

/** 옛 주소의 펼칠 줄 */
export function rowFromQuery(q: URLSearchParams): MeRowId | null {
  // 「설치 안내」(새 세션 고르기)가 여는 에이전트 줄: ?row=agent-<id>
  const r = q.get("row");
  if (r && /^agent-[a-z][a-z0-9-]{0,31}$/.test(r) && AGENTS.some((a) => `agent-${a.id}` === r)) return r as MeRowId;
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
  if (x.google.tone === "seal") first.push(t("me.leadGoogleBroken"));
  if (x.newBuild) first.push(t("me.leadNewBuild"));
  const facts = x.memory?.facts.length ?? 0;
  const know = facts ? t("me.leadKnow", { count: facts }) : t("me.leadKnowNone");
  const r = x.rhythm?.settings;
  const rhythm = r ? t("me.leadRhythm", { briefing: r.weekday.briefing, wrap: r.weekday.wrap }) : "";
  if (!x.memory && !x.rhythm && !first.length) return null;
  return [...first, know, rhythm].filter(Boolean).join(" ");
}

type RhythmDraft = Partial<Record<RhythmField, string>>;

export function MeView({ query, refreshKey = 0, newBuild = false, onError }: { query: URLSearchParams; refreshKey?: number; newBuild?: boolean; onError: (e: unknown) => void }) {
  const t = useT();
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
  const [phoneNotify, setPhoneNotify] = useState<PhoneNotifyState | null | undefined>(undefined);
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
  const gemini = geminiModel(useGemini(), Date.now());
  const agentHosts = useAgentHosts();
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
  const loadPhoneNotify = useCallback(
    () =>
      void phoneNotifyApi
        .status()
        .then(setPhoneNotify)
        .catch(() => setPhoneNotify(null)),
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
    loadPhoneNotify();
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
    const timer = setTimeout(() => {
      const el = document.getElementById(`me-${open}`);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight * 0.6) el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }, delay);
    return () => clearTimeout(timer);
  }, [open]);

  // Google 동의를 마치고 돌아온 창(?google=connected|error): 한 번 알리고 주소는 연결 묶음으로
  const flashKind = query.get("google");
  const flashMsg = query.get("message");
  useEffect(() => {
    if (flashKind === "connected") toast(t("me.googleConnected"), { tone: "success" });
    else if (flashKind === "error") toast(t("me.googleFailedToast"), { tone: "error", ...(flashMsg ? { body: flashMsg } : {}) });
    if (flashKind) history.replaceState(null, "", "#/settings/connect");
  }, [flashKind, flashMsg]);

  // ── 리듬: 숫자를 돌리면 줄 값이 바로 바뀌고, 손을 멈추고 0.8초 뒤 그 칸만 저장한다 ──
  const timers = useRef<Partial<Record<RhythmField, ReturnType<typeof setTimeout>>>>({});
  const rhythmRef = useRef(rhythm);
  rhythmRef.current = rhythm;
  useEffect(() => () => Object.values(timers.current).forEach((x) => x && clearTimeout(x)), []);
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
        toast(t("me.rhythmChanged"), {
          tone: "success",
          body: nextLine(r.state),
          key: "rhythm",
          ...(before !== v
            ? {
                action: {
                  label: t("me.undo"),
                  onClick: () =>
                    void saveRhythmField(api, r.state.settings, f, before).then((back) => {
                      if (back?.ok) {
                        setRhythm(back.state);
                        toast(t("me.undone"), { tone: "success", body: nextLine(back.state), key: "rhythm" });
                      } else if (back) toast(t("me.undoFailed"), { tone: "error", body: back.error, key: "rhythm" });
                    }),
                },
              }
            : {}),
        });
      } else if (r && !r.ok) toast(t("me.rhythmSaveFailed"), { tone: "error", body: r.error, key: "rhythm" });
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

  // 에이전트·계정(O-55): 에이전트마다 한 줄. Claude Code 는 계정·사용량을, Antigravity 는 Google 구독 한도를 품는다
  const claudeAccount = accounts && current >= 0 ? `${String.fromCharCode(65 + current)} · ${accounts.accounts[current]!.email.split("@")[0]}` : "";
  const agentRows = AGENTS.map((spec) => {
    const id: MeRowId = `agent-${spec.id}`;
    const v = agentRowValue(spec.id, agentHosts.hosts);
    let value: string | LinkWord | { word: string; tone: "plain" } = v.tone === "plain" ? v.word : { word: v.word, tone: v.tone === "ink" ? "ink" : v.tone === "seal" ? "seal" : "dim" };
    let note: ReactNode = spec.vendor;
    let extra: ReactNode = null;
    if (spec.id === "claude") {
      value = [claudeAccount, usageValue(usage)].filter(Boolean).join(" · ") || value;
      extra = (
        <>
          <section className="me-agent__step">
            <h3 className="me-agent__title t-caption">{t("me.agentClaudeAccounts")}</h3>
            <AccountsPanel onError={onError} />
          </section>
          <section className="me-agent__step">
            <h3 className="me-agent__title t-caption">{t("me.agentClaudeUsage")}</h3>
            <UsagePanel usage={usage} />
          </section>
        </>
      );
    }
    if (spec.id === "agy" && gemini) {
      if (v.tone !== "dim" && v.tone !== "seal") value = gemini.low ? { word: gemini.value, tone: "seal" as const } : gemini.value;
      note = gemini.reset || t("me.rowGeminiNote");
      extra = (
        <section className="me-agent__step">
          <h3 className="me-agent__title t-caption">{t("me.agentAgyUsage")}</h3>
          <UsagePanel usage={gemini.ring} breakdown={false} />
        </section>
      );
    }
    return row(id, spec.name, value, open === id ? <AgentGuide spec={spec} hosts={agentHosts.hosts} onHosts={agentHosts.setHosts} extra={extra} /> : <span />, note);
  });

  const groups: Record<MeGroup, ReactNode[]> = {
    know: [
      row("facts", t("me.rowFacts"), factsValue(memory, recent), memory && <FactsPanel data={memory} focus={focusFact} reload={loadMemory} onError={onError} />),
      row(
        "working",
        t("me.rowWorking"),
        mind ? (mind.working ? t("me.editedAt", { when: shortWhen(mind.working.at) }) : t("me.noneYet")) : "",
        mind && <WorkingPanel working={mind.working} onSaved={loadMind} onError={onError} />,
      ),
      row("core", t("me.rowCore"), coreValue(memory), memory && <CorePanel data={memory} onSaved={loadMemory} onError={onError} />),
      row(
        "tidy",
        t("me.rowTidy"),
        memory ? (memory.consolidated ? t("me.tidiedAt", { when: shortWhen(memory.consolidated.at) }) : t("me.notYet")) : "",
        memory && <TidyPanel data={memory} shifts={mind?.shifts ?? null} reload={loadMemory} reloadMind={loadMind} onError={onError} />,
      ),
      row(
        "pause",
        t("me.rowPause"),
        memory ? (memory.paused ? { word: t("me.paused"), tone: "seal" } : { word: t("me.remembering"), tone: "ink" }) : "",
        memory && (
          <div className="me-link">
            <RowSay>{memory.paused ? t("me.pausedSay") : t("me.pauseSay")}</RowSay>
            <ChoiceRow
              label={t("me.rowFacts")}
              value={memory.paused ? "pause" : "on"}
              items={[
                { id: "on", label: t("me.remember") },
                { id: "pause", label: t("me.pause") },
              ]}
              onPick={(v) => {
                const paused = v === "pause";
                if (paused === memory.paused) return;
                void api
                  .memoryPause(paused)
                  .then((r) => {
                    toast(r.paused ? t("me.pausedToast") : t("me.resumedToast"), { tone: "success" });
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
        t("me.rowBriefing"),
        rv?.briefing ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label={t("me.weekday")} value={rs.weekday.briefing} onChange={(v) => setField("weekdayBriefing", v)} />
            <TimeDial label={t("me.weekend")} value={rs.weekend.briefing} onChange={(v) => setField("weekendBriefing", v)} />
            {rhythm && <p className="t-caption me-dials__note">{nextLine(rhythm).split(", ")[0]}</p>}
          </div>
        ),
      ),
      row(
        "wrap",
        t("me.rowWrap"),
        rv?.wrap ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label={t("me.weekday")} value={rs.weekday.wrap} onChange={(v) => setField("weekdayWrap", v)} />
            <TimeDial label={t("me.weekend")} value={rs.weekend.wrap} onChange={(v) => setField("weekendWrap", v)} />
            {rhythm && <p className="t-caption me-dials__note">{nextLine(rhythm).split(", ")[1]}</p>}
          </div>
        ),
      ),
      row(
        "quiet",
        t("me.rowQuiet"),
        rv?.quiet ?? "",
        rs && (
          <div className="me-dials">
            <TimeDial label={t("me.from")} value={rs.quiet.from} onChange={(v) => setField("quietFrom", v)} />
            <TimeDial label={t("me.to")} value={rs.quiet.to} onChange={(v) => setField("quietTo", v)} />
            <p className="t-caption me-dials__note">{t("me.quietNote")}</p>
          </div>
        ),
      ),
      row(
        "cap",
        t("me.rowCap"),
        rv?.cap ?? "",
        rs && (
          <div className="me-dials">
            <CountDial label={t("me.perDay")} value={rs.suggestCap} unit={t("me.capUnit")} onChange={(n) => setField("suggestCap", String(n))} />
            <p className="t-caption me-dials__note">{t("me.capNote")}</p>
          </div>
        ),
      ),
    ],
    links: [
      row(
        "google",
        t("me.rowGoogle"),
        google,
        settings && <GooglePanel settings={settings} onSettings={setSettings} reload={loadSettings} flash={flashKind === "error" ? { kind: "error", message: flashMsg } : null} />,
        t("me.rowGoogleNote"),
      ),
      row("hosts", "Claude Code", hostsWord(hosts), hosts && <HostsPanel hosts={hosts} policyError={settings?.ccPolicy?.error ?? null} reload={loadHosts} onError={onError} />, t("me.rowHostsNote")),
      row(
        "aside",
        "Aside",
        asideWord(aside),
        <div className="me-link">
          <RowSay>{aside ? t("me.asideOn") : t("me.asideOff")}</RowSay>
        </div>,
        t("me.rowAsideNote"),
      ),
      row(
        "glasses",
        t("me.rowGlasses"),
        glassesWord(g2),
        <div className="me-link">
          <RowSay>{t("me.glassesSay")}</RowSay>
          <p className="d-words">
            <a className="d-word" href="#/heard">
              <span className="d-word__text">{t("me.toHeard")}</span>
            </a>
          </p>
        </div>,
      ),
      row("health", t("me.rowHealth"), healthWord(health), health ? <HealthPanel s={health} reload={loadHealth} onError={onError} /> : <RowSay>{t("me.healthMissing")}</RowSay>, t("me.rowHealthNote")),
      row(
        "phone-notify",
        t("me.rowPhoneNotify"),
        healthWord(phoneNotify),
        phoneNotify ? <PhoneNotifyPanel s={phoneNotify} reload={loadPhoneNotify} onError={onError} /> : <RowSay>{t("me.phoneNotifyMissing")}</RowSay>,
        t("me.rowPhoneNotifyNote"),
      ),
      row("mcp", t("me.rowMcp"), mcpWord(mcp), mcp ? <McpPanel m={mcp} reload={loadMcp} onError={onError} /> : <RowSay>{t("me.mcpMissing")}</RowSay>),
      row(
        "push",
        t("me.rowPush"),
        pushWord(push, !!mine && !!push?.devices.some((d) => d.endpoint === mine), pushSupported()),
        push && <PushPanel state={push} mine={mine} onMine={setMine} reload={loadPush} onError={onError} />,
      ),
    ],
    look: [
      row(
        "theme",
        t("me.rowTheme"),
        THEME_WORD[theme],
        <div className="me-link">
          <ChoiceRow
            label={t("me.rowTheme")}
            value={theme}
            items={THEME_CHOICES.map((c) => ({ id: c.id, label: THEME_WORD[c.id], sample: <span className={`me-swatch me-swatch--${c.id}`} aria-hidden="true" /> }))}
            onPick={(c) => {
              setTheme(c as ThemeChoice);
              setThemeState(c as ThemeChoice);
            }}
          />
          <p className="t-caption">{t("me.themeNote")}</p>
        </div>,
      ),
      row(
        "text",
        t("me.rowText"),
        TEXT_WORD[text],
        <div className="me-link">
          <ChoiceRow
            label={t("me.rowText")}
            value={text}
            items={(["normal", "large"] as const).map((s) => ({ id: s, label: TEXT_WORD[s], sample: <span className={`me-textsample me-textsample--${s}`} aria-hidden="true">{t("me.textSample")}</span> }))}
            onPick={(s) => {
              setTextSize(s as TextSize);
              setTextState(s as TextSize);
            }}
          />
        </div>,
      ),
    ],
    agents: [<li key="agents-say" className="me-agents-say">
        <RowSay>{t("me.agentsSay")}</RowSay>
      </li>, ...agentRows],
    account: [
      ...(setup ? [row("setup", t("me.rowSetup"), setupRowValue(setup), <SetupRowPanel status={setup} reload={loadSetup} />, t("me.rowSetupNote"))] : []),
      row(
        "brain",
        t("me.rowBrain"),
        brainWord(brain),
        brain ? <BrainPanel status={brain} reload={loadBrain} onError={onError} /> : <RowSay>{t("me.brainMissing")}</RowSay>,
        t("me.rowBrainNote"),
      ),
      ...(higgs ? [row("higgs", t("me.rowHiggs"), higgs.low ? { word: higgs.value, tone: "seal" as const } : higgs.value, <HiggsDetail m={higgs} />, t("me.rowHiggsNote"))] : []),
    ],
    more: [
      row("policy", t("me.rowPolicy"), policy, settings && <PolicyPanel settings={settings} />, t("me.rowPolicyNote")),
      row("audit", t("me.rowAudit"), auditValue(audit, Date.now()), <AuditPanel rows={audit} />),
      row("version", t("me.rowVersion"), newBuild ? { word: t("me.newVersion"), tone: "seal" } : t("me.latest"), <VersionPanel />),
    ],
  };

  return (
    <Page eyebrow="OTTO" title={t("me.meTitle")} className="me">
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
      <p className="me-foot t-caption">{t("me.foot")}</p>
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
