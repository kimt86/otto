// 찾기 — docs/design.md §5.6·§4.3. 상태 점 → 「찾기」, 넓은 화면 ⌘K. 옛 command-palette.tsx(모모 찾기 창)를 걷고 새로 짰다.
//   명조 입력 한 줄(밑줄형) + 결과 줄(지난 대화 · 프로젝트 · 기록 · 세션 · 화면). 보관함은 나오지 않는다(기록은 레지스트리 앱만 모은다).
//   빈 글이면 최근에 간 곳과 지난 대화. 못 찾으면 명조 한 문장 + 「OTTO 에게 묻기」(그 글을 OTTO 줄에 채움).
//   ↑↓ 고르기, Enter 가기, Esc 닫기. 결과 줄은 높이 52(누름 칸 44 이상).
import { localDay } from "@otto/shared/tz";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { recordsApi, type RecordAppInfo, type RecordData } from "../records/records-api.ts";
import { loadRecent, PALETTE_KINDS, pushRecent, RECENT_MAX, recentItems, searchPalette, type PaletteAction, type PaletteItem } from "../palette.ts";
import { api, type Message } from "../api.ts";
import { TABS, tabPathHash, WORKSHOP_DRAFTS_HASH, WORKSHOP_LIST_HASH, WORKSHOP_USAGE_HASH } from "../nav.ts";
import { GrainDot } from "../design/marks.tsx";
import { fillLine } from "../shell/line-events.ts";
import { revealAfterNav } from "../shell/frame.tsx";
import { APP_LENS } from "../records/book/base-lenses.ts";
import { todayIso } from "../records/book/dates.ts";
import { t, useT } from "../i18n.ts";
import { AskMark, askHl } from "../asking.tsx";
import "./otto.css";

// ── 기록 결과 ─────────────────────────────

