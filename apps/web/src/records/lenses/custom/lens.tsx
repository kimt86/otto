// 내가 만든 렌즈(D2-5, docs/design.md §5.3 — 예전 「직접 만드는 앱」).
// 이 모듈의 default 는 렌즈 줄의 「+」(만들기 지면 — hidden, 흐름에 줄 없음). 만든 렌즈들은 named export `more()` 가 core 의 직접 만드는 앱마다 하나씩 돌려준다
// (lens-types.ts LensModule.more — records/book 이 glob 결과에서 함께 부른다).
// 만들기: 한 문장(「커피 잔 수를 기록하고 싶어」) → OTTO 가 칸 초안을 권함(draft.ts) → 「이대로 만들기」로 확인 → 그 렌즈로 옮김.
// 만든 렌즈의 꼴은 다른 렌즈와 같다: 대표 자리 = 오늘 큰 숫자 + 14일 막대, 줄 = 「커피 2잔」 + caption, 펼침 = 칸을 그 자리에서 고침.
import { useState } from "react";
import { Field } from "../../../design/field.tsx";
import { Numeral, Spark } from "../../../design/marks.tsx";
import { Button, EmptyLine, Lead, WordLink, WordLinks } from "../../../design/words.tsx";
import { saveCustomRow, rowOfCustom, rowSub, rowText } from "../../custom/custom-flow.ts";
import { customApi, type CustomColDef, type CustomRowData, type CustomSpecInfo } from "../../extra-api.ts";
import { koCount, type DateRange, type Entry, type LensDef } from "../../lens-types.ts";
import type { Value, Values } from "../../model.ts";
import { recordsApi, type CustomAppInfo } from "../../records-api.ts";
import { addDays, cached, inRange, lensChanged, localStamp, num, openLens, todayIso } from "../../writing/lens-kit.ts";
import { useLoad } from "../../writing/use-load.ts";
import { draftLens, type LensDraft } from "./draft.ts";
import { actionCount, isMeetingSpec, MeetingRecord } from "./meeting.tsx";
import { t as tr, useT } from "../../../i18n.ts";
import "./lens.css";

export const customLensId = (appId: number) => `c-${appId}`;

const isSpec = (s: unknown): s is CustomSpecInfo => !!s && typeof s === "object" && Array.isArray((s as CustomSpecInfo).cols);

