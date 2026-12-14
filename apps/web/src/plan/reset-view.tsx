// 계획 손질 — 「계획 처음부터 다시」 · 「지난 계획」(O-41). 계획 지면 맨 아래 조용한 낱말 줄(방 손질과 같은 꼴).
// - 처음부터 다시: 지면 안 시트로 무엇이 비워지는지(목표·인생 방향·이번 주·열린 인터뷰) · 보관된다는 것 · 건드리지 않는 것을 말하고
//   「처음부터 다시」(인주) · 「그만두기」. 비우면 빈 계획(인터뷰 권함)으로 돌아가고 영수증에 「되돌리기」(= 바로 되살리기).
// - 지난 계획: 보관한 계획 목록, 줄마다 「되살리기」. 지금 계획이 있으면 그 줄에서 한 번 더 묻는다(지금 것도 지난 계획으로 보관됨).
// 몸(PlanUpkeep·ResetSheetBody)은 상태 없는 부품, 단추 일은 upkeepActions(시험은 가짜 API 로 부른다).
import { ConflictError } from "../api.ts";
import { WordLink, WordLinks } from "../design/index.ts";
import { t, useT } from "../i18n.ts";
import type { PlanApi, PlanArchive, ResetCounts, ResetPreview } from "./plan-api.ts";

export interface UpkeepState {
  /** 지난 계획 목록을 펼쳤나 */
  open: boolean;
  /** 지난 계획(불러오기 전 null) */
  archives: PlanArchive[] | null;
  /** 처음부터 다시 시트(셈을 받으면 preview) */
  sheet: boolean;
  preview: ResetPreview | null;
  /** 되살리기 전에 한 번 더 묻는 줄(지금 계획이 있을 때) */
  sure: string | null;
  busy: boolean;
  /** 방금 보관한 것(영수증 — 되돌리기 = 되살리기) */
  receipt: { id: string; label: string } | null;
  /** 지금 계획 셈(GET /api/plan/reset — 화면을 받을 때마다). 목표가 없어도 인생 층·마치지 않은 인터뷰가 있으면 비울 것이 있다(O-42) */
  current: ResetPreview | null;
}
export const emptyUpkeep = (): UpkeepState => ({ open: false, archives: null, sheet: false, preview: null, sure: null, busy: false, receipt: null, current: null });

/** 「계획 처음부터 다시」를 놓을까: 화면에 계획이 보이거나, core 셈에 비울 것(인터뷰 초안 등)이 있을 때 */
export const canReset = (s: Pick<UpkeepState, "current">, empty: boolean): boolean => !empty || (!!s.current && !s.current.empty);
/** 계획 손질 줄을 놓을까: 처음부터 다시가 있거나, 지난 계획이 있거나, 목록을 펼쳤을 때 */
export const showUpkeep = (s: Pick<UpkeepState, "current" | "archives" | "open">, empty: boolean): boolean => canReset(s, empty) || (s.archives?.length ?? 0) > 0 || s.open;
/** 마치지 않은 인터뷰가 있나(core 셈) — 빈 계획의 주 단추가 「이어서 하기」가 된다 */
export const interviewOpen = (s: Pick<UpkeepState, "current">): boolean => (s.current?.counts.interviews ?? 0) > 0;

export interface UpkeepActions {
  toggleArchives(): Promise<void>;
  /** 처음부터 다시 시트 열기(셈 받기) · 닫기 */
  openReset(): Promise<void>;
  closeReset(): void;
  /** 「처음부터 다시」 — 보관하고 비움 */
  reset(): Promise<void>;
  /** 「되살리기」: 지금 계획이 비었으면 바로, 아니면 sure 로 한 번 묻고 두 번째에 replace */
  restore(id: string): Promise<void>;
  cancelRestore(): void;
  /** 영수증 「되돌리기」 */
  undo(): Promise<void>;
  dismissReceipt(): void;
}

