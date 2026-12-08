// OTTO의 머리 설정 › 기억 (docs/ui-redesign.md §3.3, MEMORY-DESIGN §7): "OTTO가 무엇을 알고 있나"에 답하는 한 화면. 위 칸 바꾸기 세 개.
//   - 기억: 찾기 → 새로 기억한 것(최근 7일, 누가) → 종류별 사실(접기) → 더는 아님(닫힌 것). 사실 줄을 누르면 고치기·더는 아님·잊기.
//           답 아래 "기억:" 칩은 #/settings/memory?fact=<id> 로 그 사실을 펼친다.
//   - 지금 챙기는 것: 작업 기억(L1 — OTTO가 늘 보는 것) 보기·고치기, 핵심 기억 파일(L0) 고치기(글자 수 경고).
//   - 정리 기록: 마지막 쉴 때 정리 + 지금 정리, 하루 요약(최근 14일), 교대 기록 + 지금 교대, 기록 잠깐 멈춤.
// 모양(리디자인 S2c): 칸 바꾸기는 탭, 묶음 제목 + 카드, 불러오는 동안 자리 상자, 결과(고침·잊음·저장)는 토스트 한마디.
import { useCallback, useEffect, useState } from "react";
import { api, type Fact, type MemoryData, type OttoShift, type OttoWorking } from "./api.ts";
import { FACT_DONE, groupByKind, KIND, recentFacts, runFactOp, whoLabel, type FactOp } from "./memory.ts";
import { fullTime, None } from "./mo-parts.tsx";
import type { MemoryPane } from "./nav.ts";
import { Badge } from "./design/legacy/legacy-ui.tsx";
import { Button } from "./ui/button.tsx";
import { SectionTitle } from "./design/legacy/legacy-ui.tsx";
import { Icon } from "./ui/icon.tsx";
import { Callout, Empty, Skeleton } from "./ui/notice.tsx";
import { Tabs } from "./design/legacy/legacy-ui.tsx";
import { toast } from "./ui/toast.tsx";
import { Dictate } from "./dictate-button.tsx";

/** 핵심 기억이 이보다 크면 줄이자고 알린다(늘 시스템 지시에 들어간다 — 약 2천 토큰) */
const CORE_WARN_CHARS = 6000;
const SAID: Record<string, string> = { other: "다른 사람이 한 말", unknown: "누가 한 말인지 모름" };
const SHIFT_REASON: Record<string, string> = { start: "처음", tokens: "대화가 길어짐", daily: "새벽", deploy: "업데이트", compact: "압축 직전", manual: "직접" };
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const whenKo = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

const PANES: { id: MemoryPane; label: string; hash: string }[] = [
  { id: "facts", label: "기억", hash: "#/settings/memory" },
  { id: "working", label: "지금 챙기는 것", hash: "#/settings/memory?pane=working" },
  { id: "log", label: "정리 기록", hash: "#/settings/memory?pane=log" },
];

/** 결과 한마디(토스트). 실패는 App 의 오류 토스트로 */
function done(title: string, body?: string) {
  toast(title, { tone: "success", ...(body ? { body } : {}) });
}

