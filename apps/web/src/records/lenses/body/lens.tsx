// 몸 렌즈 — docs/design.md §5.3. 기록장의 같은 흐름에서 운동·몸 재기 줄만 남기고 맨 위 대표 자리를 바꾼다.
// 대표 자리: 이번 주 큰 숫자 「3/4」(주 목표에 묶여 있으면 — 없으면 이번 주 횟수) + 요일 7칸 점 줄 + 달린 거리·체중 가는 선 + 웨이트 종목별 최근 무게(괘선 표).
// 줄: 「달리기 5.0km · 32:10 · 6′26″/km」, 웨이트는 펼치면 종목·무게·횟수 표(괘선만), 가져온 것은 caption 「워치에서」.
// 셈은 model.ts(U38 운동 셈을 옮김), 읽기·쓰기는 /api/records/workout · 세트는 /api/workouts/:id(/sets).
import { useEffect, useState, type CSSProperties } from "react";
import { DotRow, Field, Numeral, Spark, WordLinks } from "../../../design/index.ts";
import { planApi, type Goal, type PlanOverview } from "../../../plan/plan-api.ts";
import type { DateRange, Entry, LensDef } from "../../lens-types.ts";
import type { Row } from "../../model.ts";
import { workoutApi, type WorkoutApi, type WorkoutSetData } from "../../records-api.ts";
import { addDays, entryOf, latestDate, listRows, numOf, numText, patchChanged, rowOfEntry, sameDayTime, shortDate, str, todayStr } from "../kit/data.ts";
import { ReadingMarkdown } from "../../writing/reading-md.tsx";
import { FieldPair, LineEditor } from "../kit/editor.tsx";
import { LensLine } from "../kit/line.tsx";
import {
  addSet,
  blankSet,
  bodyTitle,
  draftsOf,
  dropSet,
  fmtDur,
  fromWatch,
  kindOf,
  latestLifts,
  parseDurationText,
  patchSet,
  runSeries,
  setsPayload,
  weekCount,
  weekDots,
  matchesFilter,
  KIND_TABS,
  kmOne,
  weekIndex,
  weekRange,
  weightErrors,
  weightSeries,
  type LiftTop,
  type SetDraft,
} from "./model.ts";
import { t as tr, useT } from "../../../i18n.ts";
import "./lens.css";

const APP = "workout";
const LENS = "body";

// ── 줄 ──

/** 시각: 운동은 시작 시각, 없으면 손으로 넣은 시각(가져온 것은 넣은 시각이 뜻이 없어 비운다) */
const timeOf = (r: Row) => str(r, "startTime").slice(0, 5) || (fromWatch(r) ? undefined : sameDayTime(str(r, "date"), r.createdAt));

export function bodyEntry(r: Row): Entry {
  return entryOf(LENS, r, bodyTitle(r), { time: timeOf(r), amount: numOf(r, "distanceM") ?? numOf(r, "weightKg") ?? undefined });
}

export async function loadBody(range: DateRange): Promise<Entry[]> {
  return (await listRows(APP, range)).map(bodyEntry);
}

/** 줄 아래 caption — 제목(러닝)·태그·측정 기계, 가져온 것은 「워치에서」 */
export function bodySub(r: Row): string {
  const k = kindOf(r);
  const bits: string[] = [];
  if (k === "run" && str(r, "title").trim()) bits.push(str(r, "title").trim());
  if (k === "weight" || k === "other") {
    const d = numOf(r, "durationS");
    if (d) bits.push(tr("records.bodyMinutes", { n: Math.round(d / 60) }));
    const tags = Array.isArray(r.values.tags) ? (r.values.tags as string[]) : [];
    if (tags.length && k === "other") bits.push(tags.join(" · "));
  }
  if (k === "body" && str(r, "device")) bits.push(str(r, "device"));
  if (fromWatch(r)) bits.push(tr("records.bodyFromWatch"));
  return bits.join(" · ");
}

export function BodyLine({ entry }: { entry: Entry }) {
  const r = rowOfEntry(entry);
  return <LensLine title={bodyTitle(r)} sub={bodySub(r)} />;
}