export function upkeepActions(
  api: Pick<PlanApi, "resetPreview" | "reset" | "archives" | "restore">,
  o: { get: () => UpkeepState; set: (s: UpkeepState) => void; planEmpty: () => boolean; reload: () => Promise<void> | void; onError: (e: unknown) => void },
): UpkeepActions {
  const patch = (p: Partial<UpkeepState>) => o.set({ ...o.get(), ...p });
  const loadArchives = async () => {
    try {
      patch({ archives: (await api.archives()).archives });
    } catch (e) {
      o.onError(e);
    }
  };
  const doRestore = async (id: string, replace: boolean) => {
    patch({ busy: true });
    try {
      await api.restore(id, replace);
      patch({ busy: false, sure: null, receipt: null, open: false, archives: null });
      await o.reload();
    } catch (e) {
      // 화면이 모르는 지금 계획(마치지 않은 인터뷰 등)이 있으면 core 가 409 — 그 줄에서 한 번 더 묻는다
      if (!replace && e instanceof ConflictError) {
        patch({ busy: false, open: true, sure: id });
        if (!o.get().archives?.some((a) => a.id === id)) await loadArchives();
        return;
      }
      patch({ busy: false });
      o.onError(e);
    }
  };
  return {
    async toggleArchives() {
      const open = !o.get().open;
      patch({ open, sure: null });
      if (open) await loadArchives();
    },
    async openReset() {
      patch({ sheet: true, preview: null, sure: null });
      try {
        patch({ preview: await api.resetPreview() });
      } catch (e) {
        patch({ sheet: false });
        o.onError(e);
      }
    },
    closeReset: () => patch({ sheet: false, preview: null }),
    async reset() {
      const s = o.get();
      if (s.busy) return;
      patch({ busy: true });
      try {
        const r = await api.reset();
        patch({ busy: false, sheet: false, preview: null, open: false, archives: null, receipt: { id: r.archive.id, label: r.archive.label } });
        await o.reload();
      } catch (e) {
        patch({ busy: false });
        o.onError(e);
      }
    },
    async restore(id) {
      const s = o.get();
      if (s.busy) return;
      if (s.sure === id) return doRestore(id, true);
      if (!o.planEmpty()) {
        patch({ sure: id });
        return;
      }
      await doRestore(id, false);
    },
    cancelRestore: () => patch({ sure: null }),
    async undo() {
      const r = o.get().receipt;
      if (!r) return;
      await doRestore(r.id, false);
    },
    dismissReceipt: () => patch({ receipt: null }),
  };
}

// ── 글 ─────────────────────────────

/** 비워지는 것 줄들(셈이 0 인 줄은 뺀다) */
export function resetLines(c: ResetCounts): string[] {
  const goals = [c.year && t("plan.resetYearGoals", { count: c.year }), c.month && t("plan.resetMonthGoals", { count: c.month }), c.week && t("plan.resetWeekGoals", { count: c.week })].filter(Boolean).join(" · ");
  const life = [c.direction && t("plan.lifeDirection"), c.areas && t("plan.resetAreas", { count: c.areas })].filter(Boolean).join(" · ");
  return [
    goals && t("plan.resetGoalsAnd", { goals }),
    life,
    c.interviews ? t("plan.resetInterviews", { count: c.interviews }) : "",
    c.todos ? t("plan.resetTodos", { count: c.todos }) : "",
    c.tags ? t("plan.resetTags", { count: c.tags }) : "",
  ].filter((x): x is string => !!x);
}