function FactRow({ f, initiallyOpen, onChange, onError }: { f: Fact; initiallyOpen: boolean; onChange: () => void; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(f.text);
  const [subject, setSubject] = useState(f.subject);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (o: FactOp) => {
    setBusy(true);
    const r = await runFactOp(api, f, o);
    setBusy(false);
    if (!r.ok) return onError(r.error);
    done(r.title, r.body);
    if (o.op === "edit") setEditing(false);
    onChange();
  };
  return (
    <li className={`fact ${f.validTo ? "fact--closed" : ""} ${initiallyOpen ? "fact--focus" : ""}`} id={`fact-${f.id}`}>
      <button type="button" className="fact__open" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="fact__meta">
          <Badge tone={f.validTo ? "muted" : "accent"} className="fact__kind">
            {KIND[f.kind] ?? f.kind}
          </Badge>
          {f.subject && <span className="fact__subject">{f.subject}</span>}
          <span className="fact__dim num">
            <time dateTime={f.createdAt} title={fullTime(f.createdAt)}>
              {day(f.createdAt)}
            </time>{" "}
           , {whoLabel(f)}
            {SAID[f.saidBy] ? `, ${SAID[f.saidBy]}` : ""}
            {f.validTo ? `, ${day(f.validTo)}에 닫힘` : ""}
          </span>
          <Icon name={open ? "chevronUp" : "chevronDown"} size={16} className="fact__chev" />
        </span>
        {!editing && <span className="fact__text">{f.text}</span>}
      </button>
      {editing && (
        <form
          className="fact__edit"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ op: "edit", text, subject });
          }}
        >
          <input className="mo-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="대상(예: 엄마)" aria-label="대상" />
          <Dictate><textarea className="mo-input" value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="사실" /></Dictate>
          <div className="fact__actions">
            <Button type="submit" variant="primary" size="sm" icon="check" busy={busy} disabled={!text.trim()}>
              저장
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              그만두기
            </Button>
          </div>
        </form>
      )}
      {open && !editing && (
        <div className="fact__actions">
          <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(true)}>
            고치기
          </Button>
          {!f.validTo && (
            <Button size="sm" variant="ghost" icon="clock" disabled={busy} onClick={() => void run({ op: "close" })}>
              더는 아님
            </Button>
          )}
          {confirmDelete ? (
            <>
              <Button size="sm" variant="danger" icon="trash" busy={busy} onClick={() => void run({ op: "forget" })}>
                정말 잊기
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                그만두기
              </Button>
            </>
          ) : (
            <Button size="sm" variant="danger-ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
              잊기
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function CoreFile({ name, content, onSaved, onError }: { name: string; content: string; onSaved: () => void; onError: (e: unknown) => void }) {
  const [text, setText] = useState(content);
  const [saving, setSaving] = useState(false);
  useEffect(() => setText(content), [content]);
  return (
    <div className="ui-card corefile">
      <div className="ui-card__head">
        <h4 className="ui-card__title">
          <Icon name="file" size={16} />
          {name}
        </h4>
        <span className="mo-dim num">{content.length.toLocaleString()}자</span>
      </div>
      <div className="ui-card__body">
        <Dictate><textarea className="mo-input" value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(14, Math.max(3, text.split("\n").length + 1))} aria-label={`핵심 기억 ${name}`} /></Dictate>
        {text !== content && (
          <div className="fact__actions">
            <Button
              variant="primary"
              size="sm"
              icon="check"
              busy={saving}
              onClick={() => {
                setSaving(true);
                api
                  .memoryCore(name, text)
                  .then(() => {
                    done("핵심 기억을 저장했습니다", name);
                    onSaved();
                  })
                  .catch(onError)
                  .finally(() => setSaving(false));
              }}
            >
              저장
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setText(content)}>
              되돌리기
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MemoryView({ pane, factId, refreshKey, onError }: { pane: MemoryPane; factId: number | null; refreshKey: number; onError: (e: unknown) => void }) {
  const [data, setData] = useState<MemoryData | null>(null);
  const [failed, setFailed] = useState(false);
  const [mind, setMind] = useState<{ working: OttoWorking | null; shifts: OttoShift[] } | null>(null);
  const load = useCallback(
    () =>
      api
        .memory()
        .then((d) => {
          setData(d);
          setFailed(false);
        })
        .catch((e: unknown) => {
          setFailed(true);
          onError(e);
        }),
    [onError],
  );
  const loadMind = useCallback(() => api.ottoShifts().then(setMind).catch(onError), [onError]);
  useEffect(() => {
    void load();
    void loadMind();
  }, [load, loadMind, refreshKey]);

  return (
    <div className="page memory mo-mem">
      <div className="memory__column">
        <Tabs
          label="OTTO의 머리 칸"
          items={PANES.map((p) => ({ id: p.id, label: p.label, controls: "memory-pane" }))}
          value={pane}
          onChange={(id) => {
            location.hash = PANES.find((p) => p.id === id)!.hash;
          }}
          className="memory__seg"
        />
        <div id="memory-pane" role="tabpanel" className="mo-mem__pane">
          {!data ? (
            failed ? (
              <Empty
                icon="alert"
                title="기억을 불러오지 못했습니다"
                actions={
                  <Button icon="refresh" onClick={() => void load()}>
                    다시 시도
                  </Button>
                }
              />
            ) : (
              <div className="mo-mem__loading" role="status" aria-label="기억 불러오는 중">
                <Skeleton height={44} label="" />
                <Skeleton height={120} label="" />
                <Skeleton height={120} label="" />
              </div>
            )
          ) : pane === "facts" ? (
            <FactsPane data={data} factId={factId} reload={() => void load()} onError={onError} />
          ) : pane === "working" ? (
            <WorkingPane data={data} working={mind?.working ?? null} reload={() => void load()} reloadMind={() => void loadMind()} onError={onError} />
          ) : (
            <LogPane data={data} shifts={mind?.shifts ?? null} reload={() => void load()} reloadMind={() => void loadMind()} onError={onError} />
          )}
        </div>
      </div>
    </div>
  );
}

function FactsPane({ data, factId, reload, onError }: { data: MemoryData; factId: number | null; reload: () => void; onError: (e: unknown) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Fact[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newFact, setNewFact] = useState({ kind: "person", subject: "", text: "" });
  // 찾기: 0.3초 모아서(닫힌 것도 같이)
  useEffect(() => {
    if (!q.trim()) {
      setFound(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api
        .memoryFacts(q.trim(), true)
        .then((r) => setFound(r.facts))
        .catch(onError)
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, onError]);
  // 기억 칩에서 왔으면 그 사실로
  useEffect(() => {
    if (factId === null) return;
    const t = setTimeout(() => document.getElementById(`fact-${factId}`)?.scrollIntoView({ block: "center" }), 120);
    return () => clearTimeout(t);
  }, [factId]);

  const row = (f: Fact) => <FactRow key={`${f.id}-${f.text}-${f.subject}-${f.validTo ?? ""}`} f={f} initiallyOpen={f.id === factId} onChange={reload} onError={onError} />;
  const recent = recentFacts(data.facts, Date.now());
  const groups = groupByKind(data.facts);
  const closedHasFocus = data.closed.some((f) => f.id === factId);

  return (
    <>
      <div className="memory__tools">
        <label className="mo-search">
          <Icon name="search" size={16} />
          <input className="mo-input mo-search__input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기(예: 엄마, 회의, 수진)" aria-label="기억 찾기" />
        </label>
        <Button icon={adding ? "x" : "plus"} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          {adding ? "그만두기" : "더하기"}
        </Button>
      </div>
      {adding && (
        <form
          className="ui-card fact__edit memory__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newFact.text.trim()) return;
            setSaving(true);
            api
              .memoryAdd({ ...newFact, text: newFact.text.trim(), subject: newFact.subject.trim() })
              .then(() => {
                done(FACT_DONE.add, newFact.text.trim());
                setNewFact({ kind: newFact.kind, subject: "", text: "" });
                setAdding(false);
                reload();
              })
              .catch(onError)
              .finally(() => setSaving(false));
          }}
        >
          <select className="mo-input" value={newFact.kind} onChange={(e) => setNewFact({ ...newFact, kind: e.target.value })} aria-label="종류">
            {Object.entries(KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input className="mo-input" value={newFact.subject} onChange={(e) => setNewFact({ ...newFact, subject: e.target.value })} placeholder="대상(예: 엄마)" aria-label="대상" />
          <Dictate><textarea className="mo-input" value={newFact.text} onChange={(e) => setNewFact({ ...newFact, text: e.target.value })} rows={2} placeholder="사실 한 문장" aria-label="사실" /></Dictate>
          <div className="fact__actions">
            <Button type="submit" variant="primary" size="sm" icon="plus" busy={saving} disabled={!newFact.text.trim()}>
              더하기
            </Button>
          </div>
        </form>
      )}

      {q.trim() ? (
        <section className="mo-sec" aria-labelledby="mem-found">
          <SectionTitle icon="search" id="mem-found">
            찾은 기억{found ? ` ${found.length}개` : ""}
          </SectionTitle>
          {found === null || searching ? (
            <Skeleton lines={3} height={44} label="찾는 중" />
          ) : found.length === 0 ? (
            <div className="ui-card mo-list">
              <None icon="search">찾은 기억이 없습니다.</None>
            </div>
          ) : (
            <ul className="ui-card facts">{found.map(row)}</ul>
          )}
        </section>
      ) : data.facts.length === 0 && data.closed.length === 0 ? (
        <Empty icon="sparkle" title="아직 사실 기록이 없습니다">
          OTTO와 이야기하면 오래 쓸 사실을 하나씩 기억합니다. 직접 더할 수도 있습니다.
        </Empty>
      ) : (
        <>
          <section className="mo-sec" aria-labelledby="mem-recent">
            <SectionTitle icon="sparkle" id="mem-recent">
              새로 기억한 것, 최근 7일
            </SectionTitle>
            {recent.length === 0 ? (
              <div className="ui-card mo-list">
                <None icon="clock">최근 7일에 새로 기억한 것이 없습니다.</None>
              </div>
            ) : (
              <ul className="ui-card facts">{recent.map(row)}</ul>
            )}
          </section>
          <section className="mo-sec" aria-labelledby="mem-all">
            <SectionTitle icon="folder" id="mem-all">
              모든 기억 <span className="num">{data.facts.length}</span>개
            </SectionTitle>
            <div className="mo-groups">
              {groups.map((g) => (
                <details key={g.kind} className="ui-card memory__group" open={g.facts.some((f) => f.id === factId)}>
                  <summary>
                    <Icon name="chevronRight" size={16} className="memory__chev" />
                    {g.label} <span className="mo-dim num">{g.facts.length}</span>
                  </summary>
                  <ul className="facts">{g.facts.map(row)}</ul>
                </details>
              ))}
              {data.closed.length > 0 && (
                <details className="ui-card memory__group memory__group--closed" open={closedHasFocus}>
                  <summary>
                    <Icon name="chevronRight" size={16} className="memory__chev" />
                    더는 아님 <span className="mo-dim num">{data.closed.length}</span>
                  </summary>
                  <ul className="facts">{data.closed.map(row)}</ul>
                </details>
              )}
            </div>
          </section>
        </>
      )}
    </>
  );
}

function WorkingPane({
  data,
  working,
  reload,
  reloadMind,
  onError,
}: {
  data: MemoryData;
  working: OttoWorking | null;
  reload: () => void;
  reloadMind: () => void;
  onError: (e: unknown) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (editing === null) return;
    setSaving(true);
    try {
      await api.ottoSetWorking(editing);
      done("작업 기억을 저장했습니다", "다음 교대부터 OTTO가 이어받습니다.");
      setEditing(null);
      reloadMind();
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <section className="mo-sec" aria-labelledby="mem-working">
        <SectionTitle
          icon="sparkle"
          id="mem-working"
          actions={
            editing === null && (
              <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing(working?.text ?? "")}>
                고치기
              </Button>
            )
          }
        >
          작업 기억 — OTTO가 늘 보는 것
        </SectionTitle>
        {working && (
          <p className="mo-dim mo-mem__when">
            <Icon name="clock" size={13} />
            <time className="num" dateTime={working.at} title={fullTime(working.at)}>
              {whenKo(working.at)}
            </time>
          </p>
        )}
        {editing !== null ? (
          <>
            <Dictate><textarea className="mo-input mind__edit" value={editing} onChange={(e) => setEditing(e.target.value)} rows={14} aria-label="작업 기억" /></Dictate>
            <p className="hint">고친 작업 기억은 다음 교대부터 OTTO가 이어받습니다(바로 쓰게 하려면 저장 뒤 정리 기록 → "지금 교대").</p>
            <div className="fact__actions">
              <Button variant="primary" size="sm" icon="check" busy={saving} onClick={() => void save()}>
                저장
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                그만두기
              </Button>
            </div>
          </>
        ) : working?.text ? (
          <pre className="ui-card mind__working">{working.text}</pre>
        ) : (
          <div className="ui-card mo-list">
            <None icon="info">아직 없습니다. 첫 교대 때 만들어집니다.</None>
          </div>
        )}
      </section>

      <section className="mo-sec" aria-labelledby="mem-core">
        <SectionTitle icon="file" id="mem-core">
          핵심 기억 파일 <span className="mo-dim num">{data.coreChars.toLocaleString()}자</span>
        </SectionTitle>
        {data.coreChars > CORE_WARN_CHARS && (
          <Callout tone="amber" icon="alert">
            핵심 기억이 커졌습니다(<span className="num">{data.coreChars.toLocaleString()}</span>자). 늘 OTTO에게 들어가니, 사실 기록으로 옮길 수 있는 건 줄여 주세요.
          </Callout>
        )}
        <p className="hint">OTTO에게 늘 보이는 작은 기억입니다. 사용자 자신, 가까운 사람, 말투와 형식 선호처럼 매번 알아야 하는 것만 둡니다.</p>
        {data.core.length === 0 && (
          <div className="ui-card mo-list">
            <None icon="info">아직 없습니다.</None>
          </div>
        )}
        <div className="stack stack--tight">
          {data.core.map((f) => (
            <CoreFile key={f.name} name={f.name} content={f.content} onSaved={reload} onError={onError} />
          ))}
        </div>
      </section>
    </>
  );
}

function LogPane({
  data,
  shifts,
  reload,
  reloadMind,
  onError,
}: {
  data: MemoryData;
  shifts: OttoShift[] | null;
  reload: () => void;
  reloadMind: () => void;
  onError: (e: unknown) => void;
}) {
  const [tidying, setTidying] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [pausing, setPausing] = useState(false);
  const tidy = () => {
    setTidying(true);
    api
      .memoryConsolidate()
      .then((r) => {
        const o = r.outcome;
        if (o) done("정리했습니다", `대화 ${o.messages}개, 하루 요약 ${o.days.length}일, 사실 더함 ${o.added}, 고침 ${o.updated}, 닫음 ${o.closed}`);
        else toast("정리하지 못했습니다", { body: "기록을 봐 주세요.", tone: "warn" });
        reload();
      })
      .catch(onError)
      .finally(() => setTidying(false));
  };
  const shiftNow = async () => {
    setShifting(true);
    try {
      await api.ottoShiftNow();
      done("교대했습니다", "새 머리가 작업 기억과 최근 대화를 이어받았습니다.");
      reloadMind();
    } catch (e) {
      onError(e);
    } finally {
      setShifting(false);
    }
  };
  return (
    <>
      <section className="mo-sec" aria-labelledby="mem-tidy">
        <SectionTitle
          icon="sparkle"
          id="mem-tidy"
          actions={
            <Button size="sm" icon="refresh" busy={tidying} onClick={tidy}>
              지금 정리
            </Button>
          }
        >
          쉴 때 정리
        </SectionTitle>
        <p className="hint">
          {data.consolidated ? (
            <>
              마지막{" "}
              <time className="num" dateTime={data.consolidated.at} title={fullTime(data.consolidated.at)}>
                {whenKo(data.consolidated.at)}
              </time>
              .{" "}
            </>
          ) : (
            "아직 정리한 적이 없습니다. "
          )}
          대화가 20분 멈추거나 새벽 3시 30분에 하루 요약을 쓰고, 빠진 사실을 더하고, 지난 계획을 닫습니다.
        </p>
      </section>

      <section className="mo-sec" aria-labelledby="mem-digest">
        <SectionTitle icon="calendar" id="mem-digest">
          하루 요약
        </SectionTitle>
        {data.digests.length === 0 ? (
          <div className="ui-card mo-list">
            <None icon="info">아직 없습니다. 쉴 때 정리가 날마다 씁니다.</None>
          </div>
        ) : (
          <div className="mo-groups">
            {data.digests.map((d) => (
              <details key={d.day} className="ui-card memory__group digest">
                <summary>
                  <Icon name="chevronRight" size={16} className="memory__chev" />
                  <span className="num">{d.day}</span>
                </summary>
                <pre className="mind__working">{d.text}</pre>
              </details>
            ))}
          </div>
        )}
      </section>

      <section className="mo-sec" aria-labelledby="mem-shifts">
        <SectionTitle
          icon="refresh"
          id="mem-shifts"
          actions={
            <Button size="sm" icon="undo" busy={shifting} onClick={() => void shiftNow()}>
              지금 교대
            </Button>
          }
        >
          교대 기록{shifts?.length ? `, ${shifts.length}번째` : ""}
        </SectionTitle>
        <p className="hint">OTTO와의 대화는 하나로 이어지고, 뒤에서는 대화가 길어지거나 새벽이 되면 머리(세션)를 교대합니다. 새 머리는 작업 기억과 최근 대화를 이어받습니다.</p>
        {shifts === null ? (
          <Skeleton lines={3} height={18} label="교대 기록 불러오는 중" />
        ) : shifts.length === 0 ? (
          <div className="ui-card mo-list">
            <None icon="info">아직 교대한 적이 없습니다.</None>
          </div>
        ) : (
          <ul className="ui-card mind__shifts">
            {shifts.map((s) => (
              <li key={s.id}>
                <time className="num" dateTime={s.startedAt} title={fullTime(s.startedAt)}>
                  {whenKo(s.startedAt)}
                </time>
                <span>{SHIFT_REASON[s.startReason] ?? s.startReason}</span>
                <span className="mo-dim num">
                  씨앗 {Math.round(s.seedChars / 1000)}천 자{s.lastTokens ? `, 마지막 ${Math.round(s.lastTokens / 1000)}천 토큰` : ""}
                </span>
                {!s.endedAt && <Badge tone="green">지금</Badge>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mo-sec" aria-labelledby="mem-pause">
        <SectionTitle icon="power" id="mem-pause">
          기록 잠깐 멈춤
        </SectionTitle>
        <div className="ui-card mo-switchrow">
          <p className="mo-switchrow__text">{data.paused ? "기록이 멈춰 있어 OTTO가 새로 기억하지 않습니다." : "멈추면 그동안 OTTO가 새로 기억하지 않습니다."}</p>
          <button
            className={`switch ${data.paused ? "switch--on" : ""}`}
            role="switch"
            aria-checked={data.paused}
            aria-label="기록 멈춤"
            disabled={pausing}
            onClick={() => {
              setPausing(true);
              void api
                .memoryPause(!data.paused)
                .then((r) => {
                  done(r.paused ? "기록을 멈췄습니다" : "다시 기록합니다");
                  reload();
                })
                .catch(onError)
                .finally(() => setPausing(false));
            }}
          >
            멈춤
          </button>
        </div>
      </section>
    </>
  );
}
