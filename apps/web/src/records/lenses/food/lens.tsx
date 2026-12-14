// 먹은 것 렌즈 — docs/design.md §5.3. 기록장의 같은 흐름에서 끼니 줄만 남기고 맨 위 대표 자리를 바꾼다.
// 대표 자리: 오늘 세 끼 칸(끼니 낱말 + 메뉴 명조, 없는 끼니는 점선 SlotLine — 누르면 OTTO 줄에 「저녁: 」) + 이번 주 끼니 점 격자 + 이번 달 한 줄.
// 줄: label 끼니 + 음식, caption 칼로리·단백질·곳. 셈은 model.ts(U38 식사 셈을 옮김), 읽기·쓰기는 /api/records/meal.
import { useEffect, useState, type CSSProperties } from "react";
import { Field, SlotLine } from "../../../design/index.ts";
import { fillLine } from "../../../shell/line-events.ts";
import { koCount, type DateRange, type Entry, type LensDef } from "../../lens-types.ts";
import type { Row } from "../../model.ts";
import { addDays, entryOf, latestDate, listRows, numOf, numText, patchChanged, rowOfEntry, sameDayTime, str, todayStr } from "../kit/data.ts";
import { FieldPair, LineEditor, WordPick } from "../kit/editor.tsx";
import { LensLine } from "../kit/line.tsx";
import { weekRange } from "../body/model.ts";
import { daySlots, dayTotals, fmtNum, MAIN_SLOTS, mealSub, monthStats, SLOT_LABEL, weekMeals } from "./model.ts";
import { t as tr, useT } from "../../../i18n.ts";
import { monthName } from "../money/model.ts";
import "./lens.css";

const APP = "meal";
const LENS = "food";
/** 요일 이름 — 일요일부터(Date.getUTCDay 차례) */
const dow = () => tr("records.foodDow").split(" ");
/** 월요일부터 */
const week = () => [...dow().slice(1), dow()[0]!];

const slotLabel = (r: Row) => SLOT_LABEL[str(r, "slot")] ?? (str(r, "slot") || tr("records.foodSnack"));
const foodOf = (r: Row) => str(r, "food").trim() || tr("records.foodNoMenu");

// ── 줄 ──

export function foodEntry(r: Row): Entry {
  return entryOf(LENS, r, `${slotLabel(r)} ${foodOf(r)}`, { time: sameDayTime(str(r, "date"), r.createdAt), amount: numOf(r, "kcal") ?? undefined });
}

export async function loadFood(range: DateRange): Promise<Entry[]> {
  return (await listRows(APP, range)).map(foodEntry);
}

export function FoodLine({ entry }: { entry: Entry }) {
  const r = rowOfEntry(entry);
  return <LensLine kicker={slotLabel(r)} title={foodOf(r)} sub={mealSub(r)} />;
}

// ── 고치기 ──

const slotItem = <I extends string>(id: I) => ({
  id,
  get label() {
    return SLOT_LABEL[id]!;
  },
});
const SLOTS = [slotItem("breakfast"), slotItem("lunch"), slotItem("dinner"), slotItem("snack")] as const;
type Slot = (typeof SLOTS)[number]["id"];

export function FoodEditor({ entry, onDone }: { entry: Entry; onDone(): void }) {
  const t = useT();
  const r = rowOfEntry(entry);
  const s0 = (SLOTS.find((s) => s.id === str(r, "slot"))?.id ?? "snack") as Slot;
  const n = (k: string) => (numOf(r, k) == null ? "" : String(numOf(r, k)));
  const [slot, setSlot] = useState<Slot>(s0);
  const [food, setFood] = useState(str(r, "food"));
  const [kcal, setKcal] = useState(n("kcal"));
  const [protein, setProtein] = useState(n("proteinG"));
  const [place, setPlace] = useState(str(r, "place"));
  const [note, setNote] = useState(str(r, "note"));
  const dirty = slot !== s0 || food !== str(r, "food") || kcal !== n("kcal") || protein !== n("proteinG") || place !== str(r, "place") || note !== str(r, "note");
  const save = async () => {
    const k = numText(kcal);
    const p = numText(protein);
    if ((k !== null && Number.isNaN(k)) || (p !== null && Number.isNaN(p))) return t("records.foodNumbersNeeded");
    await patchChanged(APP, r, { slot, food: food.trim(), kcal: k, proteinG: p, place: place.trim(), note: note.trim() });
    return null;
  };
  return (
    <LineEditor app={APP} row={r} title={`${slotLabel(r)} ${foodOf(r)}`} dirty={dirty} onSave={save} onDone={onDone}>
      <WordPick label={t("records.foodSlot")} items={SLOTS} value={slot} onChange={setSlot} />
      <Field label={t("records.foodMenu")} value={food} onChange={setFood} autoFocus />
      <FieldPair>
        <Field label={t("records.foodKcalLabel")} value={kcal} onChange={setKcal} inputMode="numeric" />
        <Field label={t("records.foodProteinLabel")} value={protein} onChange={setProtein} inputMode="numeric" />
      </FieldPair>
      <FieldPair>
        <Field label={t("records.foodPlace")} value={place} onChange={setPlace} />
        <Field label={t("records.foodNote")} value={note} onChange={setNote} />
      </FieldPair>
    </LineEditor>
  );
}

// ── 대표 자리 ──

const dayTitle = (date: string, today: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  const md = tr("records.foodDayTitle", { m: monthName(date), d: d.getUTCDate(), dow: dow()[d.getUTCDay()]! });
  return date === today ? `${tr("records.foodToday")} · ${md}` : md;
};