/** 긴 문장 줄이기(지난 계획 줄 — 방향 문단이 길다) */
export const clip = (t: string, n: number): string => {
  const one = t.trim().split(/(?<=[.!?。])\s|\n/)[0]!.trim();
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`;
};

/** 지난 계획 한 줄 아래 caption: 「올해 목표 3 · 이번 주 2 · 영역 4」 */
export function archiveMeta(c: ResetCounts): string {
  const parts = [c.year && t("plan.metaYear", { count: c.year }), c.month && t("plan.metaMonth", { count: c.month }), c.week && t("plan.metaWeek", { count: c.week }), c.areas && t("plan.metaAreas", { count: c.areas })].filter(Boolean);
  return parts.length ? parts.join(" · ") : t("plan.metaDirectionOnly");
}

// ── 그림 ─────────────────────────────

/** 처음부터 다시 시트 몸(시트 머리 = resetTitle()) */
export const resetTitle = (): string => t("plan.resetTitle");
export function ResetSheetBody({ preview, busy, act }: { preview: ResetPreview | null; busy: boolean; act: Pick<UpkeepActions, "reset" | "closeReset"> }) {
  const t = useT();
  if (!preview) return <p className="t-caption plan-reset__wait">{t("plan.resetCounting")}</p>;
  const lines = resetLines(preview.counts);
  return (
    <div className="plan-reset" data-reset-sheet>
      {lines.length > 0 && (
        <>
          <p className="t-label plan-reset__label">{t("plan.resetClears")}</p>
          <ul className="plan-reset__list">
            {lines.map((l) => (
              <li key={l} className="t-body">
                {l}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="t-body plan-reset__keep">
        {t("plan.resetKeep", { label: preview.label })}
      </p>
      <p className="t-caption plan-reset__untouched">{t("plan.resetUntouched")}</p>
      <WordLinks
        className="plan-reset__acts"
        items={[
          { label: busy ? t("plan.archiving") : t("plan.resetGo"), seal: true, disabled: busy, onClick: () => void act.reset() },
          { label: t("plan.quit"), onClick: act.closeReset },
        ]}
      />
    </div>
  );
}

/** 지면 맨 아래 「계획 손질」 줄 + 지난 계획 목록. 「계획 처음부터 다시」는 비울 것이 있을 때만(canReset — 빈 화면이어도 인터뷰 초안이 있으면 놓는다, O-42) */
export function PlanUpkeep({ s, act, empty }: { s: UpkeepState; act: UpkeepActions; empty: boolean }) {
  const t = useT();
  return (
    <footer className="plan-upkeep" data-upkeep>
      <p className="t-label plan-upkeep__label">{t("plan.upkeep")}</p>
      <WordLinks
        items={[
          { label: t("plan.pastPlans"), onClick: () => void act.toggleArchives(), ...(s.open ? { current: true } : {}) },
          ...(canReset(s, empty) ? [{ label: t("plan.resetPlan"), onClick: () => void act.openReset() }] : []),
        ]}
      />
      {s.open && (
        <div className="plan-upkeep__open" data-archives>
          {s.archives === null ? (
            <p className="t-caption plan-upkeep__none">{t("plan.loading")}</p>
          ) : s.archives.length === 0 ? (
            <p className="t-caption plan-upkeep__none">{t("plan.noArchives")}</p>
          ) : (
            s.archives.map((a) => (
              <div key={a.id} className="plan-upkeep__row" data-archive={a.id}>
                <div className="plan-upkeep__what">
                  <p className="t-body">{a.label}</p>
                  <p className="t-caption plan-upkeep__meta">{archiveMeta(a.counts)}</p>
                  {a.lines.length > 0 && <p className="t-caption plan-upkeep__meta">{a.lines.slice(0, 2).map((l) => clip(l, 24)).join(" · ")}</p>}
                </div>
                {s.sure === a.id ? (
                  <div className="plan-upkeep__sure">
                    <p className="t-caption">{t("plan.restoreSure")}</p>
                    <WordLinks
                      items={[
                        { label: s.busy ? t("plan.restoring") : t("plan.swap"), seal: true, disabled: s.busy, onClick: () => void act.restore(a.id) },
                        { label: t("plan.quit"), onClick: act.cancelRestore },
                      ]}
                    />
                  </div>
                ) : (
                  <WordLink label={t("plan.restore")} ariaLabel={t("plan.restoreNamed", { label: a.label })} disabled={s.busy} onClick={() => void act.restore(a.id)} />
                )}
              </div>
            ))
          )}
        </div>
      )}
    </footer>
  );
}
