// 식사 화면(U38 — 모모 nanalog/meal/meal-app.tsx 를 OTTO API 로 다시 짬). #/records/meal.
// 달 넘기기 · 이 달 끼니 수·하루 평균 칼로리·단백질 · 날마다 묶은 끼니 카드. 누르면 보기 판 → 「편집」, 저장은 바뀐 칸만 PATCH, 밀어 지우기는 6초 되돌리기.
// 모모와 다른 점: 사진(드라이브 사진 고르기)이 없다(사진은 U39 사진 화면), 시트 찾기·만들기 흐름이 없다(글은 /api/records/meal 한 곳), 끼니는 영어 코드(slot).
import { useMemo, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { toast } from "../../ui/toast.tsx";
import { saveForm, useAppDelete, useAppRows } from "../app-flow.ts";
import { Busy, errText, Fab, PageHead, SheetActions, shortDay, Stars, useReloadOnReturn } from "../kit.tsx";
import { colsOf, initialValues, localToday, type Row, type Values } from "../model.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import { ViewFirst } from "../record-list.tsx";
import type { AppScreenProps } from "../space.tsx";
import { defaultMonth, fmtNum, groupByDay, guessSlot, monthLabel, monthStats, numOf, shiftMonth, SLOT_LABEL, str, type Day } from "./meal-model.ts";
import "./meal.css";

/** 달 한 장(상태 없음 — 시험이 그대로 그린다) */
export function MealBody({ days, stats, month, onOpen }: { days: Day[]; stats: ReturnType<typeof monthStats>; month: string; onOpen: (r: Row) => void }) {
  return (
    <div className="nlml">
      <dl className="nlml-kpis" aria-label={`${monthLabel(month)} 식사`}>
        <div className="nlml-kpi">
          <dt>기록한 끼니</dt>
          <dd>
            {stats.meals}끼{stats.days ? <small className="nlml-soft"> {stats.days}일</small> : null}
          </dd>
        </div>
        <div className="nlml-kpi">
          <dt>하루 평균 칼로리</dt>
          <dd>{stats.avgKcal == null ? "–" : `${fmtNum(stats.avgKcal, 0)} kcal`}</dd>
        </div>
        <div className="nlml-kpi">
          <dt>하루 평균 단백질</dt>
          <dd>{stats.avgProtein == null ? "–" : `${fmtNum(stats.avgProtein, 1)} g`}</dd>
        </div>
      </dl>
      {days.length === 0 && <p className="nlr-empty">이 달엔 식사 기록이 없어요. + 로 적거나 첫 화면 한 줄 입력(「점심 김치찌개」)을 써 보세요.</p>}
      {days.map((d) => (
        <section key={d.date || "none"} aria-label={d.date ? shortDay(d.date) : "날짜 없음"}>
          <h3 className="nlml-day">
            {d.date ? shortDay(d.date) : "날짜 없음"}
            {(d.kcal != null || d.protein != null) && (
              <span className="nlml-day__sum">하루 {[d.kcal != null && `${fmtNum(d.kcal, 0)} kcal`, d.protein != null && `단백질 ${fmtNum(d.protein, 1)} g`].filter(Boolean).join(", ")}</span>
            )}
          </h3>
          <ul className="nlml-grid">
            {d.meals.map((r) => (
              <Deletable key={r.id} item={r} as="li">
                <MealCard row={r} onClick={() => onOpen(r)} />
              </Deletable>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MealCard({ row: r, onClick }: { row: Row; onClick: () => void }) {
  const kcal = numOf(r, "kcal");
  const protein = numOf(r, "proteinG");
  const rating = numOf(r, "rating");
  const facts = [kcal != null && `${fmtNum(kcal, 0)} kcal`, protein != null && `단백질 ${fmtNum(protein, 1)} g`].filter(Boolean).join(", ");
  const slot = str(r, "slot");
  return (
    <button type="button" className="nlml-card" onClick={onClick}>
      <span className="nlml-line">
        {slot && <span className="nlk-chip">{SLOT_LABEL[slot] ?? slot}</span>}
        <span className="nlml-menu">{str(r, "food") || "(메뉴 없음)"}</span>
      </span>
      {(facts || str(r, "place")) && (
        <span className="nlml-sub">
          {facts && <span>{facts}</span>}
          {str(r, "place") && <span className="nlml-soft">@ {str(r, "place")}</span>}
        </span>
      )}
      {rating != null && <Stars value={rating} label="만족도" />}
    </button>
  );
}

export default function MealApp({ app, info, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "식사 기록", "끼", reload);
  useReloadOnReturn(reload);
  const today = localToday();
  const shown = del.shown(rows ?? []);
  const [picked, setMonth] = useState<string | null>(null);
  const month = picked ?? defaultMonth(shown, today);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const days = useMemo(() => groupByDay(shown, month), [shown, month]);
  const stats = useMemo(() => monthStats(shown, month), [shown, month]);

  const save = async (v: Values) => {
    if (!open) return;
    setSaving(true);
    try {
      const why = await saveForm(info, open.row, v, cols);
      if (why) return void toast("저장하지 못했어요", { body: why, tone: "error" });
      setOpen(null);
      if (v.date) setMonth(String(v.date).slice(0, 7));
      await reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  // 새 끼니는 지금 시각으로 끼니를 짐작한다
  const initial = () => ({ ...initialValues(info, today), slot: guessSlot(new Date().getHours()) });

  return (
    <DeleteScope del={del}>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `${shown.length.toLocaleString("ko-KR")}끼` : undefined}
        actions={
          <>
            {shown.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              새 끼니
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        <nav className="nlml-month" aria-label="달 넘기기">
          <Button variant="ghost" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </Button>
          <strong className="nlml-month__label">{monthLabel(month)}</strong>
          <Button variant="ghost" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </Button>
          {month !== today.slice(0, 7) && (
            <Button size="sm" onClick={() => setMonth(today.slice(0, 7))}>
              이번 달
            </Button>
          )}
        </nav>
        {error && <Banner tone="red">{error}</Banner>}
        {rows === null && !error ? <Busy label="식사 기록을 읽는 중" /> : rows && <MealBody days={days} stats={stats} month={month} onOpen={(r) => setOpen({ row: r })} />}
      </div>
      <Fab label="새 끼니" onClick={() => setOpen({ row: null })} />
      {open && (
        <ViewFirst
          noun="끼니"
          cols={cols}
          row={open.row}
          initial={initial()}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void save(v)}
          {...(open.row
            ? {
                onDelete: () => {
                  del.remove([open.row!]);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
    </DeleteScope>
  );
}