/** 기록 앱 → 렌즈 낱말과 삶의 결(§5.3). 여기 없는 앱(보관함 등)은 찾기에 넣지 않는다 */
export const RECORD_LENS: Record<string, { word: string; grain: string }> = {
  ledger: { get word() { return t("otto.lensMoney"); }, grain: "money" },
  workout: { get word() { return t("otto.lensBody"); }, grain: "body" },
  meal: { get word() { return t("otto.lensFood"); }, grain: "food" },
  diary: { get word() { return t("otto.lensWords"); }, grain: "words" },
  memo: { get word() { return t("otto.lensMemo"); }, grain: "words" },
  reading: { get word() { return t("otto.lensRead"); }, grain: "read" },
  travel: { get word() { return t("otto.lensPlace"); }, grain: "place" },
  calendar: { get word() { return t("otto.lensCalendar"); }, grain: "" },
};

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const firstLine = (s: string) => s.replace(/[#*_>`]/g, "").split("\n").map((x) => x.trim()).find(Boolean) ?? "";

/** 「2026-12-08」 → 「12월 8일」 */
export function shortDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? t("otto.shortDate", { month: t("otto.months").split(",")[Number(m[2]) - 1] ?? m[2]!, day: Number(m[3]) }) : "";
}

/** 기록 결과 → 기록장 그 날의 주소(순수). 오늘이거나 날짜를 모르면 기록장 첫 장(J4-6) */
export function recordDayHash(date: string, today: string): string {
  return /^\d{4}-\d\d-\d\d$/.test(date) && date !== today ? tabPathHash("records", "all", "day", date) : tabPathHash("records");
}

/** 찾기 결과 id 「r:<앱>/<번호>」 → 기록장 줄 id 후보(순수). 기본 렌즈 「ledger:7」, 렌즈 폴더 「money:7」, 글 「diary-7」 */
export function recordLineIds(findId: string): string[] {
  const m = /^r:([^/]+)\/(.+)$/.exec(findId);
  if (!m) return [];
  const [, app, id] = m as unknown as [string, string, string];
  const lens = APP_LENS[app];
  return [`${app}:${id}`, ...(lens ? [`${lens}:${id}`] : []), `${app}-${id}`];
}

/** 기록 줄 → 찾기 결과(순수). 보관함 같은 모르는 앱은 버린다. 누르면 기록장의 그 날로 가서 그 줄을 보인다 */
export function recordItems(apps: Pick<RecordAppInfo, "app" | "label" | "titleField" | "dateField">[], rows: Record<string, RecordData[]>, today = todayIso()): PaletteItem[] {
  const out: PaletteItem[] = [];
  for (const a of apps) {
    const lens = RECORD_LENS[a.app];
    if (!lens) continue;
    for (const r of rows[a.app] ?? []) {
      const body = firstLine(str(r.bodyMd) || str(r.body) || str(r.note));
      const title = (str(a.titleField ? r[a.titleField] : "") || body || str(r.memo) || str(r.food) || str(r.category)).trim();
      if (!title) continue;
      const date = str(a.dateField ? r[a.dateField] : "") || r.createdAt.slice(0, 10);
      const amount = a.app === "ledger" && typeof r.amount === "number" ? t("otto.amountWon", { amount: r.amount.toLocaleString("ko-KR") }) : "";
      out.push({
        id: `r:${a.app}/${r.id}`,
        kind: "record",
        title: title.length > 60 ? `${title.slice(0, 58)}…` : title,
        sub: [lens.word, shortDate(date)].filter(Boolean).join(" · "),
        ...(amount ? { hint: amount } : {}),
        grain: lens.grain,
        keywords: [a.label, lens.word, str(r.category), str(r.memo), str(r.food), body, str(r.place), date].join(" "),
        href: recordDayHash(date, today),
      });
    }
  }
  return out;
}

/** 기록 결과를 한 번 모은다(찾기를 열 때). 지난 180일, 앱마다 300줄까지 */
export async function loadRecordItems(now = Date.now(), a: Pick<typeof recordsApi, "apps" | "list"> = recordsApi): Promise<PaletteItem[]> {
  const { apps } = await a.apps();
  const from = localDay(now - 180 * 86_400_000);
  const mine = apps.filter((x) => x.table && RECORD_LENS[x.app]);
  const lists = await Promise.all(mine.map((x) => a.list(x.app, { from, limit: 300 }).then((r) => [x.app, r.records] as const).catch(() => [x.app, [] as RecordData[]] as const)));
  return recordItems(mine, Object.fromEntries(lists), todayIso(now));
}

// ── 지난 대화 이름 ─────────────────────────────

/** 이름 없는 대화: 비었거나 「OTTO」(기본 대화)·「새 대화」 — 찾기 줄에 그대로 두면 어느 대화인지 모른다 */
export const isBareConvTitle = (title: string): boolean => {
  const x = title.trim();
  // 「새 대화」는 core 가 저장하는 기본 이름(어느 언어로 저장했든 둘 다 이름 없음)
  return !x || x === "OTTO" || x === "새 대화" || x === t("otto.newChat"); // i18n-ignore
};

export const CONV_LABEL_MAX = 24;

const plain = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_>`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const cut = (s: string) => (s.length > CONV_LABEL_MAX ? `${s.slice(0, CONV_LABEL_MAX).trimEnd()}…` : s);

/** 대화 → 찾기 줄 이름(순수): 그 대화의 첫 내 말 24자, 내 말이 없으면 OTTO 첫 문장 24자. 넘치면 「…」 */
export function convLabel(messages: Pick<Message, "role" | "content">[]): string {
  const said = messages.filter((m) => m.role === "user").map((m) => plain(m.content)).find(Boolean);
  if (said) return cut(said);
  const otto = messages.filter((m) => m.role === "assistant").map((m) => plain(m.content)).find(Boolean);
  if (!otto) return "";
  const first = /^(.+?[.!?。])(\s|$)/.exec(otto)?.[1] ?? otto;
  return cut(first);
}

/** 이름 없는 대화만 이름을 채운다(순수). 숨은 낱말에 원래 이름(「OTTO」)을 남겨 그 말로도 찾힌다 */
export function withConvLabels(items: PaletteItem[], labels: Record<string, string>): PaletteItem[] {
  return items.map((it) => {
    const l = it.kind === "conv" ? labels[it.id] : undefined;
    return l ? { ...it, title: l, keywords: [it.keywords ?? "", it.title, l].join(" ").trim() } : it;
  });
}

type ThreadLoader = (id: string) => Promise<{ messages: Pick<Message, "role" | "content">[] }>;

/** 이름 없는 대화의 이름을 모은다(찾기를 열 때, 앞에서 8개까지) */
export async function loadConvLabels(items: PaletteItem[], load: ThreadLoader = api.thread): Promise<Record<string, string>> {
  const bare = items.filter((x) => x.kind === "conv" && x.action?.type === "thread" && isBareConvTitle(x.title)).slice(0, 8);
  const got = await Promise.all(
    bare.map(async (x) => {
      try {
        const r = await load((x.action as { id: string }).id);
        return [x.id, convLabel(r.messages)] as const;
      } catch {
        return [x.id, ""] as const;
      }
    }),
  );
  return Object.fromEntries(got.filter(([, l]) => l));
}

// ── 최근 줄의 caption ─────────────────────────────

const TAB_HASHES = new Set(TABS.map((x) => x.hash));

/** 최근 줄 오른쪽 caption: 무엇인지(자리 · 렌즈 · 프로젝트 · 세션 · 대화 · 작업실 · 나와 OTTO · 하기) */
export function kindCaption(it: Pick<PaletteItem, "kind" | "href">): string {
  const h = it.href ?? "";
  switch (it.kind) {
    case "project":
      return t("otto.project");
    case "session":
      return t("otto.session");
    case "conv":
      return t("otto.capConv");
    case "record":
      return t("otto.capRecord");
    case "action":
      return t("otto.capAction");
    default:
      if (TAB_HASHES.has(h) || h === WORKSHOP_LIST_HASH) return t("otto.capTab");
      if (/^#\/records\/[^/]+/.test(h)) return t("otto.capLens");
      if (h === WORKSHOP_USAGE_HASH || h === WORKSHOP_DRAFTS_HASH || h.startsWith("#/workshop/")) return t("otto.capWorkshop");
      if (h.startsWith("#/settings")) return t("otto.meAndOtto");
      return t("otto.capScreen");
  }
}

// ── 열쇠 ─────────────────────────────

/** ⌘K·Ctrl+K 를 받을 자리인가: 터미널(xterm) 안의 Ctrl+K 는 셸 것이라 넘긴다. ⌘K 는 어디서나 */
export function isFindKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; isComposing?: boolean }, target: Element | null): boolean {
  if (e.key.toLowerCase() !== "k" || e.altKey || e.shiftKey || e.isComposing) return false;
  if (e.metaKey) return true;
  if (!e.ctrlKey) return false;
  return !target?.closest?.(".xterm");
}

/** 키 하나 → 찾기의 다음 상태(열림·닫힘) */
export const findAfterKey = (e: Parameters<typeof isFindKey>[0], target: Element | null, open: boolean): boolean => (isFindKey(e, target) ? !open : open);

/** 맥이면 「⌘K」, 아니면 「Ctrl K」 */
export const findKeyLabel = (): string => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K");

// ── 창 ─────────────────────────────

export function Find({ open, items, onClose, onAction }: { open: boolean; items: PaletteItem[]; onClose: () => void; onAction: (a: PaletteAction) => void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="otto-find"
      aria-label={t("otto.find")}
      onClose={() => open && onClose()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && <FindBody items={items} onClose={onClose} onAction={onAction} />}
    </dialog>
  );
}

/** 「최근」 묶음 이름(지금 언어) */
const recentLabel = () => t("otto.recent");

/** 결과 묶음(빈 글: 최근 + 지난 대화) — 순수 */
export function findGroups(items: PaletteItem[], q: string, recent: string[], here = ""): { label: string; rows: PaletteItem[] }[] {
  if (q.trim()) {
    const hits = searchPalette(items, q);
    return PALETTE_KINDS.map((k) => ({ label: k.label, rows: hits.filter((x) => x.kind === k.kind) })).filter((g) => g.rows.length > 0);
  }
  const r = recentItems(
    items.filter((x) => x.href !== here && x.kind !== "record"),
    recent,
  );
  const seen = new Set(r.map((x) => x.id));
  const convs = items.filter((x) => x.kind === "conv" && !seen.has(x.id)).slice(0, RECENT_MAX);
  return [
    { label: recentLabel(), rows: r },
    { label: t("otto.pastChats"), rows: convs },
  ].filter((g) => g.rows.length > 0);
}

export function FindBody({
  items,
  onClose,
  onAction,
  initialRecords = null,
  initialConvLabels = null,
}: {
  items: PaletteItem[];
  onClose: () => void;
  onAction: (a: PaletteAction) => void;
  initialRecords?: PaletteItem[] | null;
  /** 이름 없는 대화의 이름(시험·미리 모은 값). 없으면 열 때 모은다 */
  initialConvLabels?: Record<string, string> | null;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [records, setRecords] = useState<PaletteItem[]>(initialRecords ?? []);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(() => loadRecent(), []);
  useEffect(() => {
    if (initialRecords) return;
    let live = true;
    loadRecordItems()
      .then((x) => live && setRecords(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [initialRecords]);
  const [labels, setLabels] = useState<Record<string, string>>(initialConvLabels ?? {});
  // 이름 없는 대화 목록이 바뀔 때만 다시 모은다(items 는 App 이 자주 새로 만든다)
  const bareKey = items
    .filter((x) => x.kind === "conv" && isBareConvTitle(x.title))
    .map((x) => x.id)
    .join(",");
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    if (initialConvLabels || !bareKey) return;
    let live = true;
    loadConvLabels(itemsRef.current)
      .then((x) => live && setLabels(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [bareKey, initialConvLabels]);
  const all = useMemo(() => [...withConvLabels(items, labels), ...records], [items, labels, records]);
  const here = typeof location === "undefined" ? "" : location.hash;
  const groups = useMemo(() => findGroups(all, q, recent, here), [all, q, recent, here]);
  const flat = groups.flatMap((g) => g.rows);
  useEffect(() => setActive(0), [q]);
  const cur = Math.min(active, Math.max(0, flat.length - 1));
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [cur]);

  const go = (it: PaletteItem) => {
    pushRecent(it.id);
    onClose();
    if (it.action) onAction(it.action);
    else if (it.href) {
      // 기록 줄: 그 날로 가서 그 줄을 가운데로(주소가 같아도 줄은 보인다). 찾기 지면은 위에서 닫혔다
      if (it.kind === "record") revealAfterNav(recordLineIds(it.id));
      location.hash = it.href;
    }
  };
  const ask = () => {
    const text = q.trim();
    onClose();
    fillLine(text);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = flat[cur];
      if (it) go(it);
      else if (q.trim()) ask();
    }
  };

  let i = -1;
  return (
    <div className="otto-find__page">
      <div className="otto-find__bar">
        <input
          className="otto-find__input"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder={t("otto.findAnything")}
          aria-label={t("otto.find")}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={flat.length ? `${listId}-${cur}` : undefined}
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" className="otto-find__close" onClick={onClose}>
          {t("otto.close")}
        </button>
      </div>
      <div className="otto-find__list" id={listId} role="listbox" ref={listRef}>
        {groups.map((g) => (
          <section key={g.label} className="otto-find__group" aria-label={g.label}>
            <p className="t-label otto-find__label">{g.label}</p>
            {g.rows.map((it) => {
              i += 1;
              const n = i;
              // 최근 줄: 오른쪽에 무엇인지(자리·렌즈·프로젝트…)를 caption 으로, 원래 끝 글(승인 기다림·시각)은 그 앞에
              const what = g.label === recentLabel() ? kindCaption(it) : "";
              return (
                <div
                  key={it.id}
                  id={`${listId}-${n}`}
                  data-i={n}
                  data-kind={it.kind}
                  role="option"
                  aria-selected={n === cur}
                  className={`otto-find__row${askHl(it.asking)}`}
                  onMouseMove={() => n !== cur && setActive(n)}
                  onClick={() => go(it)}
                >
                  <span className="otto-find__mark" aria-hidden="true">
                    {it.kind === "record" ? <GrainDot grain={it.grain ?? ""} /> : it.kind === "conv" ? <span className="otto-find__otto" /> : it.asking ? null : it.hint === "승인 기다림" || it.tone === "waiting" ? <span className="otto-find__turn" /> : null /* i18n-ignore — palette 의 옛 hint 글, tone 이 같은 뜻 */}
                  </span>
                  <span className="otto-find__text">
                    <span className="otto-find__title">{it.title}</span>
                    {it.sub && <span className="otto-find__sub">{it.sub}</span>}
                  </span>
                  {(it.hint || what || it.asking) && (
                    <span className="otto-find__hint">
                      {it.asking ? <AskMark kind={it.asking} /> : it.hint}
                      {(it.hint || it.asking) && what && <span aria-hidden="true"> · </span>}
                      {what && <span className="otto-find__what">{what}</span>}
                    </span>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        {q.trim() && flat.length === 0 && (
          <div className="otto-find__none">
            <p className="otto-find__none-text">{t("otto.notFound", { q: q.trim() })}</p>
            <button type="button" className="d-word" onClick={ask}>
              <span className="d-word__text">{t("otto.askOtto")}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
