// 「OTTO 가 아는 나」 묶음의 펼친 자리 — docs/design.md §5.7. 기억 줄·지금 챙기는 것·핵심 기억·쉴 때 정리.
// 사실 하나 = 줄 하나(종류 label + 대상 + 문장). 누르면 그 자리에서 고치기·더는 아님·잊기(잊기는 한 번 더 묻는다).
// 결과 한마디는 영수증 꼴 토스트. 계산(묶기·최근·고치기)은 memory.ts.
import { useEffect, useState } from "react";
import { api, type Fact, type MemoryData, type OttoShift, type OttoWorking } from "../api.ts";
import { FACT_DONE, groupByKind, KIND, recentFacts, runFactOp, whoLabel, type FactOp } from "../memory.ts";
import { Field } from "../design/field.tsx";
import { WordLink, WordLinks } from "../design/words.tsx";
import { toast } from "../ui/toast.tsx";
import { shortWhen } from "./me-model.ts";

const said = (msg: string, body?: string) => toast(msg, { tone: "success", ...(body ? { body } : {}) });

const SHIFT_REASON: Record<string, string> = { start: "처음", tokens: "대화가 길어짐", daily: "새벽", deploy: "업데이트", compact: "압축 직전", manual: "직접" };

/** 사실 한 줄 */
export function FactLine({ f, open, onToggle, onChanged, onError }: { f: Fact; open: boolean; onToggle: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(f.text);
  const [subject, setSubject] = useState(f.subject);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (o: FactOp) => {
    setBusy(true);
    const r = await runFactOp(api, f, o);
    setBusy(false);
    if (!r.ok) return onError(r.error);
    said(r.title, r.body);
    setEditing(false);
    setAsking(false);
    onChanged();
  };
  const closed = !!f.validTo;
  return (
    <li className={`me-fact${open ? " me-fact--open" : ""}${closed ? " me-fact--closed" : ""}`} id={`fact-${f.id}`}>
      <button type="button" className="me-fact__line" aria-expanded={open} onClick={onToggle}>
        <span className="me-fact__kind t-label">{f.subject || KIND[f.kind] || f.kind}</span>
        <span className="me-fact__text t-body">{f.text}</span>
      </button>
      {open && (
        <div className="me-fact__body">
          <p className="t-caption me-fact__meta">
            {KIND[f.kind] ?? f.kind} · {shortWhen(f.createdAt)} · {whoLabel(f)}
            {closed ? ` · ${shortWhen(f.validTo)} 에 닫음` : ""}
          </p>
          {editing ? (
            <form
              className="me-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run({ op: "edit", text, subject });
              }}
            >
              <Field label="대상" value={subject} onChange={setSubject} />
              <Field label="사실" value={text} onChange={setText} multiline serif />
              <WordLinks
                items={[
                  { label: "저장", seal: true, onClick: () => void run({ op: "edit", text, subject }), disabled: busy || !text.trim() },
                  { label: "그만", onClick: () => setEditing(false) },
                ]}
              />
            </form>
          ) : asking ? (
            <p className="me-ask t-ui">
              <span>정말 잊을까요? 되돌릴 수 없어요.</span>
              <WordLink label="잊기" seal onClick={() => void run({ op: "forget" })} disabled={busy} />
              <WordLink label="그만" onClick={() => setAsking(false)} />
            </p>
          ) : (
            <WordLinks
              items={[
                { label: "고치기", onClick: () => setEditing(true) },
                ...(closed ? [] : [{ label: "더는 아님", onClick: () => void run({ op: "close" }), disabled: busy }]),
                { label: "잊기", onClick: () => setAsking(true) },
              ]}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** 기억 줄 펼침: 찾기 → 이번 주 새로 → 종류별 → 더는 아님. 더하기는 맨 아래 한 줄 */
export function FactsPanel({ data, focus, reload, onError, now = Date.now() }: { data: MemoryData; focus: number | null; reload: () => void; onError: (e: unknown) => void; now?: number }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Fact[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(focus);
  const [kind, setKind] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ kind: "person", subject: "", text: "" });
  useEffect(() => {
    if (!q.trim()) return setFound(null);
    const t = setTimeout(() => {
      api
        .memoryFacts(q.trim(), true)
        .then((r) => setFound(r.facts))
        .catch(onError);
    }, 300);
    return () => clearTimeout(t);
  }, [q, onError]);
  useEffect(() => {
    if (focus === null) return;
    const t = setTimeout(() => document.getElementById(`fact-${focus}`)?.scrollIntoView({ block: "center" }), 160);
    return () => clearTimeout(t);
  }, [focus]);

  const line = (f: Fact) => (
    <FactLine key={`${f.id}-${f.text}-${f.subject}-${f.validTo ?? ""}`} f={f} open={openId === f.id} onToggle={() => setOpenId(openId === f.id ? null : f.id)} onChanged={reload} onError={onError} />
  );
  const recent = recentFacts(data.facts, now);
  const groups = groupByKind(data.facts);
  const shownGroups = kind ? groups.filter((g) => g.kind === kind) : groups;
  const add = () => {
    if (!draft.text.trim()) return;
    api
      .memoryAdd({ ...draft, text: draft.text.trim(), subject: draft.subject.trim() })
      .then(() => {
        said(FACT_DONE.add, draft.text.trim());
        setDraft({ kind: draft.kind, subject: "", text: "" });
        setAdding(false);
        reload();
      })
      .catch(onError);
  };

  return (
    <div className="me-facts">
      <Field label="기억 찾기" hideLabel type="search" value={q} onChange={setQ} placeholder="찾기 — 사람, 장소, 약속" />
      {found !== null ? (
        found.length ? (
          <ul className="me-facts__list" aria-label="찾은 기억">
            {found.map(line)}
          </ul>
        ) : (
          <p className="t-caption me-facts__none">「{q.trim()}」 에 맞는 기억이 없어요.</p>
        )
      ) : data.facts.length === 0 && data.closed.length === 0 ? (
        <p className="t-body me-say">OTTO 와 이야기하면 오래 쓸 사실을 하나씩 기억해요. 직접 적어 둘 수도 있어요.</p>
      ) : (
        <>
          {recent.length > 0 && !kind && (
            <section className="me-facts__part" aria-label="이번 주 새로 기억한 것">
              <h4 className="t-label me-facts__head">
                이번 주 새로 <span className="me-num">{recent.length}</span>
              </h4>
              <ul className="me-facts__list">{recent.map(line)}</ul>
            </section>
          )}
          <p className="me-kinds" role="toolbar" aria-label="종류">
            <button type="button" className="me-kind t-ui" aria-pressed={kind === null} onClick={() => setKind(null)}>
              모두 <span className="me-num">{data.facts.length}</span>
            </button>
            {groups.map((g) => (
              <button key={g.kind} type="button" className="me-kind t-ui" aria-pressed={kind === g.kind} onClick={() => setKind(kind === g.kind ? null : g.kind)}>
                {g.label} <span className="me-num">{g.facts.length}</span>
              </button>
            ))}
          </p>
          {shownGroups.map((g) => (
            <section key={g.kind} className="me-facts__part" aria-label={g.label}>
              <h4 className="t-label me-facts__head">{g.label}</h4>
              <ul className="me-facts__list">{g.facts.map(line)}</ul>
            </section>
          ))}
          {data.closed.length > 0 && !kind && (
            <section className="me-facts__part me-facts__part--closed" aria-label="더는 아님">
              <h4 className="t-label me-facts__head">
                더는 아님 <span className="me-num">{data.closed.length}</span>
              </h4>
              <ul className="me-facts__list">{data.closed.map(line)}</ul>
            </section>
          )}
        </>
      )}
      {adding ? (
        <form
          className="me-form me-facts__add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <p className="me-kinds" role="radiogroup" aria-label="종류">
            {Object.entries(KIND).map(([k, v]) => (
              <button key={k} type="button" role="radio" aria-checked={draft.kind === k} className="me-kind t-ui" onClick={() => setDraft({ ...draft, kind: k })}>
                {v}
              </button>
            ))}
          </p>
          <Field label="대상" value={draft.subject} onChange={(v) => setDraft({ ...draft, subject: v })} />
          <Field label="사실 한 문장" value={draft.text} onChange={(v) => setDraft({ ...draft, text: v })} multiline serif />
          <WordLinks
            items={[
              { label: "기억하기", seal: true, onClick: add, disabled: !draft.text.trim() },
              { label: "그만", onClick: () => setAdding(false) },
            ]}
          />
        </form>
      ) : (
        <WordLinks items={[{ label: "+ 직접 적어 두기", onClick: () => setAdding(true) }]} />
      )}
    </div>
  );
}

/** 지금 챙기는 것(작업 기억 — OTTO 가 늘 보는 것) */
export function WorkingPanel({ working, onSaved, onError }: { working: OttoWorking | null; onSaved: () => void; onError: (e: unknown) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (text === null) return;
    setBusy(true);
    try {
      await api.ottoSetWorking(text);
      said("지금 챙기는 것을 고쳤어요", "다음 교대부터 OTTO 가 이어받아요");
      setText(null);
      onSaved();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  if (text !== null)
    return (
      <div className="me-form">
        <Field label="지금 챙기는 것" hideLabel value={text} onChange={setText} multiline serif />
        <WordLinks
          items={[
            { label: "저장", seal: true, onClick: () => void save(), disabled: busy },
            { label: "그만", onClick: () => setText(null) },
          ]}
        />
      </div>
    );
  return (
    <div className="me-working">
      {working?.text ? <p className="me-working__text t-lead">{working.text}</p> : <p className="t-body me-say">첫 교대 때 OTTO 가 적어요.</p>}
      <WordLinks items={[{ label: "고치기", onClick: () => setText(working?.text ?? "") }]} />
    </div>
  );
}

/** 핵심 기억(늘 OTTO 에게 들어가는 작은 파일들) */
export function CorePanel({ data, onSaved, onError }: { data: MemoryData; onSaved: () => void; onError: (e: unknown) => void }) {
  const [editing, setEditing] = useState<{ name: string; text: string } | null>(null);
  const big = data.coreChars > 6000;
  const save = () => {
    if (!editing) return;
    api
      .memoryCore(editing.name, editing.text)
      .then(() => {
        said("핵심 기억을 고쳤어요", editing.name);
        setEditing(null);
        onSaved();
      })
      .catch(onError);
  };
  return (
    <div className="me-core">
      <p className="t-caption">매번 알아야 하는 것만 둬요 — 나, 가까운 사람, 말투.</p>
      {big && <p className="t-caption t-seal">길어졌어요({data.coreChars.toLocaleString("ko-KR")}자). 사실 기억으로 옮길 수 있는 건 줄여 주세요.</p>}
      {data.core.length === 0 && <p className="t-body me-say">아직 없어요.</p>}
      <ul className="me-core__list">
        {data.core.map((f) => (
          <li key={f.name} className="me-core__file">
            <p className="me-core__head">
              <span className="t-label">{f.name}</span>
              <span className="t-caption me-num">{f.content.length.toLocaleString("ko-KR")}자</span>
            </p>
            {editing?.name === f.name ? (
              <div className="me-form">
                <Field label={f.name} hideLabel value={editing.text} onChange={(v) => setEditing({ name: f.name, text: v })} multiline />
                <WordLinks
                  items={[
                    { label: "저장", seal: true, onClick: save },
                    { label: "그만", onClick: () => setEditing(null) },
                  ]}
                />
              </div>
            ) : (
              <>
                <p className="me-core__text t-body">{f.content}</p>
                <WordLinks items={[{ label: "고치기", onClick: () => setEditing({ name: f.name, text: f.content }) }]} />
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 쉴 때 정리 · 하루 요약 · 교대 */
export function TidyPanel({ data, shifts, reload, reloadMind, onError }: { data: MemoryData; shifts: OttoShift[] | null; reload: () => void; reloadMind: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState<"tidy" | "shift" | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const tidy = () => {
    setBusy("tidy");
    api
      .memoryConsolidate()
      .then((r) => {
        const o = r.outcome;
        if (o) said("정리했어요", `대화 ${o.messages}개 · 더함 ${o.added} · 고침 ${o.updated} · 닫음 ${o.closed}`);
        else toast("정리하지 못했어요", { tone: "warn" });
        reload();
      })
      .catch(onError)
      .finally(() => setBusy(null));
  };
  const shift = () => {
    setBusy("shift");
    api
      .ottoShiftNow()
      .then(() => {
        said("교대했어요", "새 머리가 지금 챙기는 것과 최근 대화를 이어받았어요");
        reloadMind();
      })
      .catch(onError)
      .finally(() => setBusy(null));
  };
  const open = data.digests.find((d) => d.day === day);
  return (
    <div className="me-tidy">
      <p className="t-body me-say">대화가 20분 멈추거나 새벽 3시 30분이면, OTTO 가 하루를 요약하고 빠진 사실을 더하고 지난 약속을 닫아요.</p>
      <WordLinks
        items={[
          { label: busy === "tidy" ? "정리하는 중…" : "지금 정리", onClick: tidy, disabled: busy !== null },
          { label: busy === "shift" ? "교대하는 중…" : "지금 교대", onClick: shift, disabled: busy !== null },
        ]}
      />
      {data.digests.length > 0 && (
        <section className="me-facts__part" aria-label="하루 요약">
          <h4 className="t-label me-facts__head">하루 요약</h4>
          <ul className="me-days">
            {data.digests.map((d) => (
              <li key={d.day}>
                <button type="button" className="me-day t-ui" aria-expanded={day === d.day} onClick={() => setDay(day === d.day ? null : d.day)}>
                  <span className="me-num">{d.day.slice(5).replace("-", ".")}</span>
                  <span className="me-day__first">{d.text.split("\n")[0]}</span>
                </button>
                {open && day === d.day && <p className="me-day__text t-body">{d.text}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {shifts && shifts.length > 0 && (
        <section className="me-facts__part" aria-label="교대">
          <h4 className="t-label me-facts__head">
            교대 <span className="me-num">{shifts.length}</span>
          </h4>
          <ul className="me-shifts">
            {shifts.slice(0, 6).map((s) => (
              <li key={s.id} className="me-shift t-caption">
                <span className="me-num">{shortWhen(s.startedAt)}</span>
                <span>{SHIFT_REASON[s.startReason] ?? s.startReason}</span>
                {!s.endedAt && <span className="t-seal">지금</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