/** 대표 자리의 몸(상태 없음 — 시험이 그대로 그린다) */
export function FoodHeadBody({ rows, date, today, onFill = fillLine }: { rows: Row[]; date: string; today: string; onFill?: (text: string) => void }) {
  const t = useT();
  const slots = daySlots(rows, date);
  const tot = dayTotals(rows, date);
  const monday = weekRange(date).from;
  const meals = weekMeals(rows, monday);
  const todayAt = meals.findIndex((_, i) => addDays(monday, i) === today);
  const stats = monthStats(rows, date.slice(0, 7));
  const eaten = slots.filter((s) => s.meals.length).length;
  return (
    <>
      <div className="lens-head__top">
        <p className="t-label lens-head__eyebrow">{dayTitle(date, today)}</p>
        {(tot.kcal != null || tot.protein != null) && (
          <p className="t-caption food-head__sum">{[tot.kcal != null ? `${fmtNum(tot.kcal, 0)}kcal` : "", tot.protein != null ? t("records.foodProteinG", { g: fmtNum(tot.protein, 0) }) : ""].filter(Boolean).join(" · ")}</p>
        )}
      </div>
      <ol className="food-slots" aria-label={t("records.foodSlotsLabel", { total: MAIN_SLOTS.length, n: Math.min(eaten, MAIN_SLOTS.length) })}>
        {slots.map((s, i) =>
          s.meals.length ? (
            <li key={s.slot} className="food-slot" style={{ "--i": i } as CSSProperties}>
              <span className="t-label food-slot__label">{s.label}</span>
              <div className="food-slot__meals">
                {s.meals.map((m) => (
                  <div key={m.id} className="food-slot__meal">
                    <p className="t-title food-slot__food">{foodOf(m)}</p>
                    {mealSub(m) && <p className="t-caption">{mealSub(m)}</p>}
                  </div>
                ))}
              </div>
            </li>
          ) : (
            <li key={s.slot} className="food-slot food-slot--empty" style={{ "--i": i } as CSSProperties}>
              <SlotLine label={s.label} hint={date === today ? t("records.foodNotYet") : t("records.foodNotLogged")} onFill={onFill} />
            </li>
          ),
        )}
      </ol>

      <section className="lens-head__section food-week" aria-label={t("records.foodWeekLabel")}>
        <div className="lens-head__section-title">
          <h3 className="t-label">{t("records.foodThisWeek")}</h3>
          <span className="t-caption">{t("records.foodThreeMeals")}</span>
        </div>
        <div className="food-week__body">
        <div className="food-week__grid" role="img" aria-label={t("records.foodWeekGridLabel", { count: meals.flat().filter(Boolean).length })}>
          {meals.map((day, i) => (
            <div key={i} className={`food-week__day${i === todayAt ? " food-week__day--today" : ""}${addDays(monday, i) > today ? " food-week__day--ahead" : ""}`}>
              {day.map((on, j) => (
                <span key={j} className={`food-week__dot${on ? " food-week__dot--on" : ""}`} />
              ))}
              <span className="t-caption food-week__name">{week()[i]}</span>
            </div>
          ))}
        </div>
        {stats.days > 0 && (
          <p className="t-caption food-week__month">
            {t("records.foodMonthDays", { month: t("records.moneyMonth", { m: monthName(date) }), count: stats.days })}
            {stats.avgKcal != null && ` · ${t("records.foodAvgKcal", { kcal: fmtNum(stats.avgKcal, 0) })}`}
            {stats.avgProtein != null && ` · ${t("records.foodProteinG", { g: fmtNum(stats.avgProtein, 0) })}`}
          </p>
        )}
        </div>
      </section>
    </>
  );
}

function useMeals(dep: unknown, date: string) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const from = `${date.slice(0, 7)}-01` < weekRange(date).from ? `${date.slice(0, 7)}-01` : weekRange(date).from;
    listRows(APP, { from, to: weekRange(date).to }).then(
      (r) => live && (setRows(r), setError(null)),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [dep, date]);
  return { rows, error };
}

export function FoodHead({ range, entries }: { range: DateRange; entries: Entry[] }) {
  const t = useT();
  const today = todayStr();
  const date = range.to < today ? range.to : today;
  const { rows, error } = useMeals(entries, date);
  return (
    <section className="lens-head food-head" aria-label={t("records.foodLens")}>
      {rows ? (
        <FoodHeadBody rows={rows} date={date} today={today} />
      ) : error ? (
        <p className="t-caption lens-head__error">{t("records.foodReadFailed", { error })}</p>
      ) : (
        <div className="lens-head__top">
          <p className="t-label lens-head__eyebrow">{dayTitle(date, today)}</p>
        </div>
      )}
    </section>
  );
}

/** 달·해 줌의 농담 — 그날 적은 끼니 수 */
export const foodDayValue = (entries: Entry[]) => entries.length;

/** 날 머리 요약 — 끼니(아침·점심·저녁)가 둘 넘으면 「세 끼」, 하나면 그 끼니, 없으면 「간식」 */
export function foodSummary(entries: Entry[]): string {
  const main = [...new Set(entries.map((e) => str(rowOfEntry(e), "slot")).filter((s) => (MAIN_SLOTS as readonly string[]).includes(s)))];
  if (main.length >= 2) return tr("records.foodMeals", { n: koCount(main.length) });
  if (main.length === 1) return SLOT_LABEL[main[0]!]!;
  return entries.length ? tr("records.foodSnack") : "";
}

const lens: LensDef = {
  id: LENS,
  get label() {
    return tr("records.foodLens");
  },
  grain: "--grain-food",
  order: 30,
  load: loadFood,
  Head: FoodHead,
  Line: FoodLine,
  Editor: FoodEditor,
  editorOwnsActs: true,
  quietWhenEmpty: true,
  latest: (before: string) => latestDate(APP, before),
  dayValue: foodDayValue,
  summary: foodSummary,
};
export default lens;
