// 대화 지면 #/heard/talks/<번호> 와 끝난 직후 「방금 대화」 한 장 — docs/design.md §5.5.
//   대화 지면: 머리(시각 범위 눈썹 · 제목 · 「프로젝트에 붙이기」) → 요점(lead) → 회의록(있으면) → 나온 후보(넣기·버리기) → 받아쓴 글(화자 label + body).
//   방금 대화: 제목 · 요점 · 프로젝트 권함(「otto 에 붙이기 · 다른 곳 · 붙이지 않기」) · 후보마다 넣기·버리기.
// 자료: GET /api/insights/talks/:id(정리·원문) · GET /api/talks/:id/candidates(후보) · POST /api/candidates/:id/accept·drop · POST /api/talks/:id/project.
// 후보는 넣기를 눌러야만 할 일·기록이 된다(O-07). 정리가 없으면(짧은 대화·실패) 받아쓴 글만.
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, AuthError, type InsightDetail, type Project } from "../api.ts";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { Chapter, Lead, Page, WordLink, WordLinks } from "../design/index.ts";
import { talkHash } from "../nav.ts";
import { span } from "../talk-lines.ts";
import { onCore } from "./core-events.ts";
import { heardApi } from "./heard-home-model.ts";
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
};
/** 후보 한 줄 아래 글: 「할 일 · 12월 11일 11:00」 */
export function candidateMeta(c: Pick<Candidate, "kind" | "dueDate" | "dueTime" | "projectName">): string {
  const due = c.dueDate ? `${tr("heard.dueDate", { mo: Number(c.dueDate.slice(5, 7)), da: Number(c.dueDate.slice(8, 10)) })}${c.dueTime ? ` ${c.dueTime}` : ""}` : c.dueTime ?? "";
  return [KIND_KO[c.kind], due, c.projectName ?? ""].filter(Boolean).join(" · ");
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
            <span className="t-label heard-cand__done">{c.status === "accepted" ? tr("heard.accepted") : tr("heard.dropped")}</span>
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

export function useTalkDetail(id: number | null, onError: (e: unknown) => void): { t: InsightDetail | null; problem: string | null } {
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
  return { t, problem };
}

/** 상태 없는 몸(시험이 그대로 그린다) */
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
}) {
  const ins = t.insights;
  const rows = recordRows(t.record);
  const decisions = ins?.decisions ?? [];
  const points = ins?.points ?? [];
  const pending = cands?.filter((c) => c.status === "pending").length ?? 0;
  const segs = t.items.reduce((n, x) => n + x.segments.length, 0);
  const LIMIT = 12;
  useT();
  return (
    <Page
      className="heard-talkpage"
      eyebrow={`${dayLabel(t.startedAt)} · ${rangeText(t)}`}
      title={t.title || (t.summary ? t.summary.slice(0, 24) : tr("heard.talk"))}
      label={tr("heard.talk")}
    >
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

      <section className="heard-talkpage__lead" aria-label={tr("heard.leafPoints")}>
        {t.summary ? <Lead>{t.summary}</Lead> : <p className="t-lead heard-quiet">{t.summaryState === "short" ? tr("heard.shortNoPoints") : tr("heard.stillSummarizing")}</p>}
        {t.scene && <p className="t-caption heard-talkpage__scene">{t.scene}</p>}
        {points.length > 0 && (
          <ul className="heard-talkpage__points">
            {points.map((p, i) => (
              <li key={i} className="t-body">
                {p.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(rows.length > 0 || decisions.length > 0) && (
        <Chapter title={t.kind === "meeting" ? tr("heard.notesMeeting") : tr("heard.summary")} id="heard-minutes">
          <dl className="heard-minutes">
            {rows.map((r) => (
              <div key={r.key} className="heard-minutes__row">
                <dt className="t-label">{r.label}</dt>
                <dd className="t-body">{r.values.length > 1 ? r.values.join(" · ") : r.values[0]}</dd>
              </div>
            ))}
            {decisions.length > 0 && !rows.some((r) => r.key === "decided") && (
              <div className="heard-minutes__row">
                <dt className="t-label">{tr("heard.notesDecisions")}</dt>
                <dd className="t-body">{decisions.map((d) => d.text).join(" · ")}</dd>
              </div>
            )}
          </dl>
        </Chapter>
      )}

      {cands && cands.length > 0 && (
        <Chapter title={tr("heard.candidatesFound")} meta={pending ? tr("heard.waitingN", { n: pending }) : tr("heard.allChosen")} id="heard-cands">
          <CandidateRows items={cands} busy={candBusy} act={act} />
        </Chapter>
      )}

      <Chapter title={tr("heard.transcript")} meta={tr("heard.sentences", { n: segs })} id="heard-transcript">
        <Transcript t={t} limit={fullTranscript ? undefined : LIMIT} />
        {!fullTranscript && segs > LIMIT && <WordLinks className="heard-more" items={[{ label: tr("heard.restSentences", { n: segs - LIMIT }), onClick: () => onMore?.() }]} />}
      </Chapter>
    </Page>
  );
}

export function TalkPage({ id, onError }: { id: number; now?: number; onBack?: () => void; onError: (e: unknown) => void }) {
  const { t, problem } = useTalkDetail(id, onError);
  const c = useTalkCandidates(id, onError);
  const [picking, setPicking] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string } | null>(null);
  const [full, setFull] = useState(false);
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
  if (!t)
    return (
      <Page className="heard-talkpage" eyebrow={tr("heard.talk")} title={problem ? tr("heard.talkLoadFailed") : " "} label={tr("heard.talk")}>
        {problem && <p className="t-caption">{problem}</p>}
      </Page>
    );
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
  t: Pick<InsightDetail, "id" | "startedAt" | "endedAt" | "title" | "summary" | "summaryState">;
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
  return (
    <section className="heard-justnow" aria-label={tr("heard.justNow")} data-block="just-now">
      <div className="heard-justnow__head">
        <p className="t-label heard-justnow__eyebrow">
          <span className="heard-justnow__dot" aria-hidden="true" />
          {tr("heard.justNowRange", { range: rangeText(t) })}
        </p>
        <WordLink label={tr("heard.close")} onClick={onClose} />
      </div>
      <a className="heard-justnow__title t-title" href={talkHash(t.id)}>
        {t.title || tr("heard.justEnded")}
      </a>
      {t.summary ? <Lead>{t.summary}</Lead> : <p className="t-lead heard-quiet">{tr("heard.summarizingPoints")}</p>}
      {attached !== undefined ? (
        <p className="t-caption heard-justnow__attached">{attached ? tr("heard.attachedDone", { name: attached }) : tr("heard.notAttached")}</p>
      ) : (
        first && (
          <div className="heard-justnow__project" role="group" aria-label={tr("heard.attachToProject")}>
            <WordLink label={tr("heard.attachToName", { name: first.name })} seal onClick={() => onAttach(first)} />
            <WordLinks
              className="heard-justnow__other"
              items={[
                { label: tr("heard.elsewhere"), onClick: onOther },
                { label: tr("heard.dontAttach"), onClick: () => onAttach(null) },
              ]}
            />
          </div>
        )
      )}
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
  const c = useTalkCandidates(talkId, onError);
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
      cands={c.items}
      candBusy={c.busy}
      act={c.act}
      projects={projects}
      attached={attached}
      onAttach={(p) => void attach(p)}
      onOther={() => void (location.hash = talkHash(talkId))}
      onClose={onClose}
    />
  );
}

export { ymd as kstYmd };
