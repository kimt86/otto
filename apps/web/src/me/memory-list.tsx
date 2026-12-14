// 「OTTO 가 아는 나」 묶음의 펼친 자리 — docs/design.md §5.7. 기억 줄·지금 챙기는 것·핵심 기억·쉴 때 정리.
// 사실 하나 = 줄 하나(종류 label + 대상 + 문장). 누르면 그 자리에서 고치기·더는 아님·잊기(잊기는 한 번 더 묻는다).
// 결과 한마디는 영수증 꼴 토스트. 계산(묶기·최근·고치기)은 memory.ts.
import { useEffect, useState } from "react";
import { api, type Fact, type MemoryData, type OttoShift, type OttoWorking } from "../api.ts";
import { FACT_DONE, groupByKind, KIND, recentFacts, runFactOp, whoLabel, type FactOp } from "../memory.ts";
import { Field } from "../design/field.tsx";
import { WordLink, WordLinks } from "../design/words.tsx";
import { toast } from "../ui/toast.tsx";
import { language, t, useT } from "../i18n.ts";
import { shortWhen } from "./me-model.ts";

const said = (msg: string, body?: string) => toast(msg, { tone: "success", ...(body ? { body } : {}) });

const SHIFT_REASON: Record<string, string> = {
  get start() {
    return t("me.shiftStart");
  },
  get tokens() {
    return t("me.shiftTokens");
  },
  get daily() {
    return t("me.shiftDaily");
  },
  get deploy() {
    return t("me.shiftDeploy");
  },
  get compact() {
    return t("me.shiftCompact");
  },
  get manual() {
    return t("me.shiftManual");
  },
};
const num = (n: number) => n.toLocaleString(language() === "ko" ? "ko-KR" : "en-US");

