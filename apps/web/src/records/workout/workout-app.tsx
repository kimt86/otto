// 운동 화면(U38 — 모모 nanalog/workout/workout-app.tsx 를 OTTO API 로 다시 짬). 주소: #/records/workout(웨이트) · /run(러닝) · /body(몸) · /other(그 밖).
// 탭 넷: 웨이트 — 종목·세트 입력(세트 추가·무게·횟수), 저장은 POST /api/workouts 에 sets 배열을 그대로 보낸다(있던 운동은 바뀐 칸만 PATCH + 세트는 PUT …/sets).
//       러닝 — 거리(km)·시간을 적으면 그 자리에서 페이스(6'05"/km)가 보인다. 몸 — 체성분 재기(체중·골격근·체지방). 그 밖 — 수영·자전거·걷기 같은 「운동 한 번」.
// 모모와 다른 점: 구글 시트(러닝·체성분·웨이트 시트 찾기·만들기)가 없다 — 글은 /api/records/workout 한 곳, 웨이트는 문서 대신 세트 표(rec_workout_sets).
//   러닝·몸 탭 위 추이 그래프는 G1-4 에서 모모 chart.tsx 를 옮겼다(workout/chart.tsx). 가져오기(Garmin·Apple 건강 파일 흐름)는 옮기지 않았다(건강 입구 /ingest/health 는 core 가 받는다 — open-items U38).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AuthError } from "../../api.ts";
import { tabPathHash } from "../../nav.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { Sheet } from "../../ui/sheet.tsx";
import { Tabs } from "../../design/legacy/legacy-ui.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { ColForm, createRecord, saveChanged } from "../col-form.tsx";
import { Busy, errText, Fab, Field, NumberInput, PageHead, Segmented, SheetActions, shortDay, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Col, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { recordsApi, workoutApi, type RecordAppInfo, type WorkoutApi, type WorkoutSetData } from "../records-api.ts";
import type { AppScreenProps } from "../space.tsx";
import {
  addSet,
  blankSet,
  bodyLine,
  dropSet,
  draftsOf,
  fmtDur,
  fmtKm,
  fmtPace,
  kindTabOf,
  KIND_TABS,
  numOf,
  ofKind,
  paceOf,
  parseDurationText,
  patchSet,
  runPace,
  setsPayload,
  setsSummary,
  str,
  volumeKg,
  weekCount,
  weekRange,
  weightDelta,
  weightErrors,
  type SetDraft,
  type WorkoutKind,
} from "./workout-model.ts";
import { WorkoutTrends } from "./chart.tsx";
import "./workout.css";

const go = (kind: WorkoutKind) => {
  location.hash = tabPathHash("records", "workout", ...(kind === "weight" ? [] : [kind]));
};
const KIND_COL: Col = { key: "kind", header: "종류", kind: "select", hidden: true };
const keep = (cols: Col[], keys: string[]) => keys.flatMap((k) => cols.find((c) => c.key === k) ?? []);

// ── 웨이트 저장 흐름(화면 밖 — 시험이 가짜 API 로 바로 부른다) ──

export interface WeightInput {
  /** 있던 운동(없으면 새로) */
  row: Row | null;
  /** 있던 운동의 세트(고쳤는지 보려고) */
  original?: WorkoutSetData[];
  date: string;
  title: string;
  note: string;
  sets: SetDraft[];
}
/** 제목을 안 적었으면 종목 이름들로(「벤치프레스·스쿼트」) */
export const weightTitle = (title: string, sets: SetDraft[]) => title.trim() || [...new Set(setsPayload(sets).map((s) => s.exercise))].join("·");

/**
 * 웨이트 한 번 저장 — 틀린 데가 있으면 까닭 글을 돌려주고(서버에 가지 않음), 아니면 쓰고 null.
 * 새 운동은 POST /api/workouts {fields, sets}(sets 배열 그대로), 있던 운동은 바뀐 칸만 PATCH 하고 세트가 바뀌었으면 PUT …/sets.
 */
export async function saveWeight(info: RecordAppInfo, w: WeightInput, deps: { records?: Pick<typeof recordsApi, "patch"> | undefined; workouts?: Pick<WorkoutApi, "create" | "setSets"> | undefined } = {}): Promise<string | null> {
  const errs = weightErrors(w.date, w.sets);
  if (errs.length) return errs[0]!;
  const workouts = deps.workouts ?? workoutApi;
  const sets = setsPayload(w.sets);
  const title = weightTitle(w.title, w.sets);
  const note = w.note.trim();
  if (!w.row) {
    await workouts.create({ date: w.date, kind: "weight", ...(title ? { title } : {}), ...(note ? { note } : {}) }, sets);
    return null;
  }
  const cols = colsOf(info);
  await saveChanged("workout", w.row.id, w.row.values, { date: w.date, title: title || null, note: note || null }, cols, deps.records ?? recordsApi);
  if (JSON.stringify(sets) !== JSON.stringify(setsPayload(draftsOf(w.original ?? [])))) await workouts.setSets(w.row.id, sets);
  return null;
}

// ── 부품 ──

/** 세트 입력 — 줄마다 종목·무게·횟수, 「세트 추가」는 앞 세트를 이어 받는다 */
export function SetsEditor({ sets, onChange, hints = [] }: { sets: SetDraft[]; onChange: (s: SetDraft[]) => void; hints?: string[] }) {
  return (
    <div className="nlw-sets" role="group" aria-label="세트">
      {hints.length > 0 && (
        <datalist id="nlw-exercises">
          {hints.map((h) => (
            <option key={h} value={h} />
          ))}
        </datalist>
      )}
      {sets.length === 0 && <p className="nlw-soft">아직 세트가 없어요. 「세트 추가」로 종목·무게·횟수를 적어 주세요.</p>}
      <ol className="nlw-setlist">
        {sets.map((s, i) => (
          <li key={i} className="nlw-set">
            <span className="nlw-set__no" aria-hidden="true">
              {i + 1}
            </span>
            <input className="nlw-set__ex" list="nlw-exercises" value={s.exercise} placeholder="종목(벤치프레스)" aria-label={`세트 ${i + 1} 종목`} onChange={(e) => onChange(patchSet(sets, i, { exercise: e.target.value }))} />
            <span className="nlw-set__num">
              <NumberInput value={s.weightKg} onChange={(v) => onChange(patchSet(sets, i, { weightKg: v }))} placeholder="무게" />
              <span className="nlw-soft">kg</span>
            </span>
            <span className="nlw-set__num">
              <NumberInput value={s.reps} onChange={(v) => onChange(patchSet(sets, i, { reps: v == null ? null : Math.round(v) }))} placeholder="횟수" />
              <span className="nlw-soft">회</span>
            </span>
            <Button variant="ghost" icon="trash" title={`세트 ${i + 1} 빼기`} onClick={() => onChange(dropSet(sets, i))} />
          </li>
        ))}
      </ol>
      <Button icon="plus" onClick={() => onChange(sets.length ? addSet(sets) : [blankSet()])}>
        세트 추가
      </Button>
    </div>
  );
}

/** 거리·시간 입력 아래 페이스 — 못 셈이면 안내 글 */
export function PaceReadout({ km, durationText }: { km: number | null; durationText: string }) {
  const [sec] = parseDurationText(durationText);
  const pace = fmtPace(paceOf(km, sec));
  return (
    <p className="nlw-pace" role="status" aria-label="페이스">
      <span className="nlw-soft">페이스</span> <strong>{pace || "–"}</strong>
      {!pace && <span className="nlw-soft"> 거리와 시간을 적으면 보여요</span>}
    </p>
  );
}

function FormSheet(props: { title: string; busy: boolean; errors: string[]; onClose: () => void; onSubmit: () => void; onDelete?: (() => void) | undefined; children: ReactNode }) {
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={props.title}
      footer={
        <>
          {props.onDelete && (
            <Button variant="danger-ghost" icon="trash" disabled={props.busy} onClick={props.onDelete}>
              지우기
            </Button>
          )}
          <span className="nlk-spacer" />
          <Button onClick={props.onClose}>닫기</Button>
          <Button variant="primary" busy={props.busy} onClick={props.onSubmit}>
            저장
          </Button>
        </>
      }
    >
      <form
        className="nlk-form"
        data-nl-editing
        onSubmit={(e) => {
          e.preventDefault();
          props.onSubmit();
        }}
      >
        {props.children}
        {props.errors.length > 0 && <Banner tone="red">{props.errors.join(", ")}</Banner>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function WeightForm({ info, row, hints, onClose, onSaved, onDelete, onError }: { info: RecordAppInfo; row: Row | null; hints: string[]; onClose: () => void; onSaved: () => void; onDelete?: (() => void) | undefined; onError: (e: unknown) => void }) {
  const [date, setDate] = useState(row ? str(row, "date") : localToday());
  const [title, setTitle] = useState(row ? str(row, "title") : "");
  const [note, setNote] = useState(row ? str(row, "note") : "");
  const [original, setOriginal] = useState<WorkoutSetData[] | null>(row ? null : []);
  const [sets, setSets] = useState<SetDraft[]>(row ? [] : [blankSet()]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    if (!row) return;
    let live = true;
    workoutApi
      .get(row.id)
      .then((r) => {
        if (!live) return;
        setOriginal(r.workout.sets);
        setSets(draftsOf(r.workout.sets));
      })
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        else setErrors([errText(e)]);
      });
    return () => {
      live = false;
    };
  }, [row, onError]);
  const submit = async () => {
    if (original === null) return;
    setBusy(true);
    try {
      const why = await saveWeight(info, { row, original, date, title, note, sets });
      if (why) return void setErrors([why]);
      onSaved();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setErrors([errText(e)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet title={row ? "웨이트 고치기" : "새 웨이트"} busy={busy} errors={errors} onClose={onClose} onSubmit={() => void submit()} onDelete={onDelete}>
      <div className="nlk-grid">
        <Field label="날짜 *">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="이름" hint="비우면 종목 이름들로">
          <input value={title} placeholder="가슴·삼두" onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </div>
      {original === null ? <Busy label="세트를 읽는 중" /> : <SetsEditor sets={sets} onChange={setSets} hints={hints} />}
      <Field label="메모">
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

function RunForm({ info, cols, row, onClose, onSaved, onDelete, onError }: { info: RecordAppInfo; cols: Col[]; row: Row | null; onClose: () => void; onSaved: () => void; onDelete?: (() => void) | undefined; onError: (e: unknown) => void }) {
  const [date, setDate] = useState(row ? str(row, "date") : localToday());
  const [km, setKm] = useState<number | null>(row && numOf(row, "distanceM") != null ? numOf(row, "distanceM")! / 1000 : null);
  const [time, setTime] = useState(row ? fmtDur(numOf(row, "durationS")) : "");
  const [place, setPlace] = useState(row ? str(row, "place") : "");
  const [hr, setHr] = useState(row ? numOf(row, "hr") : null);
  const [cadence, setCadence] = useState(row ? numOf(row, "cadence") : null);
  const [note, setNote] = useState(row ? str(row, "note") : "");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const placeOpts = info.fields.find((f) => f.key === "place")?.options ?? [];
  const submit = async () => {
    const [sec, why] = parseDurationText(time);
    const errs = [...(why ? [why] : []), ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? [] : ["날짜를 골라 주세요"]), ...(km == null && sec == null ? ["거리나 시간을 적어 주세요"] : [])];
    setErrors(errs);
    if (errs.length) return;
    const values: Values = { date, kind: "run", distanceM: km == null ? null : Math.round(km * 1000), durationS: sec, place: place || null, hr, cadence, note: note.trim() || null };
    setBusy(true);
    try {
      if (row) await saveChanged("workout", row.id, row.values, values, cols);
      else await createRecord("workout", values, [...cols, KIND_COL]);
      onSaved();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setErrors([errText(e)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormSheet title={row ? "러닝 고치기" : "새 러닝"} busy={busy} errors={errors} onClose={onClose} onSubmit={() => void submit()} onDelete={onDelete}>
      <Field label="날짜 *">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="nlk-grid">
        <Field label="거리" unit="km">
          <NumberInput value={km} onChange={setKm} placeholder="5" />
        </Field>
        <Field label="시간" hint="분:초 · 시:분:초 · 분만">
          <input value={time} placeholder="30:00" inputMode="numeric" onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <PaceReadout km={km} durationText={time} />
      <div className="nlk-field">
        <span className="nlk-field__label">장소</span>
        <Segmented label="장소" options={placeOpts.map((o) => ({ value: o.value, label: o.label }))} value={place} onChange={setPlace} allowEmpty />
      </div>
      <div className="nlk-grid">
        <Field label="심박수" unit="BPM">
          <NumberInput value={hr} onChange={setHr} />
        </Field>
        <Field label="케이던스" unit="SPM">
          <NumberInput value={cadence} onChange={setCadence} />
        </Field>
      </div>
      <Field label="메모">
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormSheet>
  );
}

// ── 목록(상태 없음 — 시험이 그대로 그린다) ──

const empty = (kind: WorkoutKind) => ({ weight: "아직 웨이트 기록이 없어요.", run: "아직 러닝 기록이 없어요.", body: "아직 잰 기록이 없어요.", other: "아직 다른 운동 기록이 없어요." })[kind];

export function WorkoutList({ rows, kind, sets = {}, onOpen }: { rows: Row[]; kind: WorkoutKind; sets?: Record<string, WorkoutSetData[]>; onOpen: (r: Row) => void }) {
  if (rows.length === 0) return <p className="nlr-empty">{empty(kind)} + 로 적거나 첫 화면 한 줄 입력(「5km 30분 달림」)을 써 보세요.</p>;
  return (
    <ul className="nlw-list">
      {rows.map((r, i) => {
        const date = str(r, "date");
        const pace = kind === "run" ? runPace(r) : "";
        const ss = sets[r.id];
        const lines = kind === "weight" && ss ? setsSummary(ss) : [];
        const sub =
          kind === "run"
            ? [fmtKm(numOf(r, "distanceM")), fmtDur(numOf(r, "durationS")), pace && `페이스 ${pace}`].filter(Boolean).join(", ")
            : kind === "body"
              ? bodyLine(r)
              : kind === "other"
                ? [fmtDur(numOf(r, "durationS")), fmtKm(numOf(r, "distanceM")), numOf(r, "energyKcal") != null && `${numOf(r, "energyKcal")}kcal`].filter(Boolean).join(", ")
                : ss
                  ? `${ss.length}세트${volumeKg(ss) ? `, 총 ${Math.round(volumeKg(ss)).toLocaleString("ko-KR")}kg` : ""}`
                  : "";
        const delta = kind === "body" ? weightDelta(rows, i) : null;
        return (
          <li key={r.id}>
            <Deletable item={r}>
              <button type="button" className="nlw-row" onClick={() => onOpen(r)}>
                <span className="nlw-row__top">
                  <span className="nlw-row__title">{str(r, "title") || { weight: "웨이트", run: "러닝", body: "몸 재기", other: "운동" }[kind]}</span>
                  <span className="nlw-soft">{date ? shortDay(date) : "날짜 없음"}</span>
                </span>
                {sub && <span className="nlw-row__sub">{sub}</span>}
                {delta != null && delta !== 0 && <span className="nlw-soft">지난번보다 {delta > 0 ? "+" : ""}{delta}kg</span>}
                {lines.map((l) => (
                  <span key={l} className="nlw-soft">
                    {l}
                  </span>
                ))}
                {str(r, "note") && <span className="nlw-note">{str(r, "note")}</span>}
              </button>
            </Deletable>
          </li>
        );
      })}
    </ul>
  );
}

/** 웨이트 줄들의 세트(목록 요약용) — 많아도 최근 30개만, 한꺼번에 병렬로 */
function useSets(rows: Row[], enabled: boolean): Record<string, WorkoutSetData[]> {
  const [map, setMap] = useState<Record<string, WorkoutSetData[]>>({});
  const key = rows.map((r) => `${r.id}:${r.updatedAt ?? ""}`).join(",");
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void Promise.all(rows.slice(0, 30).map((r) => workoutApi.get(r.id).then((x) => [r.id, x.workout.sets] as const).catch(() => null))).then((got) => {
      if (live) setMap(Object.fromEntries(got.filter((g): g is readonly [string, WorkoutSetData[]] => g !== null)));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 줄이 바뀔 때(key)만 다시 읽는다
  }, [key, enabled]);
  return map;
}

export default function WorkoutApp({ app, info, path, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const kind = kindTabOf(path[0]);
  const { rows, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "운동 기록", "개", reload);
  useReloadOnReturn(reload);
  const today = localToday();
  const all = del.shown(rows ?? []);
  const shown = useMemo(() => ofKind(all, kind), [all, kind]);
  const sets = useSets(shown, kind === "weight");
  const hints = useMemo(() => [...new Set(Object.values(sets).flatMap((ss) => ss.map((s) => s.exercise)))].sort((a, b) => a.localeCompare(b, "ko")), [sets]);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const week = weekRange(today);
  const n = weekCount(all, today);
  const tab = KIND_TABS.find((t) => t.id === kind)!;

  const done = async () => {
    setOpen(null);
    await reload();
  };
  const remove = (r: Row) => {
    setOpen(null);
    del.remove([r]);
  };
  const saveSimple = async (v: Values) => {
    setSaving(true);
    try {
      const formCols = [...cols, KIND_COL];
      const why = await saveForm(info, open?.row ?? null, { ...v, kind }, formCols);
      if (why) return void toast("저장하지 못했어요", { body: why, tone: "error" });
      await done();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };
  const simpleCols = kind === "body" ? keep(cols, ["date", "weightKg", "muscleKg", "fatKg", "fatPct", "visceral", "device", "note"]) : keep(cols, ["date", "title", "durationS", "distanceM", "energyKcal", "note"]);

  return (
    <DeleteScope del={del}>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `이번 주 ${n}번 (${week.from.slice(5).replace("-", ".")}~${week.to.slice(5).replace("-", ".")})` : undefined}
        actions={
          <>
            {shown.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              {tab.add}
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        <Tabs label="운동 종류" items={KIND_TABS.map((t) => ({ id: t.id, label: t.label, n: ofKind(all, t.id).length, controls: "nlw-panel" }))} value={kind} onChange={go} />
        {error && <Banner tone="red">{error}</Banner>}
        <div id="nlw-panel" role="tabpanel">
          {rows === null && !error ? (
            <Busy label="운동 기록을 읽는 중" />
          ) : (
            <>
              {(kind === "run" || kind === "body") && <WorkoutTrends rows={shown} kind={kind} />}
              <WorkoutList rows={shown} kind={kind} sets={sets} onOpen={(r) => setOpen({ row: r })} />
            </>
          )}
        </div>
      </div>
      <Fab label={tab.add} onClick={() => setOpen({ row: null })} />
      {open && kind === "weight" && <WeightForm key={open.row?.id ?? "new"} info={info} row={open.row} hints={hints} onClose={() => setOpen(null)} onSaved={() => void done()} onError={onError} {...(open.row ? { onDelete: () => remove(open.row!) } : {})} />}
      {open && kind === "run" && <RunForm key={open.row?.id ?? "new"} info={info} cols={cols} row={open.row} onClose={() => setOpen(null)} onSaved={() => void done()} onError={onError} {...(open.row ? { onDelete: () => remove(open.row!) } : {})} />}
      {open && (kind === "body" || kind === "other") && (
        <ColForm
          key={open.row?.id ?? "new"}
          title={open.row ? `${kind === "body" ? "몸 재기" : "운동"} 고치기` : tab.add}
          cols={simpleCols}
          initial={open.row ? open.row.values : { ...initialValues(info, today) }}
          isNew={!open.row}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void saveSimple(v)}
          {...(open.row ? { onDelete: () => remove(open.row!) } : {})}
        />
      )}
    </DeleteScope>
  );
}
