// ⌘K 찾기 창 — 모모 command-palette.tsx 를 OTTO 틀로 옮김(docs/migration.md U17): 글 칸 하나 + 종류별 결과(지난 대화 · 세션 · 화면 · 하기).
// 열기: ⌘K·Ctrl+K(App 이 키를 받는다), 넓은 화면 아이콘 줄 돋보기, 폰 더보기 시트 「찾기」. ↑↓ 로 고르고 Enter 로 가고 Esc 로 닫는다.
// 빈 글이면 최근에 간 곳 5개(palette.ts). 계산은 palette.ts, 모양은 frame.css.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { loadRecent, PALETTE_KINDS, pushRecent, RECENT_MAX, recentItems, searchPalette, type PaletteAction, type PaletteItem } from "./palette.ts";
import { Icon } from "./ui/icon.tsx";

export function CommandPalette({ open, items, onClose, onAction }: { open: boolean; items: PaletteItem[]; onClose: () => void; onAction: (a: PaletteAction) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="pal"
      aria-label="찾아 가기"
      onClose={() => open && onClose()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && <PaletteBody items={items} onClose={onClose} onAction={onAction} />}
    </dialog>
  );
}

function PaletteBody({ items, onClose, onAction }: { items: PaletteItem[]; onClose: () => void; onAction: (a: PaletteAction) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(() => loadRecent(), []);
  const empty = q.trim() === "";
  // 빈 글: 최근에 간 곳 5개(지금 보는 곳은 빼고). 아직 5개가 안 되면(처음 쓰는 기기) 화면 이름으로 채운다
  const { recentRows, fill } = useMemo(() => {
    const here = typeof location === "undefined" ? "" : location.hash;
    const r = recentItems(
      items.filter((x) => x.href !== here),
      recent,
    );
    const seen = new Set(r.map((x) => x.id));
    return { recentRows: r, fill: items.filter((x) => x.kind === "screen" && !seen.has(x.id) && x.href !== here).slice(0, Math.max(0, RECENT_MAX - r.length)) };
  }, [items, recent]);
  const results = useMemo(() => (empty ? [...recentRows, ...fill] : searchPalette(items, q)), [items, q, empty, recentRows, fill]);
  useEffect(() => setActive(0), [q]);
  const cur = Math.min(active, Math.max(0, results.length - 1));
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const go = (it: PaletteItem) => {
    pushRecent(it.id);
    onClose();
    if (it.action) onAction(it.action);
    else if (it.href) location.hash = it.href;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter·화살표는 글 칸 것
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (results.length ? (Math.min(i, results.length - 1) + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (results.length ? (Math.min(i, results.length - 1) - 1 + results.length) % results.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = results[cur];
      if (it) go(it);
    } else if (e.key === "Escape") {
      // 글 칸이 Esc 를 먼저 먹지 않게(찾기 칸은 Esc 로 글만 지운다) 여기서 닫는다
      e.preventDefault();
      onClose();
    }
  };

  // 종류별 묶음 머리(빈 글이면 「최근에 간 곳」 + 채운 「화면」)
  let i = 0;
  const groups = (
    empty
      ? [
          { label: "최근에 간 곳", rows: recentRows },
          { label: "화면", rows: fill },
        ]
      : PALETTE_KINDS.map((k) => ({ label: k.label, rows: results.filter((x) => x.kind === k.kind) }))
  ).filter((g) => g.rows.length > 0);

  return (
    <div className="pal__panel">
      <label className="pal__field">
        <Icon name="search" size={18} />
        <span className="visually-hidden">찾기</span>
        <input
          className="pal__input"
          type="text"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={q}
          placeholder="지난 대화, 세션, 화면 찾기"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results.length ? `${listId}-${cur}` : undefined}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          enterKeyHint="go"
        />
        <kbd className="pal__esc">Esc</kbd>
      </label>
      <div className="pal__list" id={listId} role="listbox" aria-label="찾은 것" ref={listRef}>
        {results.length === 0 && <p className="pal__none">{empty ? "아직 간 곳이 없습니다." : `「${q.trim()}」 — 찾은 것이 없습니다.`}</p>}
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label}>
            <p className="pal__group" aria-hidden="true">
              {g.label}
            </p>
            {g.rows.map((it) => {
              const n = i++;
              return (
                <div
                  key={it.id}
                  id={`${listId}-${n}`}
                  data-i={n}
                  role="option"
                  aria-selected={n === cur}
                  className={`pal__opt${n === cur ? " pal__opt--on" : ""}`}
                  onMouseMove={() => n !== cur && setActive(n)}
                  onClick={() => go(it)}
                >
                  {it.kind === "session" ? <span className={`pal__dot pal__dot--${it.tone ?? "idle"}`} aria-hidden="true" /> : <Icon name={it.icon} size={16} className="pal__icon" />}
                  <b className="pal__title">{it.title}</b>
                  {it.sub && <span className="pal__sub">{it.sub}</span>}
                  {it.hint && <span className="pal__hint">{it.hint}</span>}
                  {n === cur && (
                    <span className="pal__enter" aria-hidden="true">
                      ↵
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** ⌘K·Ctrl+K 를 받을 자리인가: 터미널(xterm) 안의 Ctrl+K 는 셸 것(줄 끝까지 지우기)이라 넘긴다. ⌘K 는 어디서나 */
export function isPaletteKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; isComposing?: boolean }, target: Element | null): boolean {
  if (e.key.toLowerCase() !== "k" || e.altKey || e.shiftKey || e.isComposing) return false;
  if (e.metaKey) return true;
  if (!e.ctrlKey) return false;
  return !target?.closest?.(".xterm");
}

/** 키 하나 → 찾기 창의 다음 상태: ⌘K(Ctrl+K)면 열기·닫기를 바꾸고, 다른 키면 그대로 */
export const paletteAfterKey = (e: Parameters<typeof isPaletteKey>[0], target: Element | null, open: boolean): boolean => (isPaletteKey(e, target) ? !open : open);

/** 맥이면 「⌘K」, 아니면 「Ctrl K」 */
export const paletteKeyLabel = (): string => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K");
