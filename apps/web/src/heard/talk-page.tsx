// 대화 지면 #/heard/talks/<번호> 와 끝난 직후 「방금 대화」 한 장 — docs/design.md §5.5.
//   대화 지면: 머리(시각 범위 눈썹 · 제목 · 「프로젝트에 붙이기」) → 요점(lead) → 회의록(있으면) → 나온 후보(넣기·버리기) → 받아쓴 글(화자 label + body).
//   방금 대화: 제목 · 요점 · 프로젝트 권함(「otto 에 붙이기 · 다른 곳 · 붙이지 않기」) · 후보마다 넣기·버리기.
// 자료: GET /api/insights/talks/:id(정리·원문) · GET /api/talks/:id/candidates(후보) · POST /api/candidates/:id/accept·drop · POST /api/talks/:id/project.
// 후보는 넣기를 눌러야만 할 일·기록이 된다(O-07). 정리가 없으면(짧은 대화·실패) 받아쓴 글만.
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { Fragment, useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { api, AuthError, type InsightDetail, type Project } from "../api.ts";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { Chapter, Lead, Page, WordLink, WordLinks } from "../design/index.ts";
import { talkHash } from "../nav.ts";
import { span } from "../talk-lines.ts";
import { onCore } from "./core-events.ts";
import { heardApi } from "./heard-home-model.ts";
import { heardApi2 } from "./heard-api.ts";
import { sourceWord } from "./paper.tsx";
import { summaryName } from "../g2-live.ts";
import { t as tr, useT } from "../i18n.ts";

const hm = (iso: string) => localHm(Date.parse(iso));
const ymd = (iso: string) => localDay(Date.parse(iso));
/** 「12월 9일 수」 */
export function dayLabel(iso: string): string {
  const d = wallClock(Date.parse(iso));
  return tr("heard.dayTitle", { mon: tr("heard.months").split(" ")[d.getUTCMonth()] ?? "", d: d.getUTCDate(), w: tr("heard.weekdaysShort").split(" ")[d.getUTCDay()] ?? "" });
}
/** 「11:02–11:40 · 38분」 */
export const rangeText = (t: { startedAt: string; endedAt: string }): string => `${hm(t.startedAt)}–${hm(t.endedAt)} · ${span(t.startedAt, t.endedAt)}`;

/** 정리 v2 record 칸 이름(core talk-insights.ts RECORD_FIELDS 와 같은 낱말) */
// 읽을 때마다 지금 언어(getter)
export const RECORD_LABEL: Record<string, string> = {
  get topic() { return tr("heard.recTopic"); },
  get people() { return tr("heard.recPeople"); },
  get points() { return tr("heard.recPoints"); },
  get decided() { return tr("heard.notesDecisions"); },
  get next() { return tr("heard.recNext"); },
  get did() { return tr("heard.recDid"); },
  get money() { return tr("heard.recMoney"); },
  get advice() { return tr("heard.recAdvice"); },
  get with() { return tr("heard.recWith"); },
  get about() { return tr("heard.recAbout"); },
  get where() { return tr("heard.recWhere"); },
  get what() { return tr("heard.recWhat"); },
  get quotes() { return tr("heard.recQuotes"); },
};
/** record → 보일 칸(빈 칸은 뺀다) */
export function recordRows(r: Record<string, string | string[]> | null | undefined): { key: string; label: string; values: string[] }[] {
  if (!r) return [];
  return Object.entries(r)
    .map(([key, v]) => ({ key, label: RECORD_LABEL[key] ?? key, values: (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean) }))
    .filter((x) => x.values.length > 0);
}

// 읽을 때마다 지금 언어(getter)
const KIND_KO: Record<Candidate["kind"], string> = {
  get todo() { return tr("heard.lensTodo"); },
  get promise() { return tr("heard.candPromise"); },
  get record() { return tr("heard.notesOther"); },
  get decision() { return tr("heard.notesDecisions"); },
  get fact() { return tr("heard.kindFact"); },
  get question() { return tr("heard.kindQuestion"); },
};
/** 후보 한 줄 아래 글: 「할 일 · 12월 11일 11:00」 */
export function candidateMeta(c: Pick<Candidate, "kind" | "dueDate" | "dueTime" | "projectName">): string {
  const due = c.dueDate ? `${tr("heard.dueDate", { mo: Number(c.dueDate.slice(5, 7)), da: Number(c.dueDate.slice(8, 10)) })}${c.dueTime ? ` ${c.dueTime}` : ""}` : c.dueTime ?? "";
  return [KIND_KO[c.kind], due, (c as Partial<Candidate>).tentative ? tr("heard.tentative") : "", c.projectName ?? ""].filter(Boolean).join(" · ");
}

// ───────── 후보 ─────────

export interface CandidateCalls {
  accept(id: number): Promise<void>;
  drop(id: number): Promise<void>;
}

/** 후보 줄: 문장 + caption + 「넣기 · 버리기」. 고른 뒤에는 줄 긋기(버림) 또는 「넣음」 */
export function CandidateRows({ items, busy, act }: { items: Candidate[]; busy: number | null; act: CandidateCalls }) {
  useT();
  return (
    <ul className="heard-cands" data-block="talk-candidates">
      {items.map((c) => (
        <li key={c.id} className={`heard-cand heard-cand--${c.status}`} data-candidate={c.id}>
          <div className="heard-cand__text">
            <span className="t-body heard-cand__line">{c.text}</span>
            <span className="t-caption">{candidateMeta(c)}</span>
          </div>
          {c.status === "pending" ? (
            <WordLinks
              className="heard-cand__acts"
              items={[
                { label: tr("heard.accept"), seal: true, disabled: busy !== null, onClick: () => void act.accept(c.id) },
                { label: tr("heard.drop"), disabled: busy !== null, onClick: () => void act.drop(c.id) },
              ]}
            />
          ) : (
            <span className="t-label heard-cand__done">{c.status === "accepted" ? tr("heard.accepted") : c.status === "later" ? tr("heard.laterTail") : tr("heard.dropped")}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 그 대화의 후보를 읽고 넣기·버리기(버스 candidates.changed 가 오면 다시 읽는다) */
export function useTalkCandidates(talkId: number | null, onError: (e: unknown) => void): { items: Candidate[] | null; busy: number | null; act: CandidateCalls } {
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [key, setKey] = useState(0);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => onCore((e) => e.type === "candidates.changed" && setKey((k) => k + 1)), []);
  useEffect(() => {
    if (talkId === null) return;
    let live = true;
    candidatesApi
      .ofTalk(talkId)
      .then((r) => live && setItems(Array.isArray(r.candidates) ? r.candidates : []))
      .catch((e: unknown) => {
        if (!live) return;
        setItems([]);
        if (e instanceof AuthError) err.current(e);
      });
    return () => {
      live = false;
    };
  }, [talkId, key]);
  const run = useCallback(async (id: number, f: () => Promise<{ candidate: Candidate }>) => {
    setBusy(id);
    try {
      const r = await f();
      setItems((l) => (l ? l.map((x) => (x.id === r.candidate.id ? r.candidate : x)) : l));
    } catch (e) {
      err.current(e);
    } finally {
      setBusy(null);
    }
  }, []);
  return { items, busy, act: { accept: (id) => run(id, () => candidatesApi.accept(id)), drop: (id) => run(id, () => candidatesApi.drop(id)) } };
}

// ───────── 받아쓴 글 ─────────

export function Transcript({ t, limit }: { t: Pick<InsightDetail, "items">; limit?: number | undefined }) {
  const segs = t.items.flatMap((x) => x.segments);
  const shown = limit ? segs.slice(0, limit) : segs;
  useT();
  if (!segs.length) return <p className="t-caption">{tr("heard.transcriptEmpty")}</p>;
  return (
    <ol className="heard-transcript">
      {shown.map((s, i) => {
        const turn = i === 0 || shown[i - 1]!.speaker !== s.speaker;
        return (
          <li key={s.id} className={`heard-transcript__line${turn ? " heard-transcript__line--turn" : ""}`}>
            <span className="t-caption heard-transcript__at">{hm(s.startAt)}</span>
            <span className="heard-transcript__body">
              {turn && s.speaker && <span className="t-label heard-transcript__who">{tr("heard.speaker", { n: s.speaker })}</span>}
              <span className="t-body">{s.text}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ───────── 프로젝트에 붙이기 ─────────

/** 붙일 프로젝트 고르기: 한 줄에 하나(body + hairline), 지금 붙은 것에 인주 점, 맨 아래 「붙이지 않기 · 그만」 */
export function ProjectPickBody({
  projects,
  current,
  busy,
  onPick,
  onCancel,
}: {
  projects: { id: string; name: string; suggested?: boolean }[];
  current: string | null;
  busy: boolean;
  onPick: (p: { id: string; name: string } | null) => void;
  onCancel: () => void;
}) {
  useT();
  return (
    <div className="heard-pick" role="group" aria-label={tr("heard.projectToAttach")}>
      <ul className="heard-pick__list">
        {projects.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={`heard-pick__row${p.id === current ? " heard-pick__row--on" : ""}`}
              aria-pressed={p.id === current}
              disabled={busy}
              data-project={p.id}
              onClick={() => onPick({ id: p.id, name: p.name })}
            >
              <span className="heard-pick__dot" aria-hidden="true" />
              <span className="t-body heard-pick__name">{p.name}</span>
              {p.suggested && <span className="t-caption heard-pick__hint">{tr("heard.ottoSuggests")}</span>}
            </button>
          </li>
        ))}
        {projects.length === 0 && <li className="t-caption heard-pick__none">{tr("heard.noProjects")}</li>}
      </ul>
      <WordLinks
        className="heard-pick__foot"
        items={[
          { label: tr("heard.dontAttach"), disabled: busy, onClick: () => onPick(null) },
          { label: tr("heard.never"), disabled: busy, onClick: onCancel },
        ]}
      />
    </div>
  );
}

function ProjectPick({
  talkId,
  current,
  suggested,
  onDone,
  onCancel,
  onError,
}: {
  talkId: number;
  current: string | null;
  suggested?: { id: string; name: string }[];
  onDone: (p: { id: string; name: string } | null) => void;
  onCancel: () => void;
  onError: (e: unknown) => void;
}) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .projects()
      .then((r) => live && setProjects(r.projects))
      .catch(() => live && setProjects([]));
    return () => {
      live = false;
    };
  }, []);
  const pick = async (p: { id: string; name: string } | null) => {
    setBusy(true);
    try {
      await heardApi.pickProject(talkId, p?.id ?? null);
      onDone(p);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  if (!projects) return null;
  const top = (suggested ?? []).map((p) => ({ ...p, suggested: true }));
  const rest = projects.filter((p) => !top.some((s) => s.id === p.key)).slice(0, 8).map((p) => ({ id: p.key, name: p.name }));
  return <ProjectPickBody projects={[...top, ...rest]} current={current} busy={busy} onPick={(p) => void pick(p)} onCancel={onCancel} />;
}

// ───────── 대화 지면 ─────────

export function useTalkDetail(id: number | null, onError: (e: unknown) => void): { t: InsightDetail | null; problem: string | null; set: Dispatch<SetStateAction<InsightDetail | null>> } {
  const [t, setT] = useState<InsightDetail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const err = useRef(onError);
  err.current = onError;
  const waiting = !!t && (t.insightsState === "pending" || t.summaryState === "pending");
  useEffect(() => {
    if (id === null) return;
    let live = true;
    const load = () =>
      api
        .insightTalk(id)
        .then((x) => live && (setT(x), setProblem(null)))
        .catch((e: unknown) => {
          if (!live) return;
          if (e instanceof AuthError) err.current(e);
          else setProblem(e instanceof Error ? e.message : String(e));
        });
    void load();
    const timer = waiting ? setInterval(() => void load(), 15_000) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, waiting]);
  return { t, problem, set: setT };
}

/** 구간 하나(O-59): 여백 시각 · 명조 소제목 · 회색 정리 · 근거 문장 번호들. 새 정리는 sections, 옛 정리는 points 로 */
export interface TalkSection {
  at: string;
  title: string;
  summary: string;
  refs: number[];
}

/** 구간 목록(순수): sections 가 있으면 그것, 없으면 points(근거 시각 차례). 시각을 모르는 줄은 대화 시작 시각 */
export function talkSections(t: Pick<InsightDetail, "insights" | "startedAt">): TalkSection[] {
  const ins = t.insights;
  if (!ins) return [];
  const xs: TalkSection[] = ins.sections?.length
    ? ins.sections.map((x) => ({ at: x.at ?? x.refs[0]?.at ?? t.startedAt, title: x.title, summary: x.summary, refs: x.refs.map((r) => r.id) }))
    : ins.points.map((p) => ({ at: p.refs[0]?.at ?? t.startedAt, title: "", summary: p.text, refs: p.refs.map((r) => r.id) }));
  return xs.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

type Seg = InsightDetail["items"][number]["segments"][number];

/** 그 구간의 받아쓴 글: 이 구간 시각부터 다음 구간 시각 앞까지 */
export function sectionSegs(segs: readonly Seg[], sections: readonly TalkSection[], i: number): Seg[] {
  const from = i === 0 ? "" : sections[i]!.at;
  const to = sections[i + 1]?.at ?? "￿";
  return segs.filter((s) => s.startAt >= from && s.startAt < to);
}

/** 이름 없는 화자: 알아본 목소리(「v12」, O-63)면 「모르는 목소리 12」, 아니면 「화자 n」 */
const numberName = (speaker: string): string => (speaker.startsWith("v") ? tr("heard.unknownVoice", { n: speaker.slice(1) }) : tr("heard.speaker", { n: speaker }));
/** 화자 이름: 붙인 이름 → 번호 */
export const speakerName = (speaker: string | null, names: Record<string, string> | undefined): string => (speaker ? (names?.[speaker] ?? numberName(speaker)) : "");
/** 함께한 사람 차례: 알아본 이름 → 번호 → 모르는 목소리 */
export function speakerOrder(speakers: string[], names: Record<string, string>): string[] {
  const rank = (s: string) => (names[s] ? 0 : s.startsWith("v") ? 2 : 1);
  return [...speakers].sort((a, b) => rank(a) - rank(b) || Number(a.replace("v", "")) - Number(b.replace("v", "")));
}

/** 받아쓴 글 줄(근거 문장은 인주 괘선 + 「근거」) */
export function SegLines({ segs, refs, names, focus }: { segs: readonly Seg[]; refs?: ReadonlySet<number>; names?: Record<string, string> | undefined; focus?: number | null }) {
  useT();
  if (!segs.length) return <p className="t-caption">{tr("heard.transcriptEmpty")}</p>;
  return (
    <ol className="hp-raw">
      {segs.map((s, i) => {
        const turn = i === 0 || segs[i - 1]!.speaker !== s.speaker;
        const ref = refs?.has(s.id) || focus === s.id;
        return (
          <li key={s.id} id={`seg-${s.id}`} className={`hp-raw__line${ref ? " is-ref" : ""}${focus === s.id ? " is-focus" : ""}`} data-seg={s.id}>
            <span className="hp-raw__at">
              {hm(s.startAt)}
              {turn && s.speaker && <em>{speakerName(s.speaker, names)}</em>}
            </span>
            <span className="hp-raw__text">
              {s.text}
              {ref && <span className="hp-raw__ref">{tr("heard.refMark")}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 이름 없는 목소리 한 개의 이 대화 속 모습: 몇 마디 · 가장 긴 한 마디 */
export interface VoiceInTalk {
  lines: number;
  sample: string;
}
/** 화자마다 이 대화에서 몇 마디 했나 · 가장 긴 한 마디(이름 붙일 때 짐작 거리) */
export function voicesInTalk(segs: readonly { speaker: string | null; text: string }[]): Record<string, VoiceInTalk> {
  const out: Record<string, VoiceInTalk> = {};
  for (const s of segs) {
    if (!s.speaker) continue;
    const v = (out[s.speaker] ??= { lines: 0, sample: "" });
    v.lines += 1;
    if (s.text.length > v.sample.length) v.sample = s.text;
  }
  return out;
}
/** 이름 칸에 먼저 보일 목소리: 2마디 넘게 한 목소리(많이 한 순). 나머지는 접어 둔다 */
export const MANY_LINES = 3;

/**
 * 「함께: 나 · 민서 · 모르는 목소리 12개 — 이름 붙이기」(2026-12-17 사용자 「모르는 목소리 다 표시하는 게 맞냐? 00개라고 하면 되지」).
 * 펼치면 이름 없는 목소리마다 소리(알아본 목소리 v… 는 목소리 조각 wav)·이 대화의 한 마디·이름 칸(사용자 「소리도 못 듣는데 어떻게 이름 붙이냐」).
 */
export function Byline({ speakers, names, voices, clips, naming, onToggle, onName }: { speakers: string[]; names: Record<string, string>; voices?: Record<string, VoiceInTalk>; clips?: Record<string, { text: string; cut: boolean }> | undefined; naming: boolean; onToggle: () => void; onName?: ((speaker: string, name: string) => void) | undefined }) {
  useT();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [more, setMore] = useState(false);
  if (!speakers.length) return null;
  const named = speakers.filter((sp) => names[sp]);
  const unnamed = speakers.filter((sp) => !names[sp]);
  const lines = (sp: string) => voices?.[sp]?.lines ?? 0;
  const byLines = [...speakers].sort((a, b) => lines(b) - lines(a));
  const main = byLines.filter((sp) => lines(sp) >= MANY_LINES || names[sp]);
  const rest = byLines.filter((sp) => !main.includes(sp));
  const shown = more || main.length === 0 ? byLines : main;
  return (
    <div className="hp-byline" data-block="speakers">
      <p className="hp-byline__line">
        <span>{tr("heard.together")}</span>{" "}
        {named.map((sp, i) => (
          <span key={sp} className="hp-byline__name">
            {i > 0 && " · "}
            {names[sp]}
          </span>
        ))}
        {unnamed.length > 0 && (
          <span className="hp-byline__num">
            {named.length > 0 && " · "}
            {tr("heard.unnamedCount", { n: unnamed.length })}
          </span>
        )}
        <span aria-hidden="true"> — </span>
        <WordLink label={naming ? tr("heard.namingDone") : tr("heard.nameSpeakers")} onClick={onToggle} />
      </p>
      {naming && (
        <ul className="hp-byline__form">
          {shown.map((sp) => (
            <li key={sp} className="hp-voice">
              <div className="hp-voice__head">
                <span className="t-caption">{numberName(sp)}</span>
                <span className="t-caption hp-voice__n">{tr("heard.voiceLines", { n: lines(sp) })}</span>
              </div>
              {sp.startsWith("v") ? (
                <>
                  <audio className="hp-voice__audio" controls preload="none" src={`/api/g2/voices/heard/${sp.slice(1)}/audio`} />
                  {clips?.[sp] && (
                    <p className="hp-voice__sample">
                      <span className="t-caption hp-voice__tag">{tr("heard.voiceClipSays")}</span> 「{clips[sp]!.text}
                      {clips[sp]!.cut ? "…" : ""}」
                    </p>
                  )}
                </>
              ) : (
                <p className="t-caption hp-voice__noclip">{tr("heard.voiceNoClip")}</p>
              )}
              {voices?.[sp]?.sample && voices[sp]!.sample !== clips?.[sp]?.text && (
                <p className="hp-voice__sample hp-voice__sample--talk">
                  <span className="t-caption hp-voice__tag">{tr("heard.voiceTalkSays")}</span> 「{voices[sp]!.sample}」
                </p>
              )}
              <div className="hp-voice__name">
                <input
                  className="d-field__input hp-byline__input"
                  value={draft[sp] ?? names[sp] ?? ""}
                  maxLength={20}
                  aria-label={tr("heard.speakerNameOf", { n: sp.replace("v", "") })}
                  onChange={(e) => setDraft((d) => ({ ...d, [sp]: e.target.value }))}
                />
                <WordLink label={tr("heard.save")} disabled={(draft[sp] ?? names[sp] ?? "") === (names[sp] ?? "")} onClick={() => onName?.(sp, (draft[sp] ?? "").trim())} />
              </div>
            </li>
          ))}
          {!more && main.length > 0 && rest.length > 0 && (
            <li className="hp-voice__more">
              <WordLink label={tr("heard.voicesMore", { n: rest.length })} onClick={() => setMore(true)} />
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

const whoWord = (who: string) => (who === "me" ? tr("heard.nameMe") : who === "other" ? tr("heard.whoOther") : "");

/** 상태 없는 몸(시험이 그대로 그린다) — d1 「한 대화」 */
export function TalkPageBody({
  t,
  cands,
  candBusy = null,
  act,
  picking = false,
  attached = null,
  onPick,
  pickSlot,
  fullTranscript = false,
  onMore,
  focus = null,
  naming = false,
  onNaming,
  onName,
  retrying = false,
  onRetry,
}: {
  t: InsightDetail;
  cands: Candidate[] | null;
  candBusy?: number | null;
  act: CandidateCalls;
  picking?: boolean;
  attached?: string | null;
  onPick?: () => void;
  pickSlot?: ReactNode;
  fullTranscript?: boolean;
  onMore?: () => void;
  /** ?seg=<번호> — 그 문장이 든 구간을 펼치고 표시 */
  focus?: number | null;
  naming?: boolean;
  onNaming?: () => void;
  onName?: (speaker: string, name: string) => void;
  retrying?: boolean;
  onRetry?: () => void;
}) {
  useT();
  const ins = t.insights;
  const rows = recordRows(t.record).filter((r) => r.key !== "points" && !(r.key === "decided" && (ins?.decisions.length ?? 0) > 0));
  const decisions = ins?.decisions ?? [];
  const todos = ins?.todos ?? [];
  const questions = ins?.questions ?? [];
  const facts = ins?.facts ?? [];
  const sections = talkSections(t);
  const segs = t.items.flatMap((x) => x.segments);
  const names = t.speakers ?? {};
  const speakers = speakerOrder([...new Set(segs.map((s) => s.speaker).filter((x): x is string => !!x))], names);
  const pending = cands?.filter((c) => c.status === "pending").length ?? 0;
  const tentative = new Set((cands ?? []).filter((c) => c.tentative).map((c) => c.text));
  const focusSection = focus === null ? -1 : sections.findIndex((_, i) => sectionSegs(segs, sections, i).some((s) => s.id === focus));
  const [open, setOpen] = useState<Set<number>>(() => new Set(focusSection >= 0 ? [focusSection] : []));
  const toggle = (i: number) => setOpen((o) => (o.has(i) ? new Set([...o].filter((x) => x !== i)) : new Set([...o, i])));
  const src = t.source ? sourceWord(t.source) : "";
  const meeting = t.kind === "meeting";
  // 정리 이름: 회의면 「회의록」, 아니면 「대화 요약」(2026-12-15 사용자). 눈썹은 갈래 낱말 「회의」만
  const sumName = summaryName(meeting);
  const eyebrow = [`${dayLabel(t.startedAt)} · ${rangeText(t)}`, src, meeting ? tr("heard.kindMeeting") : ""].filter(Boolean).join(" · ");
  const LIMIT = 12;
  const showTranscript = fullTranscript || sections.length === 0 || (focus !== null && focusSection < 0);
  return (
    <Page className="hp heard-talkpage" eyebrow={eyebrow} title={t.title || (t.summary ? t.summary.slice(0, 24) : tr("heard.talk"))} label={tr("heard.talk")}>
      <Byline speakers={speakers} names={names} voices={voicesInTalk(segs)} clips={t.voiceClips} naming={naming} onToggle={() => onNaming?.()} onName={onName} />
      <div className="heard-talkpage__attach">
        {picking ? (
          <p className="t-label heard-talkpage__picking">{tr("heard.projectToAttach")}</p>
        ) : attached ? (
          <p className="heard-talkpage__attached">
            <span className="heard-pick__dot heard-pick__dot--on" aria-hidden="true" />
            <span className="t-caption">{tr("heard.attachedTo", { name: attached })}</span>
            <WordLink label={tr("heard.change")} onClick={() => onPick?.()} />
          </p>
        ) : (
          <WordLink label={tr("heard.attachToProject")} onClick={() => onPick?.()} />
        )}
      </div>
      {picking && pickSlot}

      <p className="hp-legend hp-legend--talk" aria-hidden="true">
        <span>
          <i className="hp-k1">{tr("heard.legendBlack")}</i> {tr("heard.legendHeard")}
        </span>
        <span>
          <i className="hp-k2">{tr("heard.legendGray")}</i> {tr("heard.legendOtto")}
        </span>
      </p>

      <section className="heard-talkpage__lead" aria-label={sumName} data-summary={meeting ? "minutes" : "talk"}>
        <h2 className="t-label heard-talkpage__sumname">{sumName}</h2>
        {t.summary ? (
          <p className="hp-talk-ai">{t.summary}</p>
        ) : (
          <p className="t-lead heard-quiet">{retrying ? tr("heard.stillSummarizing") : t.summaryState === "short" ? tr("heard.shortNoPoints") : tr("heard.stillSummarizing")}</p>
        )}
        {t.scene && <p className="t-caption heard-talkpage__scene">{t.scene}</p>}
      </section>

      {(decisions.length > 0 || todos.length > 0 || questions.length > 0 || facts.length > 0 || rows.length > 0) && (
        <dl className="hp-box" data-block="box-score" id="heard-minutes">
          {rows.map((r) => (
            <Fragment key={r.key}>
              <dt>{r.label}</dt>
              <dd>{r.values.length > 1 ? r.values.join(" · ") : r.values[0]}</dd>
            </Fragment>
          ))}
          {decisions.length > 0 && (
            <>
              <dt>{tr("heard.notesDecisions")}</dt>
              <dd>
                {decisions.map((d, i) => (
                  <span key={i} className="hp-box__line">
                    {d.text}
                  </span>
                ))}
              </dd>
            </>
          )}
          {todos.length > 0 && (
            <>
              <dt>{tr("heard.notesTodos")}</dt>
              <dd>
                {todos.map((d, i) => (
                  <span key={i} className="hp-box__line">
                    <span className="hp-box__mine">{d.text}</span>
                    {tentative.has(d.text) && <span className="hp-box__tent">{tr("heard.tentative")}</span>}
                    <span className="hp-box__who">{[whoWord(d.who), d.due ? tr("heard.dueDate", { mo: Number(d.due.slice(5, 7)), da: Number(d.due.slice(8, 10)) }) : ""].filter(Boolean).join(" · ")}</span>
                  </span>
                ))}
              </dd>
            </>
          )}
          {questions.length > 0 && (
            <>
              <dt>{tr("heard.qa")}</dt>
              <dd>
                {questions.map((q, i) => (
                  <span key={i} className="hp-box__line">
                    {q.text} → {q.answer ?? tr("heard.noAnswer")}
                  </span>
                ))}
              </dd>
            </>
          )}
          {facts.length > 0 && (
            <>
              <dt>{tr("heard.kindFact")}</dt>
              <dd>
                {facts.map((f, i) => (
                  <span key={i} className="hp-box__line">
                    {f.text}
                  </span>
                ))}
              </dd>
            </>
          )}
        </dl>
      )}

      {sections.length > 0 && (
        <section className="hp-sect" data-block="sections" aria-label={tr("heard.sectionsTitle")}>
          <div className="hp-sect__head">
            <h2 className="hp-sect__title">{tr("heard.sectionsN", { n: sections.length })}</h2>
            <span className="t-caption">{tr("heard.transcriptN", { n: segs.length })}</span>
          </div>
          {sections.map((x, i) => {
            const mine = sectionSegs(segs, sections, i);
            const isOpen = open.has(i);
            return (
              <article key={i} className="hp-part" data-section={i}>
                <span className="hp-part__time">{hm(x.at)}</span>
                <div className="hp-part__body">
                  {x.title && <h3 className="hp-part__head">{x.title}</h3>}
                  <p className="hp-part__ai">
                    {x.summary}
                    {mine.length > 0 && (
                      <button type="button" className={`hp-src${isOpen ? " is-on" : ""}`} aria-expanded={isOpen} onClick={() => toggle(i)}>
                        {isOpen ? tr("heard.rawClose") : tr("heard.raw")}
                      </button>
                    )}
                  </p>
                  {isOpen && <SegLines segs={mine} refs={new Set(x.refs)} names={names} focus={focus} />}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {cands && cands.length > 0 && (
        <Chapter title={tr("heard.harvested")} meta={pending ? tr("heard.waitingN", { n: pending }) : tr("heard.allChosen")} id="heard-cands">
          <CandidateRows items={cands} busy={candBusy} act={act} />
        </Chapter>
      )}

      {showTranscript && (
        <Chapter title={tr("heard.transcript")} meta={tr("heard.sentences", { n: segs.length })} id="heard-transcript">
          <SegLines segs={fullTranscript || focus !== null ? segs : segs.slice(0, LIMIT)} names={names} focus={focus} />
          {!fullTranscript && focus === null && segs.length > LIMIT && <WordLinks className="heard-more" items={[{ label: tr("heard.restSentences", { n: segs.length - LIMIT }), onClick: () => onMore?.() }]} />}
        </Chapter>
      )}

      <WordLinks
        className="hp-end"
        items={[
          ...(t.canRetry && !retrying ? [{ label: tr("heard.retrySummary"), onClick: () => onRetry?.() }] : []),
          ...(!showTranscript ? [{ label: tr("heard.transcriptAll"), onClick: () => onMore?.() }] : []),
        ]}
      />
      {(t.prev || t.next) && (
        <nav className="hp-nextprev" aria-label={tr("heard.talks")}>
          {t.prev ? (
            <a href={talkHash(t.prev.id)} data-prev={t.prev.id}>
              {tr("heard.prevTalk", { time: hm(t.prev.startedAt) })}
              <b>{t.prev.title ?? tr("heard.talk")}</b>
            </a>
          ) : (
            <span />
          )}
          {t.next && (
            <a href={talkHash(t.next.id)} data-next={t.next.id}>
              {tr("heard.nextTalk", { time: hm(t.next.startedAt) })}
              <b>{t.next.title ?? tr("heard.talk")}</b>
            </a>
          )}
        </nav>
      )}
    </Page>
  );
}

export function TalkPage({ id, focus = null, onError }: { id: number; focus?: number | null; now?: number; onBack?: () => void; onError: (e: unknown) => void }) {
  const { t, problem, set } = useTalkDetail(id, onError);
  const c = useTalkCandidates(id, onError);
  const [picking, setPicking] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string } | null>(null);
  const [full, setFull] = useState(false);
  const [naming, setNaming] = useState(false);
  const [retrying, setRetrying] = useState(false);
  useT();
  // 지금 붙은 프로젝트(회의 기록의 projectId → 이름)
  useEffect(() => {
    let live = true;
    Promise.all([heardApi.meetings(), api.projects()])
      .then(([m, p]) => {
        const pid = m.meetings.find((x) => x.groupId === id)?.projectId ?? null;
        const name = pid ? p.projects.find((x) => x.key === pid)?.name : null;
        if (live && pid && name) setAttached((a) => a ?? { id: pid, name });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  // ?seg= 로 왔으면 그 문장으로 굴린다
  useEffect(() => {
    if (!t || focus === null) return;
    const el = document.getElementById(`seg-${focus}`);
    el?.scrollIntoView({ block: "center" });
  }, [t, focus]);
  if (!t)
    return (
      <Page className="heard-talkpage" eyebrow={tr("heard.talk")} title={problem ? tr("heard.talkLoadFailed") : " "} label={tr("heard.talk")}>
        {problem && <p className="t-caption">{problem}</p>}
      </Page>
    );
  const name = (speaker: string, n: string) =>
    void heardApi2
      .nameSpeaker(id, speaker, n)
      // 목소리(v번호)를 고치면 문장에 붙은 번호도 바뀐다 — 다시 읽는다
      .then((r) => (speaker.startsWith("v") ? api.insightTalk(id).then((x) => set(x)) : set((x) => (x ? { ...x, speakers: r.speakers } : x))))
      .catch(onError);
  const retry = () => {
    setRetrying(true);
    void heardApi2.retry(id).catch((e: unknown) => {
      setRetrying(false);
      onError(e);
    });
  };
  return (
    <TalkPageBody
      t={t}
      cands={c.items}
      candBusy={c.busy}
      act={c.act}
      picking={picking}
      attached={attached?.name ?? null}
      onPick={() => setPicking((v) => !v)}
      pickSlot={
        <ProjectPick
          talkId={id}
          current={attached?.id ?? null}
          onError={onError}
          onCancel={() => setPicking(false)}
          onDone={(p) => {
            setPicking(false);
            setAttached(p);
          }}
        />
      }
      fullTranscript={full}
      onMore={() => setFull(true)}
      focus={focus}
      naming={naming}
      onNaming={() => setNaming((v) => !v)}
      onName={name}
      retrying={retrying}
      onRetry={retry}
    />
  );
}

// ───────── 방금 대화 ─────────

/** 끝난 직후 한 장(상태 없는 몸) */
export function JustNowBody({
  t,
  cands,
  candBusy = null,
  act,
  projects,
  attached,
  onAttach,
  onOther,
  onClose,
}: {
  t: Pick<InsightDetail, "id" | "startedAt" | "endedAt" | "title" | "summary" | "summaryState"> & Partial<Pick<InsightDetail, "source" | "kind">>;
  cands: Candidate[] | null;
  candBusy?: number | null;
  act: CandidateCalls;
  /** 권하는 프로젝트(없으면 권함 줄을 그리지 않는다) */
  projects: { id: string; name: string }[];
  attached: string | null | undefined;
  onAttach: (p: { id: string; name: string } | null) => void;
  onOther: () => void;
  onClose: () => void;
}) {
  const pending = cands?.filter((c) => c.status === "pending") ?? [];
  const first = projects[0];
  useT();
  const kicker = [tr("heard.justShort"), rangeText(t), sourceWord((t as Partial<InsightDetail>).source), (t as Partial<InsightDetail>).kind === "meeting" ? tr("heard.kindMeeting") : ""].filter(Boolean).join(" · ");
  return (
    <section className="hp-lead heard-justnow" aria-label={tr("heard.justNow")} data-block="just-now">
      <div className="hp-lead__head">
        <p className="hp-kicker hp-kicker--seal">{kicker}</p>
        <WordLink label={tr("heard.close")} onClick={onClose} />
      </div>
      <a className="hp-lead__title heard-justnow__title" href={talkHash(t.id)}>
        {t.title || tr("heard.justEnded")}
      </a>
      {t.summary ? <p className="hp-lead__ai">{t.summary}</p> : <p className="hp-lead__ai heard-quiet">{tr("heard.summarizingPoints")}</p>}
      {attached !== undefined ? (
        <p className="t-caption heard-justnow__attached">{attached ? tr("heard.attachedDone", { name: attached }) : tr("heard.notAttached")}</p>
      ) : null}
      <WordLinks
        className="heard-justnow__project"
        items={[
          ...(attached === undefined && first
            ? [
                { label: tr("heard.attachToName", { name: first.name }), seal: true, onClick: () => onAttach(first) },
                { label: tr("heard.elsewhere"), onClick: onOther },
                { label: tr("heard.dontAttach"), onClick: () => onAttach(null) },
              ]
            : []),
          // 붙일 곳을 묻는 동안은 제목이 곧 링크 — 낱말 줄을 한 줄로 둔다(폰 첫 화면에 대화 줄이 들어오게)
          ...(attached === undefined && first ? [] : [{ label: (t as Partial<InsightDetail>).kind === "meeting" ? tr("heard.readMinutes") : tr("heard.readTalk"), href: talkHash(t.id) }]),
        ]}
      />
      {pending.length > 0 && (
        <div className="heard-justnow__cands">
          <p className="t-label">{tr("heard.candidatesN", { n: pending.length })}</p>
          <CandidateRows items={pending} busy={candBusy} act={act} />
        </div>
      )}
    </section>
  );
}

/** 방금 대화(훅): 정리·후보를 읽고 프로젝트 권함을 처리한다 */
export function JustNow({ talkId, projects, onError, onClose }: { talkId: number; projects: { id: string; name: string }[]; onError: (e: unknown) => void; onClose: () => void }) {
  const { t } = useTalkDetail(talkId, onError);
  const [attached, setAttached] = useState<string | null | undefined>(undefined);
  if (!t) return null;
  const attach = async (p: { id: string; name: string } | null) => {
    try {
      if (p) await heardApi.pickProject(talkId, p.id);
      setAttached(p ? p.name : null);
    } catch (e) {
      onError(e);
    }
  };
  return (
    <JustNowBody
      t={t}
      cands={null}
      act={NO_CANDS}
      projects={projects}
      attached={attached}
      onAttach={(p) => void attach(p)}
      onOther={() => void (location.hash = talkHash(talkId))}
      onClose={onClose}
    />
  );
}

/** 방금 대화의 후보는 지면 끝 「오늘 고를 것」에서 고른다(O-59 — 한 곳에서만) */
const NO_CANDS: CandidateCalls = { accept: async () => {}, drop: async () => {} };

export { ymd as kstYmd };
