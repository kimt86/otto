// 보관함(D2-5, docs/design.md §5.3) — 비밀번호·카드·열쇠.
// 흐름·전부 렌즈·찾기에 섞지 않는다: hidden 이고 load 는 늘 빈 목록이라 날짜 흐름에 줄이 하나도 오지 않는다. 모든 것은 대표 자리 안에서만.
// 누르면 잠금 지면 → 「열기」. 열어도 값은 가려 있고, 값 자리를 누르고 있는 동안만 보인다(놓으면 바로 가림 · 값은 그때 처음 받는다 — 감사 vault.read).
// 5분 손대지 않거나 화면을 떠나면(다른 렌즈·앱 숨김) 다시 잠긴다. 받은 값은 잠글 때 잊는다.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Icon } from "../../../design/icon.tsx";
import { Button, WordLink } from "../../../design/words.tsx";
import { VAULT_KINDS, type VaultMeta } from "../../extra-api.ts";
import type { LensDef } from "../../lens-types.ts";
import { loadVault, MASK, revealSecret, type VaultLoad } from "../../vault/vault-flow.ts";
import "./lens.css";

export const IDLE_LOCK_MS = 5 * 60_000;
const kindLabel = (k: string) => VAULT_KINDS.find((x) => x.value === k)?.label ?? "그 밖";

/** 종류마다 묶기(보관함 종류 차례대로, 빈 종류는 빼고) */
export function groupByKind(items: VaultMeta[]): [string, VaultMeta[]][] {
  return VAULT_KINDS.map((k) => [k.label, items.filter((i) => (VAULT_KINDS.some((x) => x.value === i.kind) ? i.kind : "other") === k.value).sort((a, b) => a.title.localeCompare(b.title, "ko"))] as [string, VaultMeta[]]).filter(([, l]) => l.length > 0);
}

/** 값 한 칸: 누르고 있는 동안만 값. 키보드는 Space·Enter 를 누르고 있는 동안 */
function HoldValue({ item, value, onNeed, onTouch }: { item: VaultMeta; value: string | null; onNeed: () => Promise<string | null>; onTouch: () => void }) {
  const [held, setHeld] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const start = async () => {
    onTouch();
    setHeld(true);
    const v = value ?? (await onNeed());
    setShown(v);
  };
  const stop = () => {
    setHeld(false);
    setShown(null);
  };
  return (
    <button
      type="button"
      className={`vault-hold${held ? " is-held" : ""}`}
      aria-label={`${item.title} 값 — 누르고 있는 동안 보임`}
      onPointerDown={(e: PointerEvent) => {
        e.preventDefault();
        void start();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e: KeyboardEvent) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          void start();
        }
      }}
      onKeyUp={(e: KeyboardEvent) => {
        if (e.key === " " || e.key === "Enter") stop();
      }}
      onBlur={stop}
    >
      <span className="vault-hold__value" aria-live="polite">
        {held && shown !== null ? shown : MASK}
      </span>
      <span className="t-caption vault-hold__hint">{held ? (shown === null ? "여는 중" : "놓으면 가려요") : "누르고 있기"}</span>
    </button>
  );
}

export function Unlocked({ load, onLock }: { load: VaultLoad | null; onLock: () => void }) {
  const values = useRef(new Map<number, string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const touch = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(onLock, IDLE_LOCK_MS);
  }, [onLock]);
  useEffect(() => {
    touch();
    const map = values.current;
    return () => {
      if (timer.current) clearTimeout(timer.current);
      map.clear();
    };
  }, [touch]);
  const need = async (id: number) => {
    try {
      const v = (await revealSecret(id)).value;
      values.current.set(id, v);
      return v;
    } catch {
      return null;
    }
  };
  if (load?.phase === "unavailable")
    return (
      <section className="vault-open" aria-label="보관함">
        <p className="t-lead vault-open__off">보관함 열쇠를 읽지 못했어요.</p>
        <p className="t-caption vault-open__guide">{load.guide}</p>
      </section>
    );
  const items = load?.phase === "ready" ? load.items : [];
  return (
    <section className="vault-open" aria-label="보관함">
      <div className="vault-open__top">
        <p className="t-label vault-open__eyebrow">
          보관함 · 열림 <span className="vault-open__n">{items.length}</span>
        </p>
        <WordLink label="잠그기" onClick={onLock} />
      </div>
      <p className="t-caption vault-open__how">값은 누르고 있는 동안만 보여요. 5분 동안 손대지 않으면 다시 잠겨요.</p>
      {load && !items.length && <p className="t-lead vault-open__empty">아직 넣어 둔 것이 없어요. OTTO 줄에 「보관함에 넣어 줘」라고 적어 보세요.</p>}
      {groupByKind(items).map(([kind, list]) => (
        <div className="vault-group" key={kind}>
          <p className="t-label vault-group__label">{kind}</p>
          <ul className="vault-group__list">
            {list.map((it) => (
              <li className="vault-item" key={it.id}>
                <div className="vault-item__head">
                  <span className="t-body-strong vault-item__title">{it.title}</span>
                  <span className="t-caption vault-item__meta">{[kindLabel(it.kind), ...it.tags].join(" · ")}</span>
                </div>
                <div className="vault-item__value">
                  <HoldValue item={it} value={values.current.get(it.id) ?? null} onNeed={() => need(it.id)} onTouch={touch} />
                  <WordLink
                    label={copied === it.id ? "복사함" : "복사"}
                    onClick={async () => {
                      touch();
                      const v = values.current.get(it.id) ?? (await need(it.id));
                      if (v === null) return;
                      await navigator.clipboard?.writeText(v);
                      setCopied(it.id);
                      setTimeout(() => setCopied((c) => (c === it.id ? null : c)), 2000);
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** 대표 자리 = 보관함 전부. 처음엔 잠금 지면 */
function Head() {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<VaultLoad | null>(null);
  const lock = useCallback(() => {
    setOpen(false);
    setLoad(null);
  }, []);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadVault().then(
      (l) => alive && setLoad(l),
      () => alive && setLoad({ phase: "unavailable", reason: "unknown", message: "", guide: "보관함을 읽지 못했어요. 잠시 뒤 다시 열어 보세요." }),
    );
    const hide = () => document.visibilityState === "hidden" && lock();
    document.addEventListener("visibilitychange", hide);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open, lock]);
  if (open) return <Unlocked load={load} onLock={lock} />;
  return (
    <section className="vault-lock" aria-label="보관함 — 잠김">
      <span className="vault-lock__mark" aria-hidden="true">
        <Icon name="lock" size={28} />
      </span>
      <h2 className="t-display vault-lock__title">보관함</h2>
      <p className="t-lead vault-lock__lead">비밀번호·카드·열쇠를 두는 곳이에요. 열어도 값은 가려 두고, 누르고 있는 동안만 보여요.</p>
      <Button onClick={() => setOpen(true)}>열기</Button>
      <p className="t-caption vault-lock__note">흐름·찾기·전부에는 나오지 않아요.</p>
    </section>
  );
}

function Line() {
  return null;
}

const vault: LensDef = {
  id: "vault",
  label: "보관함",
  grain: "--ink-3",
  order: 1000,
  hidden: true,
  /** 흐름에 줄을 내지 않는다 — 대표 자리에서만 */
  load: async () => [],
  Head,
  Line,
};

export default vault;
