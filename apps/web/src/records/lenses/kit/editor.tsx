// 줄 고치기 틀 — docs/design.md §5.3 「고치기」. 줄을 누르면 그 자리에서 펼쳐져 칸이 밑줄형 Field 로 보이고,
// 아래 한 줄 「지우기 · 날짜 옮기기」 + 오른쪽 「접기」(낱말). 고친 칸이 있으면 접기·Enter·다른 줄 누름이 모두 저장하고 접는다
// (말없이 버리지 않는다 — 실패하면 펼친 채 까닭 caption). 고친 것이 있으면 오른쪽 낱말이 「그만 · 저장」 — 그만 = 버리고 접기, 저장 = 저장하고 접기. 지우기는 바로 지우지 않고 4초 동안 「되돌리기」를 준 뒤 DELETE(영수증 되돌리기 4초).
// 렌즈는 칸(children)과 저장(onSave)만 준다. 돈·몸·먹은 것 렌즈가 같이 쓴다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Field, Receipt, WordLinks } from "../../../design/index.ts";
import type { Row } from "../../model.ts";
import { recordsApi } from "../../records-api.ts";
import { lensChanged } from "../../writing/lens-kit.ts";
import { str } from "./data.ts";
import { t as tr, useT } from "../../../i18n.ts";
import "./kit.css";

/** 지우기 되돌리기 시간(design §5.3 「영수증 되돌리기 4초」) */
export const UNDO_MS = 4000;

export type EditorApi = Pick<typeof recordsApi, "patch" | "remove">;

/** 날짜 옮기기 — 같은 날이면 서버에 가지 않는다. 틀린 날짜는 까닭 글 */
export async function moveDate(app: string, row: Row, to: string, api: Pick<EditorApi, "patch"> = recordsApi): Promise<string | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return tr("records.kitPickDate");
  if (to === str(row, "date")) return null;
  await api.patch(app, row.id, { date: to });
  return null;
}

/** 지우기 예약: 시간이 지나면 commit, cancel 이면 안 지운다. flush 는 지금 바로(펼친 줄이 닫힐 때) */
export function scheduleDelete(commit: () => void, ms = UNDO_MS, timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout }) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    commit();
  };
  const t = timers.set(run, ms);
  return {
    cancel() {
      if (done) return;
      done = true;
      timers.clear(t);
    },
    flush() {
      timers.clear(t);
      run();
    },
  };
}