// ── 고치기 ──

type Sets = Pick<WorkoutApi, "get" | "setSets">;

/** 웨이트 저장 — 제목·메모는 바뀐 칸만 PATCH, 세트가 바뀌었으면 PUT …/sets 에 통째로(U38 saveWeight 와 같은 규칙) */
export async function saveWeightEdit(row: Row, input: { title: string; note: string; sets: SetDraft[]; original: WorkoutSetData[] }, deps: { sets?: Pick<WorkoutApi, "setSets">; patch?: Parameters<typeof patchChanged>[3] } = {}): Promise<string | null> {
  const errs = weightErrors(str(row, "date"), input.sets);
  if (errs.length) return errs[0]!;
  await patchChanged(APP, row, { title: input.title.trim(), note: input.note.trim() }, deps.patch);
  const next = setsPayload(input.sets);
  if (JSON.stringify(next) !== JSON.stringify(setsPayload(draftsOf(input.original)))) await (deps.sets ?? workoutApi).setSets(row.id, next);
  return null;
}

/** 세트 표 — 괘선만. 칸은 글자처럼 보이다가 누르면 인주 밑줄(고치기) */
export function SetsTable({ sets, onChange }: { sets: SetDraft[]; onChange?: (s: SetDraft[]) => void }) {
  const t = useT();
  const ro = !onChange;
  const cell = (i: number, key: "exercise" | "weightKg" | "reps", label: string) => {
    const s = sets[i]!;
    const v = key === "exercise" ? s.exercise : s[key] == null ? "" : String(s[key]);
    if (ro) return v || "—";
    return (
      <input
        className="lens-table__cell"
        aria-label={t("records.bodySetCell", { n: i + 1, label })}
        value={v}
        inputMode={key === "exercise" ? "text" : "decimal"}
        onChange={(e) => {
          const typed = e.target.value;
          if (key === "exercise") onChange(patchSet(sets, i, { exercise: typed }));
          else {
            const n = numText(typed);
            onChange(patchSet(sets, i, { [key]: n === null || Number.isNaN(n) ? null : n }));
          }
        }}
      />
    );
  };
  return (
    <table className="lens-table body-sets">
      <thead>
        <tr>
          <th scope="col" className="body-sets__no">
            {t("records.bodySet")}
          </th>
          <th scope="col">{t("records.bodyExercise")}</th>
          <th scope="col" className="lens-table__num">
            kg
          </th>
          <th scope="col" className="lens-table__num">
            {t("records.bodyRepsUnit")}
          </th>
          {!ro && (
            <th scope="col" className="body-sets__drop">
              <span className="d-sr">{t("records.bodyRemove")}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {sets.map((s, i) => (
          <tr key={i}>
            <td className="t-caption body-sets__no">{i + 1}</td>
            <td className="t-body">{cell(i, "exercise", t("records.bodyExercise"))}</td>
            <td className="lens-table__num">{cell(i, "weightKg", t("records.bodyWeightCell"))}</td>
            <td className="lens-table__num">{cell(i, "reps", t("records.bodyRepsCell"))}</td>
            {!ro && (
              <td className="body-sets__drop">
                <button type="button" className="t-caption body-sets__x" aria-label={t("records.bodyRemoveSet", { n: i + 1 })} onClick={() => onChange(dropSet(sets, i))}>
                  {t("records.bodyRemove")}
                </button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeightEditor({ r, onDone, api = workoutApi }: { r: Row; onDone(): void; api?: Sets }) {
  const t = useT();
  const [original, setOriginal] = useState<WorkoutSetData[] | null>(null);
  const [sets, setSets] = useState<SetDraft[]>([]);
  const [title, setTitle] = useState(str(r, "title"));
  const [note, setNote] = useState(str(r, "note"));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.get(r.id).then(
      (w) => {
        if (!live) return;
        setOriginal(w.workout.sets);
        setSets(draftsOf(w.workout.sets));
      },
      (e: unknown) => live && setErr(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, r.id]);
  const dirty = original !== null && (title.trim() !== str(r, "title") || note.trim() !== str(r, "note") || JSON.stringify(setsPayload(sets)) !== JSON.stringify(setsPayload(draftsOf(original))));
  return (
    <LineEditor app={APP} row={r} title={bodyTitle(r)} dirty={dirty} onSave={() => saveWeightEdit(r, { title, note, sets, original: original ?? [] }, { sets: api })} onDone={onDone}>
      {original === null ? (
        <p className="t-caption">{err ? t("records.bodySetsReadFailed", { err }) : " "}</p>
      ) : (
        <>
          <SetsTable sets={sets} onChange={setSets} />
          <WordLinks items={[{ label: t("records.bodyAddSet"), onClick: () => setSets(sets.length ? addSet(sets) : [blankSet()]) }]} className="body-sets__add" />
        </>
      )}
      {/* 표가 든 메모(O-113 — 나날로그 웨이트 본문)는 표로 읽는다 */}
      {/^\|/m.test(note) && <ReadingMarkdown md={note} />}
      {note.includes("\n") ? (
        <>
          <Field label={t("records.bodyTitle")} value={title} onChange={setTitle} />
          {/* 한 줄 칸은 고칠 때 줄바꿈을 지운다 */}
          <Field label={t("records.bodyNote")} value={note} onChange={setNote} multiline />
        </>
      ) : (
        <FieldPair>
          <Field label={t("records.bodyTitle")} value={title} onChange={setTitle} />
          <Field label={t("records.bodyNote")} value={note} onChange={setNote} />
        </FieldPair>
      )}
    </LineEditor>
  );
}

function RunEditor({ r, onDone }: { r: Row; onDone(): void }) {
  const t = useT();
  const m = numOf(r, "distanceM");
  const [km, setKm] = useState(m == null ? "" : String(Number((m / 1000).toFixed(2))));
  const [time, setTime] = useState(fmtDur(numOf(r, "durationS")));
  const [title, setTitle] = useState(str(r, "title"));
  const [note, setNote] = useState(str(r, "note"));
  const dirty = km !== (m == null ? "" : String(Number((m / 1000).toFixed(2)))) || time !== fmtDur(numOf(r, "durationS")) || title !== str(r, "title") || note !== str(r, "note");
  const save = async () => {
    const k = numText(km);
    if (k !== null && (Number.isNaN(k) || k < 0)) return t("records.bodyKmNeeded");
    const [sec, why] = parseDurationText(time);
    if (why) return why;
    await patchChanged(APP, r, { distanceM: k === null ? null : Math.round(k * 1000), durationS: sec, title: title.trim(), note: note.trim() });
    return null;
  };
  return (
    <LineEditor app={APP} row={r} title={bodyTitle(r)} dirty={dirty} onSave={save} onDone={onDone}>
      <FieldPair>
        <Field label={t("records.bodyDistanceKm")} value={km} onChange={setKm} inputMode="decimal" autoFocus />
        <Field label={t("records.bodyTime")} value={time} onChange={setTime} note={t("records.bodyTimeNote")} />
      </FieldPair>
      <FieldPair>
        <Field label={t("records.bodyTitle")} value={title} onChange={setTitle} />
        <Field label={t("records.bodyNote")} value={note} onChange={setNote} />
      </FieldPair>
    </LineEditor>
  );
}

function MeasureEditor({ r, onDone }: { r: Row; onDone(): void }) {
  const t = useT();
  const keys = [
    ["weightKg", t("records.bodyWeight"), "kg"],
    ["muscleKg", t("records.bodyMuscle"), "kg"],
    ["fatPct", t("records.bodyFatPct"), "%"],
  ] as const;
  const init = Object.fromEntries(keys.map(([k]) => [k, numOf(r, k) == null ? "" : String(numOf(r, k))])) as Record<(typeof keys)[number][0], string>;
  const [v, setV] = useState(init);
  const [note, setNote] = useState(str(r, "note"));
  const dirty = JSON.stringify(v) !== JSON.stringify(init) || note !== str(r, "note");
  const save = async () => {
    const out: Record<string, number | null> = {};
    for (const [k, name] of keys) {
      const n = numText(v[k]);
      if (n !== null && Number.isNaN(n)) return t("records.bodyNumberNeeded", { name });
      out[k] = n;
    }
    await patchChanged(APP, r, { ...out, note: note.trim() });
    return null;
  };
  return (
    <LineEditor app={APP} row={r} title={bodyTitle(r)} dirty={dirty} onSave={save} onDone={onDone}>
      <div className="body-measure">
        {keys.map(([k, name, unit]) => (
          <Field key={k} label={`${name} · ${unit}`} value={v[k]} onChange={(typed) => setV({ ...v, [k]: typed })} inputMode="decimal" />
        ))}
      </div>
      <Field label={t("records.bodyNote")} value={note} onChange={setNote} />
    </LineEditor>
  );
}

function OtherEditor({ r, onDone }: { r: Row; onDone(): void }) {
  const t = useT();
  const [title, setTitle] = useState(str(r, "title"));
  const [time, setTime] = useState(fmtDur(numOf(r, "durationS")));
  const [note, setNote] = useState(str(r, "note"));
  const dirty = title !== str(r, "title") || time !== fmtDur(numOf(r, "durationS")) || note !== str(r, "note");
  const save = async () => {
    const [sec, why] = parseDurationText(time);
    if (why) return why;
    await patchChanged(APP, r, { title: title.trim(), durationS: sec, note: note.trim() });
    return null;
  };
  return (
    <LineEditor app={APP} row={r} title={bodyTitle(r)} dirty={dirty} onSave={save} onDone={onDone}>
      <FieldPair>
        <Field label={t("records.bodyWhat")} value={title} onChange={setTitle} autoFocus />
        <Field label={t("records.bodyTime")} value={time} onChange={setTime} />
      </FieldPair>
      <Field label={t("records.bodyNote")} value={note} onChange={setNote} />
    </LineEditor>
  );
}

export function BodyEditor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const r = rowOfEntry(entry);
  const k = kindOf(r);
  if (k === "weight") return <WeightEditor r={r} onDone={onDone} />;
  if (k === "run") return <RunEditor r={r} onDone={onDone} />;
  if (k === "body") return <MeasureEditor r={r} onDone={onDone} />;
  return <OtherEditor r={r} onDone={onDone} />;
}

// ── 대표 자리 ──

/** 이번 주 운동을 세는 주 목표(첫째 것) — 운동 기록을 세는 count 목표만 */
export function weekGoalOf(o: PlanOverview | null): Goal | null {
  const goals = o?.levels.week?.goals ?? [];
  return goals.find((g) => g.status !== "dropped" && g.measure.source === "workout" && g.progress.kind === "count") ?? null;
}

const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** 대표 자리의 몸(상태 없음 — 시험이 그대로 그린다) */
export function BodyHeadBody({ rows, today, goal, lifts }: { rows: Row[]; today: string; goal: Goal | null; lifts: LiftTop[] | null }) {
  const t = useT();
  const wr = weekRange(today);
  const moved = weekDots(rows, today);
  const count = weekCount(rows, today);
  const prog = goal?.progress.kind === "count" ? goal.progress : null;
  // 목표가 한 종류만 세면(러닝 주 3번) 그 종류 날만 채운 점, 다른 운동 날은 작은 점 — 큰 숫자와 점 줄이 같은 것을 센다
  const filter = prog && goal && goal.measure.source !== "check" ? goal.measure.filter : undefined;
  const dots = filter ? weekDots(rows, today, matchesFilter(filter)) : moved;
  const soft = moved.map((m, i) => m && !dots[i]);
  const movedDays = moved.filter(Boolean).length;
  const goalWord = filter?.kind ? (KIND_TABS.find((x) => x.id === filter.kind)?.label ?? filter.kind) : t("records.bodyGoal");
  const runs = runSeries(rows, 12);
  const weights = weightSeries(rows).slice(-12);
  const lastRun = runs.at(-1);
  const avgRun = runs.length ? runs.reduce((s, r) => s + r.km, 0) / runs.length : 0;
  const lastW = weights.at(-1);
  const firstW = weights[0];
  const cur = prog ? (prog.current ?? count) : count;
  const movedNote = filter && soft.some(Boolean) ? t("records.bodyMovedNote", { days: movedDays, goal: goalWord, n: Math.round(cur) }) : null;
  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">
          {t("records.bodyThisWeek")} · {shortDate(wr.from)} – {shortDate(wr.to)}
        </p>
      </div>
      <div className="lens-head__figure body-head__figure">
        {prog ? (
          <Numeral value={`${Math.round(cur)}/${prog.target}`} label={t("records.bodyGoalLabel", { target: prog.target, n: Math.round(cur) })} {...(prog.achieved ? { tone: "pine" as const } : {})} />
        ) : (
          <Numeral value={count} unit={t("records.bodyTimesUnit")} label={t("records.bodyWeekCountLabel", { count })} />
        )}
      </div>
      <p className="t-lead lens-head__note body-head__goal">{goal ? goal.text : t("records.bodyWeekWorkouts")}</p>
      <div className="body-head__week">
        <DotRow week filled={dots} soft={soft} today={weekIndex(today)} label={`${t("records.bodyWeekDotsLabel", { days: movedDays })}${filter ? t("records.bodyWeekDotsOf", { goal: goalWord, days: dots.filter(Boolean).length }) : ""}`} />
        {movedNote && <p className="t-caption body-head__moved">{movedNote}</p>}
      </div>

      {(runs.length > 1 || weights.length > 1) && (
        <div className="body-head__charts">
          {runs.length > 1 && (
            <figure className="body-chart">
              <figcaption className="body-chart__cap">
                <span className="t-label">{t("records.bodyRunDistance")}</span>
                <span className="body-chart__n">
                  {one(lastRun!.km)}
                  <span className="body-chart__u">km</span>
                </span>
              </figcaption>
              <Spark kind="line" data={runs.map((r) => r.km)} highlight={runs.length - 1} grain="body" height={56} label={t("records.bodyRunSparkLabel", { count: runs.length, km: one(lastRun!.km) })} />
              <p className="t-caption body-chart__foot">
                {t("records.bodyRunFoot", { count: runs.length, km: one(avgRun) })}
              </p>
            </figure>
          )}
          {weights.length > 1 && (
            <figure className="body-chart">
              <figcaption className="body-chart__cap">
                <span className="t-label">{t("records.bodyWeight")}</span>
                <span className="body-chart__n">
                  {one(lastW!.kg)}
                  <span className="body-chart__u">kg</span>
                </span>
              </figcaption>
              <Spark kind="line" data={weights.map((w) => w.kg)} highlight={weights.length - 1} grain="body" height={56} label={t("records.bodyWeightSparkLabel", { count: weights.length, kg: one(lastW!.kg) })} />
              <p className="t-caption body-chart__foot">
                {t("records.bodySince", { date: shortDate(firstW!.date) })} {lastW!.kg - firstW!.kg <= 0 ? "−" : "+"}
                {one(Math.abs(lastW!.kg - firstW!.kg))}kg
              </p>
            </figure>
          )}
        </div>
      )}

      {lifts && lifts.length > 0 && (
        <section className="lens-head__section" aria-label={t("records.bodyLiftsLabel")}>
          <table className="lens-table body-lifts">
            <thead>
              <tr>
                <th scope="col">{t("records.bodyTabWeight")}</th>
                <th scope="col" className="lens-table__num">
                  {t("records.bodyLatest")}
                </th>
                <th scope="col" className="lens-table__num">
                  {t("records.bodyPrevious")}
                </th>
              </tr>
            </thead>
            <tbody>
              {lifts.slice(0, 6).map((l, i) => (
                <tr key={l.exercise} style={{ "--i": i } as CSSProperties}>
                  <td>
                    <span className="t-body">{l.exercise}</span>
                    <span className="t-caption body-lifts__date"> {shortDate(l.date)}</span>
                  </td>
                  <td className="lens-table__num">
                    {l.weightKg ?? "—"}
                    <span className="body-chart__u">kg</span>
                    {l.reps != null && <span className="body-lifts__reps"> ×{l.reps}</span>}
                  </td>
                  <td className={`lens-table__num body-lifts__delta${l.delta && l.delta > 0 ? " t-pine" : ""}`}>{l.delta == null ? "" : l.delta === 0 ? t("records.bodySame") : `${l.delta > 0 ? "+" : "−"}${Math.abs(l.delta)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

/** 대표 자리 자료 — 최근 120일 운동 + 이번 주 목표 + 최근 웨이트 넷의 세트. 흐름 줄이 바뀌면 다시 읽는다 */
function useBodyHead(dep: unknown, today: string) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [lifts, setLifts] = useState<LiftTop[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const rs = await listRows(APP, { from: addDays(today, -120), to: today });
        if (!live) return;
        setRows(rs);
        setError(null);
        const recent = rs.filter((r) => kindOf(r) === "weight").sort((a, b) => (str(a, "date") < str(b, "date") ? 1 : -1)).slice(0, 4);
        const got = await Promise.all(recent.map((r) => workoutApi.get(r.id).then((w) => ({ date: str(r, "date"), sets: w.workout.sets }), () => null)));
        if (live) setLifts(latestLifts(got.filter((x): x is { date: string; sets: WorkoutSetData[] } => x !== null)));
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    planApi.overview(today).then(
      (o) => live && setGoal(weekGoalOf(o)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [dep, today]);
  return { rows, goal, lifts, error };
}

export function BodyHead({ entries }: { range: DateRange; entries: Entry[] }) {
  const t = useT();
  const today = todayStr();
  const { rows, goal, lifts, error } = useBodyHead(entries, today);
  return (
    <section className="lens-head body-head" aria-label={t("records.bodyTabBody")}>
      {rows ? (
        <BodyHeadBody rows={rows} today={today} goal={goal} lifts={lifts} />
      ) : error ? (
        <p className="t-caption lens-head__error">{t("records.bodyReadFailed", { error })}</p>
      ) : (
        <div className="lens-head__top">
          <p className="t-label lens-head__eyebrow">{t("records.bodyThisWeek")}</p>
        </div>
      )}
    </section>
  );
}

/** 달·해 줌의 농담 — 그날 운동 횟수(몸 재기 빼고) */
export function bodyDayValue(entries: Entry[]): number {
  return entries.filter((e) => kindOf(rowOfEntry(e)) !== "body").length;
}

/** 날 머리 요약 — 「달리기 7.7km」「웨이트」, 둘까지. 몸 재기만 있으면 「체중」 */
export function bodySummary(entries: Entry[]): string {
  const rows = entries.map(rowOfEntry);
  const out: string[] = [];
  const runs = rows.filter((r) => kindOf(r) === "run");
  if (runs.length) {
    const m = runs.reduce((a, r) => a + (numOf(r, "distanceM") ?? 0), 0);
    out.push(m ? `${tr("records.bodyRunWord")} ${kmOne(m)}km` : tr("records.bodyRunWord"));
  }
  if (rows.some((r) => kindOf(r) === "weight")) out.push(tr("records.bodyTabWeight"));
  const other = rows.find((r) => kindOf(r) === "other");
  if (other) out.push(str(other, "title").trim() || tr("records.bodyWorkout"));
  if (!out.length && rows.length) out.push(tr("records.bodyWeight"));
  return out.slice(0, 2).join(" · ");
}

const lens: LensDef = {
  id: LENS,
  get label() {
    return tr("records.bodyTabBody");
  },
  grain: "--grain-body",
  order: 20,
  load: loadBody,
  Head: BodyHead,
  Line: BodyLine,
  Editor: BodyEditor,
  editorOwnsActs: true,
  quietWhenEmpty: true,
  latest: (before: string) => latestDate(APP, before),
  dayValue: bodyDayValue,
  summary: bodySummary,
};
export default lens;
