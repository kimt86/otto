// 계획 손질 — 「계획 처음부터 다시」 · 「지난 계획」(O-41). 계획 지면 맨 아래 조용한 낱말 줄(방 손질과 같은 꼴).
// - 처음부터 다시: 지면 안 시트로 무엇이 비워지는지(목표·인생 방향·이번 주·열린 인터뷰) · 보관된다는 것 · 건드리지 않는 것을 말하고
//   「처음부터 다시」(인주) · 「그만두기」. 비우면 빈 계획(인터뷰 권함)으로 돌아가고 영수증에 「되돌리기」(= 바로 되살리기).
// - 지난 계획: 보관한 계획 목록, 줄마다 「되살리기」. 지금 계획이 있으면 그 줄에서 한 번 더 묻는다(지금 것도 지난 계획으로 보관됨).
// 몸(PlanUpkeep·ResetSheetBody)은 상태 없는 부품, 단추 일은 upkeepActions(시험은 가짜 API 로 부른다).
import { ConflictError } from "../api.ts";
import { WordLink, WordLinks } from "../design/index.ts";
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
  const goals = [c.year && `올해 목표 ${c.year}개`, c.month && `이번 달 목표 ${c.month}개`, c.week && `이번 주 목표 ${c.week}개`].filter(Boolean).join(" · ");
  const life = [c.direction && "인생 방향", c.areas && `영역 ${c.areas}개`].filter(Boolean).join(" · ");
  return [
    goals && `${goals}와 세는 법·장애물`,
    life,
    c.interviews ? `마치지 않은 인터뷰 ${c.interviews}개` : "",
    c.todos ? `목표에 묶인 할 일 ${c.todos}개는 묶음만 풀려요` : "",
    c.tags ? `프로젝트에 붙인 목표 표시 ${c.tags}개가 빠져요` : "",
  ].filter((x): x is string => !!x);
}

/** 긴 문장 줄이기(지난 계획 줄 — 방향 문단이 길다) */
export const clip = (t: string, n: number): string => {
  const one = t.trim().split(/(?<=[.!?。])\s|\n/)[0]!.trim();
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`;
};

/** 지난 계획 한 줄 아래 caption: 「올해 목표 3 · 이번 주 2 · 영역 4」 */
export function archiveMeta(c: ResetCounts): string {
  const parts = [c.year && `올해 목표 ${c.year}`, c.month && `이번 달 ${c.month}`, c.week && `이번 주 ${c.week}`, c.areas && `영역 ${c.areas}`].filter(Boolean);
  return parts.length ? parts.join(" · ") : "방향만";
}

// ── 그림 ─────────────────────────────

/** 처음부터 다시 시트 몸(시트 머리 = RESET_TITLE) */
export const RESET_TITLE = "계획을 처음부터 다시 세울까요?";
export function ResetSheetBody({ preview, busy, act }: { preview: ResetPreview | null; busy: boolean; act: Pick<UpkeepActions, "reset" | "closeReset"> }) {
  if (!preview) return <p className="t-caption plan-reset__wait">지금 계획을 세는 중</p>;
  const lines = resetLines(preview.counts);
  return (
    <div className="plan-reset" data-reset-sheet>
      {lines.length > 0 && (
        <>
          <p className="t-label plan-reset__label">비우는 것</p>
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
        지금 계획은 「{preview.label}」으로 보관돼요. 계획 손질 › 지난 계획에서 언제든 되살릴 수 있어요.
      </p>
      <p className="t-caption plan-reset__untouched">기록·매일 질문 답·일기·할 일은 그대로예요. 지난 주·달 목표와 돌아보기도 남아요.</p>
      <WordLinks
        className="plan-reset__acts"
        items={[
          { label: busy ? "보관하는 중" : "처음부터 다시", seal: true, disabled: busy, onClick: () => void act.reset() },
          { label: "그만두기", onClick: act.closeReset },
        ]}
      />
    </div>
  );
}

/** 지면 맨 아래 「계획 손질」 줄 + 지난 계획 목록. 「계획 처음부터 다시」는 비울 것이 있을 때만(canReset — 빈 화면이어도 인터뷰 초안이 있으면 놓는다, O-42) */
export function PlanUpkeep({ s, act, empty }: { s: UpkeepState; act: UpkeepActions; empty: boolean }) {
  return (
    <footer className="plan-upkeep" data-upkeep>
      <p className="t-label plan-upkeep__label">계획 손질</p>
      <WordLinks
        items={[
          { label: "지난 계획", onClick: () => void act.toggleArchives(), ...(s.open ? { current: true } : {}) },
          ...(canReset(s, empty) ? [{ label: "계획 처음부터 다시", onClick: () => void act.openReset() }] : []),
        ]}
      />
      {s.open && (
        <div className="plan-upkeep__open" data-archives>
          {s.archives === null ? (
            <p className="t-caption plan-upkeep__none">불러오는 중</p>
          ) : s.archives.length === 0 ? (
            <p className="t-caption plan-upkeep__none">보관한 계획이 아직 없어요.</p>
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
                    <p className="t-caption">지금 계획은 지난 계획으로 보관되고 이것으로 바뀌어요.</p>
                    <WordLinks
                      items={[
                        { label: s.busy ? "되살리는 중" : "바꾸기", seal: true, disabled: s.busy, onClick: () => void act.restore(a.id) },
                        { label: "그만두기", onClick: act.cancelRestore },
                      ]}
                    />
                  </div>
                ) : (
                  <WordLink label="되살리기" ariaLabel={`${a.label} 되살리기`} disabled={s.busy} onClick={() => void act.restore(a.id)} />
                )}
              </div>
            ))
          )}
        </div>
      )}
    </footer>
  );
}