const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function LineEditor({
  app,
  row,
  title,
  children,
  dirty,
  onSave,
  onDone,
  api = recordsApi,
  className,
}: {
  app: string;
  row: Row;
  /** 지우기 영수증에 쓰는 이름 */
  title: string;
  children: ReactNode;
  dirty: boolean;
  /** 바뀐 칸 저장 — 까닭 글(저장 안 함) 또는 null */
  onSave: () => Promise<string | null>;
  onDone: () => void;
  api?: EditorApi;
  className?: string;
}) {
  const t = useT();
  const [mode, setMode] = useState<"edit" | "move" | "gone">("edit");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [date, setDate] = useState(str(row, "date"));
  const pending = useRef<ReturnType<typeof scheduleDelete> | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const latest = useRef({ dirty, onSave });
  latest.current = { dirty, onSave };
  /** 이미 접었나(저장하고 접음·그만·지움) — 접힌 뒤 다시 저장하지 않게 */
  const closed = useRef(false);
  /** 저장한 뒤 — 흐름·대표 자리가 다시 읽게 */
  const saved = () => lensChanged(app);
  // 펼친 줄이 닫히면(다른 줄을 눌러): 예약한 지우기는 그대로 하고, 고친 칸은 저장한다
  useEffect(
    () => () => {
      pending.current?.flush();
      if (closed.current || !latest.current.dirty) return;
      closed.current = true;
      void latest.current.onSave().then(
        (why) => !why && saved(),
        () => {},
      );
    },
    [],
  );

  const run = async (fn: () => Promise<string | null>, didSave = false) => {
    setBusy(true);
    setErr(null);
    try {
      const why = await fn();
      if (why) setErr(why);
      else {
        closed.current = true;
        if (didSave) saved();
        done.current();
      }
    } catch (e) {
      setErr(errOf(e));
    } finally {
      setBusy(false);
    }
  };
  /** 접기 — 고친 것이 있으면 저장하고 접는다 */
  const fold = () => {
    if (busy) return;
    if (dirty) void run(onSave, true);
    else {
      closed.current = true;
      done.current();
    }
  };
  /** 그만 — 고친 것을 버리고 접는다 */
  const discard = () => {
    closed.current = true;
    done.current();
  };

  const remove = () => {
    closed.current = true;
    setMode("gone");
    pending.current = scheduleDelete(() => {
      pending.current = null;
      void api.remove(app, row.id).then(
        () => done.current(),
        (e: unknown) => {
          closed.current = false;
          setMode("edit");
          setErr(errOf(e));
        },
      );
    });
  };

  if (mode === "gone")
    return (
      <div className="lens-edit lens-edit--gone">
        <Receipt
          what={t("records.kitDeleted", { title })}
          onUndo={() => {
            pending.current?.cancel();
            pending.current = null;
            closed.current = false;
            setMode("edit");
          }}
        />
      </div>
    );

  return (
    <div className={`lens-edit${className ? ` ${className}` : ""}`} aria-busy={busy || undefined}>
      {mode === "move" ? (
        <div className="lens-edit__fields">
          <Field label={t("records.kitMoveTo")} type="date" value={date} onChange={setDate} autoFocus onSubmit={() => void run(() => moveDate(app, row, date, api), true)} />
        </div>
      ) : (
        <div
          className="lens-edit__fields"
          onKeyDown={(e) => {
            // Enter = 접기(고친 것이 있으면 저장하고). 여러 줄 칸·한글 조합 중은 빼고
            const el = e.target as HTMLElement;
            if (e.key !== "Enter" || e.nativeEvent.isComposing || el.tagName !== "INPUT") return;
            e.preventDefault();
            fold();
          }}
        >
          {children}
        </div>
      )}
      {err && <p className="t-caption t-seal lens-edit__err">{err}</p>}
      <div className="lens-edit__acts">
        {mode === "move" ? (
          <WordLinks
            items={[
              { label: t("records.kitMove"), seal: true, disabled: busy, onClick: () => void run(() => moveDate(app, row, date, api), true) },
              { label: t("records.kitCancel"), onClick: () => setMode("edit") },
            ]}
          />
        ) : (
          <WordLinks
            items={[
              { label: t("records.kitDelete"), onClick: remove, disabled: busy },
              { label: t("records.kitMoveDate"), onClick: () => setMode("move"), disabled: busy },
            ]}
          />
        )}
        {mode === "move" ? null : dirty ? (
          <WordLinks
            className="lens-edit__close"
            items={[
              { label: t("records.kitCancel"), onClick: discard, disabled: busy, ariaLabel: t("records.kitDiscard") },
              { label: busy ? t("records.kitSaving") : t("records.kitSave"), seal: true, onClick: fold, disabled: busy, ariaLabel: t("records.kitSaveClose") },
            ]}
          />
        ) : (
          <WordLinks items={[{ label: t("records.kitClose"), onClick: fold }]} className="lens-edit__close" />
        )}
      </div>
    </div>
  );
}

/** 두 칸을 한 줄에(금액·분류처럼 짧은 칸) */
export function FieldPair({ children }: { children: ReactNode }) {
  return <div className="lens-edit__pair">{children}</div>;
}

/** 고를 낱말 한 줄(지출·수입·이체 / 아침·점심·저녁·간식). 세그먼트 탭·알약 대신 낱말 + 인주 밑점 */
export function WordPick<T extends string>({ label, items, value, onChange }: { label: string; items: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="lens-pick" role="group" aria-label={label}>
      <span className="t-label d-field__label">{label}</span>
      <div className="lens-pick__words">
        {items.map((it) => (
          <button key={it.id} type="button" className="lens-pick__word t-ui" aria-pressed={it.id === value} onClick={() => onChange(it.id)}>
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );
}