/** 세는 칸: 보이는 첫 숫자 칸(없으면 별점) */
/** 템플릿이 단위를 이미 붙였을 때 「250mlml」 → 「250ml」 */
export function oneUnit(text: string, unit: string): string {
  if (!unit) return text;
  const u = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(\\d)${u}${u}`, "g"), `$1${unit}`);
}

/** 모든 칸 단위에 oneUnit(「7시간시간」 → 「7시간」) */
export function unitsOnce(text: string, spec: CustomSpecInfo): string {
  return spec.cols.reduce((t, c) => (c.unit ? oneUnit(t, c.unit) : t), text);
}

export function mainCol(spec: CustomSpecInfo): CustomColDef | null {
  const vis = spec.cols.filter((c) => !c.hidden);
  return vis.find((c) => c.kind === "number" || c.kind === "duration") ?? vis.find((c) => c.kind === "rating") ?? null;
}

export interface CustomRaw {
  appId: number;
  spec: CustomSpecInfo;
  row: CustomRowData;
}

/** 줄의 날짜·시각 — 날짜 칸, 없으면 만든 때. 시각 칸이 있으면 그것 */
export function rowWhen(spec: CustomSpecInfo, r: CustomRowData): { date: string; time?: string } | null {
  const stamp = localStamp(r.createdAt);
  const date = (spec.date && typeof r.data[spec.date] === "string" ? (r.data[spec.date] as string) : null) ?? r.date ?? stamp?.date;
  if (!date) return null;
  const tcol = spec.cols.find((c) => c.kind === "time");
  const t = tcol && typeof r.data[tcol.key] === "string" ? (r.data[tcol.key] as string) : stamp && stamp.date === date ? stamp.time : undefined;
  return { date, ...(t ? { time: t } : {}) };
}

/** 하루 값: 숫자 칸이면 합, 별점이면 평균, 세는 칸이 없으면 줄 수 */
export function dayTotal(spec: CustomSpecInfo, rows: CustomRowData[]): number {
  const m = mainCol(spec);
  if (!m) return rows.length;
  const vals = rows.map((r) => r.data[m.key]).filter((v): v is number => typeof v === "number");
  if (m.kind === "rating") return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  return vals.reduce((a, b) => a + b, 0);
}

const rowsOf = (appId: number) => cached(`custom:${appId}:rows`, 15_000, () => customApi.rows(appId));

/** 직접 만드는 앱 하나 → 렌즈 */
export function customLens(app: { id: number; name: string; spec: CustomSpecInfo }, index = 0): LensDef {
  const { id: appId, name, spec } = app;
  const m = mainCol(spec);
  const unit = m?.kind === "rating" ? tr("records.customUnitPoint") : (m?.unit ?? (m ? "" : tr("records.customUnitTimes")));

  const load = async (range: DateRange): Promise<Entry[]> => {
    const { rows } = await rowsOf(appId);
    return rows.flatMap((row) => {
      const w = rowWhen(spec, row);
      if (!w || !inRange(w.date, range)) return [];
      return [{ id: `${customLensId(appId)}-${row.id}`, lens: customLensId(appId), date: w.date, ...(w.time ? { time: w.time } : {}), title: unitsOnce(rowText(spec, rowOfCustom(spec, row)), spec), raw: { appId, spec, row } satisfies CustomRaw }];
    });
  };

  /** 줄 아래 caption — 시각은 줄 앞에 이미 있다(같은 말이면 두 번 쓰지 않는다) */
  // 회의록(O-64 — 회의 하나에 액션 아이템): 줄 아래 「액션 아이템 2개 남음」, 펼치면 회의록 한 장
  const meeting = isMeetingSpec(spec);
  const actionsWord = (row: CustomRowData) => {
    const c = actionCount(typeof row.data.actions === "string" ? row.data.actions : "");
    return c.open ? tr("records.meetingActionsLeft", { open: c.open }) : c.done ? tr("records.meetingActionsAllDone", { n: c.done }) : "";
  };
  const subOf = (entry: Entry) => {
    const row = (entry.raw as CustomRaw).row;
    const raw0 = unitsOnce(rowSub(spec, rowOfCustom(spec, row)), spec);
    const raw = raw0 === entry.time ? "" : raw0;
    return meeting ? [raw, actionsWord(row)].filter(Boolean).join(" · ") : raw;
  };
  const total = (entries: Entry[]) => dayTotal(spec, entries.map((e) => (e.raw as CustomRaw).row));
  const counted = !!m && m.kind !== "rating";

  const Line = ({ entry }: { entry: Entry }) => {
    const sub = subOf(entry);
    return (
      <span className="mine-line">
        <span className="mine-line__title">{entry.title}</span>
        {sub && <span className="t-caption mine-line__sub">{sub}</span>}
      </span>
    );
  };

  const Editor = ({ entry, onDone, onDelete }: { entry: Entry; onDone(): void; onDelete?(): void }) =>
    meeting ? (
      <MeetingRecord appId={appId} spec={spec} row={(entry.raw as CustomRaw).row} onDone={onDone} {...(onDelete ? { onDelete } : {})} form={(close) => <RowForm appId={appId} spec={spec} row={(entry.raw as CustomRaw).row} onDone={close} {...(onDelete ? { onDelete } : {})} />} />
    ) : (
      <RowForm appId={appId} spec={spec} row={(entry.raw as CustomRaw).row} onDone={onDone} {...(onDelete ? { onDelete } : {})} />
    );

  const Head = () => {
    const t = useT();
    const today = todayIso();
    const data = useLoad(() => rowsOf(appId), []);
    const [adding, setAdding] = useState(false);
    const rows = data.data?.rows ?? [];
    const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
    const byDay = days.map((d) => dayTotal(spec, rows.filter((r) => rowWhen(spec, r)?.date === d)));
    const todayValue = byDay[13] ?? 0;
    const week = byDay.slice(6, 13);
    const avg = week.reduce((a, b) => a + b, 0) / 7;
    return (
      <section className="mine-head" aria-label={name}>
        <p className="t-label lens-eyebrow mine-head__eyebrow">{t("records.customHeadToday", { name })}</p>
        <div className="mine-head__count">
          <Numeral value={data.data ? num(todayValue) : "–"} unit={unit} label={t("records.customTodayLabel", { name, value: `${num(todayValue)}${unit}` })} />
        </div>
        <p className="t-caption mine-head__avg">
          {t("records.customAvg7", { n: num(avg >= 100 ? Math.round(avg) : avg) })}
          {unit}
          {typeof spec.desc === "string" && spec.desc ? ` · ${spec.desc}` : ""}
        </p>
        <Spark data={byDay} highlight={13} height={56} label={t("records.customSparkLabel", { name, value: `${num(todayValue)}${unit}` })} />
        <div className="mine-head__days t-caption" aria-hidden="true">
          <span>{Number(days[0]!.slice(5, 7))}.{Number(days[0]!.slice(8, 10))}</span>
          <span>{t("records.customTodayWord")}</span>
        </div>
        {adding ? (
          <RowForm appId={appId} spec={spec} row={null} onDone={() => setAdding(false)} />
        ) : (
          <WordLinks className="mine-head__acts" items={[{ label: t("records.customAdd", { name }), onClick: () => setAdding(true) }]} />
        )}
      </section>
    );
  };

  return {
    id: customLensId(appId),
    label: name,
    grain: "--ink-3",
    order: 300 + index,
    load,
    Head,
    Line,
    Editor,
    dayValue: total,
    /** 「물 마시기 1,600ml」(세는 칸이 숫자일 때) */
    summary: (entries) => (counted ? `${name} ${num(total(entries))}${unit}` : name),
    /** 한 줄짜리가 셋 이상이면 「물 마시기 다섯 번 · 1,600ml」 한 줄로 */
    fold: (entries) => (entries.length >= 3 && entries.every((e) => !subOf(e) && e.title.length <= 20) ? `${tr("records.customFold", { name, count: koCount(entries.length) })}${counted ? ` · ${num(total(entries))}${unit}` : ""}` : null),
  };
}

/** 칸 하나 입력(종류마다) */
function ColInput({ c, value, onChange }: { c: CustomColDef; value: Value | undefined; onChange: (v: Value) => void }) {
  const t = useT();
  const s = value == null ? "" : Array.isArray(value) ? value.join(", ") : String(value);
  if (c.kind === "select" && c.options?.length)
    return (
      <div className="mine-form__pick" role="radiogroup" aria-label={c.header}>
        <span className="t-label mine-form__label">{c.header}</span>
        {c.options.map((o) => (
          <WordLink key={o} label={o} current={s === o} seal={s === o} onClick={() => onChange(s === o ? null : o)} />
        ))}
      </div>
    );
  if (c.kind === "rating") {
    const n = typeof value === "number" ? value : 0;
    return (
      <div className="mine-form__pick" role="radiogroup" aria-label={c.header}>
        <span className="t-label mine-form__label">{c.header}</span>
        {Array.from({ length: c.max ?? 5 }, (_, i) => (
          <button key={i} type="button" className={`mine-dot${i < n ? " is-on" : ""}`} aria-label={t("records.customScoreN", { n: i + 1 })} aria-pressed={i + 1 === n} onClick={() => onChange(i + 1 === n ? null : i + 1)}>
            <span />
          </button>
        ))}
      </div>
    );
  }
  if (c.kind === "check")
    return (
      <div className="mine-form__pick">
        <span className="t-label mine-form__label">{c.header}</span>
        <WordLink label={value === true ? t("records.customYes") : t("records.customNoO")} seal={value === true} onClick={() => onChange(value !== true)} />
      </div>
    );
  const type = c.kind === "date" ? "date" : c.kind === "time" ? "time" : c.kind === "number" || c.kind === "duration" ? "number" : "text";
  return (
    <Field
      label={c.unit ? `${c.header} (${c.unit})` : c.header}
      value={s}
      type={type}
      multiline={c.kind === "longtext"}
      {...(type === "number" ? { inputMode: "decimal" as const } : {})}
      onChange={(v) => onChange(type === "number" ? (v === "" ? null : Number(v)) : c.kind === "list" ? v.split(",").map((x) => x.trim()).filter(Boolean) : v)}
    />
  );
}

/** 줄 칸 고치기·새 줄 — 다 쓰면 저장(바뀐 칸만) */
function RowForm({ appId, spec, row, onDone, onDelete }: { appId: number; spec: CustomSpecInfo; row: CustomRowData | null; onDone(): void; onDelete?(): void }) {
  const t = useT();
  const today = todayIso();
  const now = new Date();
  const init: Values = row ? rowOfCustom(spec, row).values : { ...(spec.date ? { [spec.date]: today } : {}) };
  const tcol = spec.cols.find((c) => c.kind === "time");
  if (!row && tcol) init[tcol.key] = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const [v, setV] = useState<Values>(init);
  const [err, setErr] = useState<string | null>(null);
  const cols = spec.cols.filter((c) => !c.hidden && c.kind !== "doc");
  const save = async () => {
    try {
      const why = await saveCustomRow(appId, spec, row ? rowOfCustom(spec, row) : null, v);
      if (why) return setErr(why);
      lensChanged(customLensId(appId));
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("records.customSaveFailed"));
    }
  };
  return (
    <div className="mine-form">
      {cols.map((c) => (
        <ColInput key={c.key} c={c} value={v[c.key]} onChange={(x) => setV((o) => ({ ...o, [c.key]: x }))} />
      ))}
      {err && <p className="t-caption t-seal">{t("records.customNeedsCheck", { err })}</p>}
      <WordLinks
        items={[
          { label: t("records.customSave"), seal: true, onClick: () => void save() },
          ...(row
            ? [
                {
                  label: t("records.customDelete"),
                  onClick: async () => {
                    if (onDelete) return onDelete();
                    await customApi.removeRow(appId, row.id);
                    lensChanged(customLensId(appId));
                    onDone();
                  },
                },
              ]
            : []),
          { label: t("records.customCancel"), onClick: onDone },
        ]}
      />
    </div>
  );
}

const KIND_WORD: Record<string, string> = {
  get date() {
    return tr("records.customKindDate");
  },
  get time() {
    return tr("records.customKindTime");
  },
  get number() {
    return tr("records.customKindNumber");
  },
  get rating() {
    return tr("records.customKindFive");
  },
  get text() {
    return tr("records.customKindText");
  },
};
const examples = () => [tr("records.customEx1"), tr("records.customEx2"), tr("records.customEx3"), tr("records.customEx4")];

/** 「+」 지면: 한 문장 → OTTO 초안 → 확인 */
function NewLens() {
  const t = useT();
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<LensDraft | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const propose = (said: string) => {
    const d = draftLens(said);
    setText(said);
    setDraft(d);
    setName(d?.name ?? "");
    setErr(null);
  };
  const create = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const n = name.trim() || draft.name;
      const spec: CustomSpecInfo = { ...draft.spec, record: { title: draft.spec.record!.title.replace(draft.name, n), ...(draft.spec.record?.sub ? { sub: draft.spec.record.sub } : {}) } };
      const { app } = await customApi.create(n, spec);
      lensChanged(customLensId(app.id));
      openLens(customLensId(app.id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("records.customCreateFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mine-new" aria-label={t("records.customNewLens")}>
      <p className="t-label lens-eyebrow mine-new__eyebrow">{t("records.customNewLens")}</p>
      <h2 className="t-display mine-new__q">{t("records.customNewQ")}</h2>
      <div className="mine-new__ask">
        <Field label={t("records.customNewField")} hideLabel serif value={text} placeholder={t("records.customEx1")} onChange={setText} onSubmit={propose} />
        <WordLink label={t("records.customShowOtto")} seal={!!text.trim() && !draft} disabled={!text.trim()} onClick={() => propose(text)} />
      </div>
      {!draft && <EmptyLine sentence={t("records.customSayLike")} examples={examples()} onExample={propose} />}
      {draft && (
        <div className="mine-draft">
          <Lead>{draft.say}</Lead>
          <Field label={t("records.customLensName")} value={name} onChange={setName} />
          <ol className="mine-draft__cols" aria-label={t("records.customDraftCols")}>
            {draft.spec.cols.map((c) => (
              <li key={c.key} className="mine-draft__col">
                <span className="t-body">{c.header}</span>
                <span className="t-caption mine-draft__kind">
                  {KIND_WORD[c.kind] ?? c.kind}
                  {c.unit ? ` · ${c.unit}` : ""}
                  {c.required ? t("records.customRequired") : ""}
                </span>
              </li>
            ))}
          </ol>
          {err && <p className="t-caption t-seal">{t("records.customNeedsCheck", { err })}</p>}
          <div className="mine-draft__acts">
            <Button busy={busy} onClick={() => void create()}>
              {t("records.customCreate")}
            </Button>
            <WordLink label={t("records.customRetry")} onClick={() => setDraft(null)} />
          </div>
        </div>
      )}
    </section>
  );
}

/** 만든 렌즈 목록(보관한 것 빼고) — 렌즈 줄이 「+」 앞에 낱말로 놓는다 */
export async function more(): Promise<LensDef[]> {
  const { apps } = await cached("custom:apps", 15_000, () => recordsApi.customApps());
  return apps
    .filter((a: CustomAppInfo) => !a.archivedAt && isSpec(a.spec))
    .map((a, i) => customLens({ id: a.id, name: a.name, spec: a.spec as unknown as CustomSpecInfo }, i));
}

const plus: LensDef = {
  id: "new",
  label: "+",
  grain: "--ink-3",
  order: 900,
  hidden: true,
  load: async () => [],
  Head: NewLens,
  Line: () => null,
};

export default plus;
