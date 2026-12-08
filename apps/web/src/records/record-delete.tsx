// 기록 지우기(U37a — 모모 nanalog/record-delete.tsx 를 옮김, 화면 그대로). 대기열 셈은 delete-queue.ts(나날로그 undoDelete 복사).
// 목록의 기록을 왼쪽으로 밀거나(넓은 화면은 올려 둔 기록의 휴지통 단추) 길게 눌러·머리 「선택」으로 여러 개 골라 한 번 확인하고 지운다.
// 지운 기록은 6초 숨기고 「되돌리기」 — 그동안 DB 는 그대로. 기간 끝·다른 것 또 지움·화면 떠남이면 그때 번호로 지우고(DELETE /api/records/:app/:id) 목록을 다시 읽는다.
//   const del = useRecordDelete({ noun: '메모', keyOf: (r) => r.id, commit, reload });
//   const rows = del.shown(rows);   // 화면의 수·합계도 이것으로
//   <DeleteScope del={del}> … <Deletable item={r}>…</Deletable> … </DeleteScope>, 머리에 <SelectButton del={del} />
import { createContext, useContext, useEffect, useReducer, useRef, useState, type ElementType, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { DeleteQueue, deletedText, josa, type QueueOptions } from "./delete-queue.ts";
import { errText } from "./kit.tsx";

export const UNDO_MS = 6000;

export interface RecordDeleteOptions<T> {
  noun: string;
  unit?: string;
  keyOf: (t: T) => string;
  /** ID 가 없는 줄 등은 지울 수 없다(밀리지도, 골라지지도 않는다) */
  canDelete?: (t: T) => boolean;
  commit: (items: T[]) => Promise<string | void>;
  reload: () => Promise<void>;
  delayMs?: number;
}

export interface RecordDelete<T> {
  noun: string;
  unit: string;
  delayMs: number;
  keyOf: (t: T) => string;
  canDelete: (t: T) => boolean;
  /** 숨긴(지우는 중인) 것을 뺀 목록 — 화면의 수·합계도 이것으로 센다 */
  shown: <U extends T>(items: U[]) => U[];
  remove: (items: T[]) => void;
  undo: () => void;
  pendingCount: number;
  pendingId: number | null;
  busy: boolean;
  error: string | null;
  note: string | null;
  clearMessage: () => void;
  selecting: boolean;
  setSelecting: (on: boolean) => void;
  startSelect: (t: T) => void;
  isSelected: (key: string) => boolean;
  toggle: (t: T) => void;
  selectedCount: number;
  selectAll: () => void;
  allSelected: boolean;
  deleteSelected: () => void;
  register: (key: string, t: T) => () => void;
}

export function useRecordDelete<T>(o: RecordDeleteOptions<T>): RecordDelete<T> {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [selecting, setSelectingState] = useState(false);
  const [selected, setSelected] = useState<Map<string, T>>(() => new Map());
  const registry = useRef(new Map<string, T>());
  const register = useRef((k: string, t: T) => {
    registry.current.set(k, t);
    return () => {
      if (registry.current.get(k) === t) registry.current.delete(k);
    };
  }).current;
  const delayMs = o.delayMs ?? UNDO_MS;
  const canDelete = (t: T) => !!o.keyOf(t) && (o.canDelete?.(t) ?? true);
  const qo: QueueOptions<T> = {
    delayMs,
    keyOf: o.keyOf,
    commit: o.commit,
    reload: o.reload,
    onChange: bump,
    onError: (e) => setError(errText(e)),
    onNote: setNote,
  };
  const ref = useRef<DeleteQueue<T> | null>(null);
  if (!ref.current) ref.current = new DeleteQueue(qo);
  else ref.current.set(qo);
  const q = ref.current;

  // 화면을 떠나거나 앱이 내려가면 기다리지 않고 지운다
  useEffect(() => {
    const flush = () => void q.flush();
    const onVis = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [q]);

  const setSelecting = (on: boolean) => {
    setSelectingState(on);
    setSelected(new Map());
  };
  // 고르는 동안은 + 단추를 숨기고, Esc 로 끝낸다
  useEffect(() => {
    if (!selecting) return;
    document.body.classList.add("nld-selecting");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelecting(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("nld-selecting");
      window.removeEventListener("keydown", onKey);
    };
  }, [selecting]);

  const remove = (items: T[]) => {
    setError(null);
    setNote(null);
    q.remove(items.filter(canDelete));
  };
  const visible = () => [...registry.current].filter(([k]) => !q.isHidden(k));
  const allSelected = selected.size > 0 && visible().every(([k]) => selected.has(k));

  return {
    noun: o.noun,
    unit: o.unit ?? "개",
    delayMs,
    keyOf: o.keyOf,
    canDelete,
    shown: (items) => items.filter((t) => !q.isHidden(o.keyOf(t))),
    remove,
    undo: () => void q.undo(),
    pendingCount: q.pending?.items.length ?? 0,
    pendingId: q.pending?.id ?? null,
    busy: q.busy,
    error,
    note,
    clearMessage: () => {
      setError(null);
      setNote(null);
    },
    selecting,
    setSelecting,
    startSelect: (t) => {
      setSelectingState(true);
      setSelected(new Map([[o.keyOf(t), t]]));
    },
    isSelected: (k) => selected.has(k),
    toggle: (t) =>
      setSelected((m) => {
        const k = o.keyOf(t);
        const n = new Map(m);
        if (n.has(k)) n.delete(k);
        else n.set(k, t);
        return n;
      }),
    selectedCount: selected.size,
    selectAll: () => setSelected(allSelected ? new Map() : new Map(visible())),
    allSelected,
    deleteSelected: () => {
      remove([...selected.values()]);
      setSelecting(false);
    },
    register,
  };
}

const Ctx = createContext<RecordDelete<unknown> | null>(null);

/** 목록을 감싼다 — 안의 <Deletable> 이 밀기·고르기를 하고, 아래에 되돌리기·고르기 막대가 뜬다 */
export function DeleteScope<T>({ del, children }: { del: RecordDelete<T>; children: ReactNode }) {
  return (
    <Ctx.Provider value={del as RecordDelete<unknown>}>
      {children}
      <DeleteDock del={del} />
    </Ctx.Provider>
  );
}

/** 머리의 「선택」 단추 */
export function SelectButton<T>({ del }: { del: RecordDelete<T> }) {
  return (
    <Button variant={del.selecting ? "primary" : "ghost"} aria-pressed={del.selecting} onClick={() => del.setSelecting(!del.selecting)}>
      {del.selecting ? "선택 끝" : "선택"}
    </Button>
  );
}

interface Gesture {
  x: number;
  y: number;
  t: number;
  id: number;
  mode: "?" | "h" | "v";
  timer: number | null;
  long: boolean;
}

/** 목록의 기록 하나 — 왼쪽으로 밀면 지운다, 길게 누르면 고르기, 넓은 화면은 올려 둔 기록의 휴지통 단추. 고르는 동안 누르면 열지 않고 고른다 */
export function Deletable<T>({ item, children, as, className = "" }: { item: T; children: ReactNode; as?: ElementType; className?: string }) {
  const del = useContext(Ctx) as RecordDelete<T> | null;
  const [dx, setDx] = useState(0);
  const g = useRef<Gesture | null>(null);
  const swallow = useRef(false);
  const el = useRef<HTMLElement>(null);
  const Tag = as ?? "div";
  const key = del?.keyOf(item) ?? "";
  const ok = !!del && del.canDelete(item);
  const register = del?.register;
  useEffect(() => (ok && register ? register(key, item) : undefined), [ok, key, item, register]);

  if (!del || !ok)
    return (
      <Tag className={`nld ${className}${del?.selecting ? " nld--off" : ""}`}>
        <div className="nld__over">{children}</div>
      </Tag>
    );

  const selecting = del.selecting;
  const on = del.isSelected(key);
  const stopTimer = () => {
    if (g.current?.timer) clearTimeout(g.current.timer);
    if (g.current) g.current.timer = null;
  };
  const down = (e: RPointerEvent) => {
    swallow.current = false;
    const target = e.target as Element;
    if (e.button !== 0 || target.closest(".nld__quick, input, textarea, select")) return;
    const timer = selecting
      ? null
      : window.setTimeout(() => {
          if (g.current?.mode !== "?") return;
          g.current.long = true;
          swallow.current = true;
          navigator.vibrate?.(10);
          del.startSelect(item);
        }, 480);
    g.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, mode: "?", timer, long: false };
  };
  const move = (e: RPointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const ddx = e.clientX - s.x;
    const ddy = e.clientY - s.y;
    if (s.mode === "?") {
      if (Math.abs(ddx) < 8 && Math.abs(ddy) < 8) return;
      stopTimer();
      if (selecting || s.long || Math.abs(ddx) < Math.abs(ddy) * 1.3) {
        s.mode = "v";
        return;
      }
      s.mode = "h";
      try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      } catch {
        /* 이미 놓았다 */
      }
    }
    if (s.mode === "h") setDx(Math.min(0, ddx));
  };
  const up = (e: RPointerEvent) => {
    const s = g.current;
    stopTimer();
    g.current = null;
    if (!s || s.mode !== "h") return;
    swallow.current = true;
    const w = el.current?.offsetWidth ?? 320;
    const ddx = Math.min(0, e.clientX - s.x);
    const fast = ddx < -40 && -ddx / Math.max(1, e.timeStamp - s.t) > 0.6;
    if (-ddx > Math.max(72, w * 0.35) || fast) {
      setDx(-w - 24);
      window.setTimeout(() => {
        del.remove([item]);
        setDx(0);
      }, 160);
    } else setDx(0);
  };
  const cancel = () => {
    stopTimer();
    g.current = null;
    setDx(0);
  };

  return (
    <Tag
      ref={el}
      className={`nld ${className}${selecting ? " nld--selecting" : ""}${on ? " nld--on" : ""}${dx ? " nld--moving" : ""}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onContextMenu={(e: RMouseEvent) => g.current?.long && e.preventDefault()}
      onDragStart={(e: RMouseEvent) => e.preventDefault()}
      onClickCapture={(e: RMouseEvent) => {
        if (swallow.current || selecting) {
          e.preventDefault();
          e.stopPropagation();
        }
        if (swallow.current) swallow.current = false;
        else if (selecting) del.toggle(item);
      }}
    >
      {dx < 0 && (
        <div className="nld__under" aria-hidden="true">
          <Icon name="trash" size={18} /> 지우기
        </div>
      )}
      {/* 미는 동안의 자리 옮김은 CSSOM(style 속성 글자가 아님 — CSP) */}
      <div className="nld__over" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
        {children}
      </div>
      {selecting ? (
        <span className={`nld__check${on ? " nld__check--on" : ""}`} aria-hidden="true">
          {on && <Icon name="check" size={14} />}
        </span>
      ) : (
        <button
          type="button"
          className="nld__quick"
          aria-label={`이 ${del.noun} 지우기`}
          title="지우기"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            del.remove([item]);
          }}
        >
          <Icon name="trash" size={15} />
        </button>
      )}
    </Tag>
  );
}

/** 아래에 뜨는 것 — 되돌리기 알림, 지우는 중·오류, 고르기 막대 */
export function DeleteDock<T>({ del }: { del: RecordDelete<T> }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!del.selecting || !del.selectedCount) setAsking(false);
  }, [del.selecting, del.selectedCount]);
  useEffect(() => {
    if (!del.note) return;
    const t = window.setTimeout(del.clearMessage, 8000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [del.note]);
  const n = del.selectedCount;
  const what = `${del.noun} ${n}${del.unit}`;
  return (
    <div className="nld-dock">
      {del.pendingId != null ? (
        <div className="nld-toast" role="status" key={del.pendingId}>
          <span className="nld-toast__text">{deletedText(del.noun, del.pendingCount, del.unit)}</span>
          <Button size="sm" variant="primary" icon="undo" onClick={del.undo}>
            되돌리기
          </Button>
          <i className="nld-toast__timer" />
        </div>
      ) : del.busy ? (
        <div className="nld-toast" role="status">
          <span className="nld-toast__text">지우는 중…</span>
        </div>
      ) : del.error || del.note ? (
        <div className={`nld-toast${del.error ? " nld-toast--bad" : ""}`} role={del.error ? "alert" : "status"}>
          <span className="nld-toast__text">{del.error ? `못 지웠어요 — ${del.error}` : del.note}</span>
          <Button size="sm" variant="ghost" icon="x" title="닫기" onClick={del.clearMessage} />
        </div>
      ) : null}
      {del.selecting && (
        <div className="nld-bar" role="toolbar" aria-label="골라서 지우기">
          {asking ? (
            <>
              <span className="nld-bar__text">
                {what}
                {josa(del.unit)} 지울까요?
              </span>
              <Button variant="ghost" onClick={() => setAsking(false)}>
                그만두기
              </Button>
              <Button variant="danger" onClick={del.deleteSelected}>
                지우기
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" icon="x" title="고르기 끝내기" onClick={() => del.setSelecting(false)} />
              <span className="nld-bar__text">{n ? `${n}${del.unit} 골랐어요` : "지울 것을 눌러 고르세요"}</span>
              <Button variant="ghost" onClick={del.selectAll}>
                {del.allSelected ? "모두 풀기" : "모두 고르기"}
              </Button>
              <Button variant="danger" icon="trash" disabled={!n} onClick={() => setAsking(true)}>
                지우기
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