/** 사실 한 줄 */
export function FactLine({ f, open, onToggle, onChanged, onError }: { f: Fact; open: boolean; onToggle: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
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
            {closed ? t("me.factClosedAt", { when: shortWhen(f.validTo) }) : ""}
          </p>
          {editing ? (
            <form
              className="me-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run({ op: "edit", text, subject });
              }}
            >
              <Field label={t("me.subject")} value={subject} onChange={setSubject} />
              <Field label={t("me.fact")} value={text} onChange={setText} multiline serif />
              <WordLinks
                items={[
                  { label: t("me.save"), seal: true, onClick: () => void run({ op: "edit", text, subject }), disabled: busy || !text.trim() },
                  { label: t("me.cancel"), onClick: () => setEditing(false) },
                ]}
              />
            </form>
          ) : asking ? (
            <p className="me-ask t-ui">
              <span>{t("me.forgetAsk")}</span>
              <WordLink label={t("me.forget")} seal onClick={() => void run({ op: "forget" })} disabled={busy} />
              <WordLink label={t("me.cancel")} onClick={() => setAsking(false)} />
            </p>
          ) : (
            <WordLinks
              items={[
                { label: t("me.edit"), onClick: () => setEditing(true) },
                ...(closed ? [] : [{ label: t("me.noLonger"), onClick: () => void run({ op: "close" }), disabled: busy }]),
                { label: t("me.forget"), onClick: () => setAsking(true) },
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
  const t = useT();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Fact[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(focus);
  const [kind, setKind] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ kind: "person", subject: "", text: "" });
  useEffect(() => {
    if (!q.trim()) return setFound(null);
    const timer = setTimeout(() => {
      api
        .memoryFacts(q.trim(), true)
        .then((r) => setFound(r.facts))
        .catch(onError);
    }, 300);
    return () => clearTimeout(timer);
  }, [q, onError]);
  useEffect(() => {
    if (focus === null) return;
    const timer = setTimeout(() => document.getElementById(`fact-${focus}`)?.scrollIntoView({ block: "center" }), 160);
    return () => clearTimeout(timer);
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
      <Field label={t("me.searchMemory")} hideLabel type="search" value={q} onChange={setQ} placeholder={t("me.searchPlaceholder")} />
      {found !== null ? (
        found.length ? (
          <ul className="me-facts__list" aria-label={t("me.foundMemory")}>
            {found.map(line)}
          </ul>
        ) : (
          <p className="t-caption me-facts__none">{t("me.noMatch", { q: q.trim() })}</p>
        )
      ) : data.facts.length === 0 && data.closed.length === 0 ? (
        <p className="t-body me-say">{t("me.factsEmpty")}</p>
      ) : (
        <>
          {recent.length > 0 && !kind && (
            <section className="me-facts__part" aria-label={t("me.recentLabel")}>
              <h4 className="t-label me-facts__head">
                {t("me.recentHead")} <span className="me-num">{recent.length}</span>
              </h4>
              <ul className="me-facts__list">{recent.map(line)}</ul>
            </section>
          )}
          <p className="me-kinds" role="toolbar" aria-label={t("me.kind")}>
            <button type="button" className="me-kind t-ui" aria-pressed={kind === null} onClick={() => setKind(null)}>
              {t("me.all")} <span className="me-num">{data.facts.length}</span>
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
            <section className="me-facts__part me-facts__part--closed" aria-label={t("me.noLonger")}>
              <h4 className="t-label me-facts__head">
                {t("me.noLonger")} <span className="me-num">{data.closed.length}</span>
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
          <p className="me-kinds" role="radiogroup" aria-label={t("me.kind")}>
            {Object.entries(KIND).map(([k, v]) => (
              <button key={k} type="button" role="radio" aria-checked={draft.kind === k} className="me-kind t-ui" onClick={() => setDraft({ ...draft, kind: k })}>
                {v}
              </button>
            ))}
          </p>
          <Field label={t("me.subject")} value={draft.subject} onChange={(v) => setDraft({ ...draft, subject: v })} />
          <Field label={t("me.factSentence")} value={draft.text} onChange={(v) => setDraft({ ...draft, text: v })} multiline serif />
          <WordLinks
            items={[
              { label: t("me.remember"), seal: true, onClick: add, disabled: !draft.text.trim() },
              { label: t("me.cancel"), onClick: () => setAdding(false) },
            ]}
          />
        </form>
      ) : (
        <WordLinks items={[{ label: t("me.addFact"), onClick: () => setAdding(true) }]} />
      )}
    </div>
  );
}

/** 지금 챙기는 것(작업 기억 — OTTO 가 늘 보는 것) */
export function WorkingPanel({ working, onSaved, onError }: { working: OttoWorking | null; onSaved: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (text === null) return;
    setBusy(true);
    try {
      await api.ottoSetWorking(text);
      said(t("me.workingSaved"), t("me.workingSavedBody"));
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
        <Field label={t("me.rowWorking")} hideLabel value={text} onChange={setText} multiline serif />
        <WordLinks
          items={[
            { label: t("me.save"), seal: true, onClick: () => void save(), disabled: busy },
            { label: t("me.cancel"), onClick: () => setText(null) },
          ]}
        />
      </div>
    );
  return (
    <div className="me-working">
      {working?.text ? <p className="me-working__text t-lead">{working.text}</p> : <p className="t-body me-say">{t("me.workingEmpty")}</p>}
      <WordLinks items={[{ label: t("me.edit"), onClick: () => setText(working?.text ?? "") }]} />
    </div>
  );
}

/** 핵심 기억(늘 OTTO 에게 들어가는 작은 파일들) */
export function CorePanel({ data, onSaved, onError }: { data: MemoryData; onSaved: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [editing, setEditing] = useState<{ name: string; text: string } | null>(null);
  const big = data.coreChars > 6000;
  const save = () => {
    if (!editing) return;
    api
      .memoryCore(editing.name, editing.text)
      .then(() => {
        said(t("me.coreSaved"), editing.name);
        setEditing(null);
        onSaved();
      })
      .catch(onError);
  };
  return (
    <div className="me-core">
      <p className="t-caption">{t("me.coreNote")}</p>
      {big && <p className="t-caption t-seal">{t("me.coreBig", { chars: num(data.coreChars) })}</p>}
      {data.core.length === 0 && <p className="t-body me-say">{t("me.coreEmpty")}</p>}
      <ul className="me-core__list">
        {data.core.map((f) => (
          <li key={f.name} className="me-core__file">
            <p className="me-core__head">
              <span className="t-label">{f.name}</span>
              <span className="t-caption me-num">{t("me.chars", { chars: num(f.content.length) })}</span>
            </p>
            {editing?.name === f.name ? (
              <div className="me-form">
                <Field label={f.name} hideLabel value={editing.text} onChange={(v) => setEditing({ name: f.name, text: v })} multiline />
                <WordLinks
                  items={[
                    { label: t("me.save"), seal: true, onClick: save },
                    { label: t("me.cancel"), onClick: () => setEditing(null) },
                  ]}
                />
              </div>
            ) : (
              <>
                <p className="me-core__text t-body">{f.content}</p>
                <WordLinks items={[{ label: t("me.edit"), onClick: () => setEditing({ name: f.name, text: f.content }) }]} />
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
  const t = useT();
  const [busy, setBusy] = useState<"tidy" | "shift" | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const tidy = () => {
    setBusy("tidy");
    api
      .memoryConsolidate()
      .then((r) => {
        const o = r.outcome;
        if (o) said(t("me.tidied"), t("me.tidiedBody", { messages: o.messages, added: o.added, updated: o.updated, closed: o.closed }));
        else toast(t("me.tidyFailed"), { tone: "warn" });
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
        said(t("me.shifted"), t("me.shiftedBody"));
        reloadMind();
      })
      .catch(onError)
      .finally(() => setBusy(null));
  };
  const open = data.digests.find((d) => d.day === day);
  return (
    <div className="me-tidy">
      <p className="t-body me-say">{t("me.tidySay")}</p>
      <WordLinks
        items={[
          { label: busy === "tidy" ? t("me.tidying") : t("me.tidyNow"), onClick: tidy, disabled: busy !== null },
          { label: busy === "shift" ? t("me.shifting") : t("me.shiftNow"), onClick: shift, disabled: busy !== null },
        ]}
      />
      {data.digests.length > 0 && (
        <section className="me-facts__part" aria-label={t("me.digests")}>
          <h4 className="t-label me-facts__head">{t("me.digests")}</h4>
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
        <section className="me-facts__part" aria-label={t("me.shifts")}>
          <h4 className="t-label me-facts__head">
            {t("me.shifts")} <span className="me-num">{shifts.length}</span>
          </h4>
          <ul className="me-shifts">
            {shifts.slice(0, 6).map((s) => (
              <li key={s.id} className="me-shift t-caption">
                <span className="me-num">{shortWhen(s.startedAt)}</span>
                <span>{SHIFT_REASON[s.startReason] ?? s.startReason}</span>
                {!s.endedAt && <span className="t-seal">{t("me.now")}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
