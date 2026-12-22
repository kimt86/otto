// 찾기 — docs/design.md §5.6·§4.3. 상태 점 → 「찾기」, 넓은 화면 ⌘K. 옛 command-palette.tsx(모모 찾기 창)를 걷고 새로 짰다.
//   명조 입력 한 줄(밑줄형) + 결과 줄(OTTO 와 나눈 말 · 프로젝트 · 기록 · 세션 · 화면). 보관함은 나오지 않는다(기록은 레지스트리 앱만 모은다).
//   OTTO 와 나눈 말(O-69): 대화는 하나라 대화 목록이 없다. 친 글이 든 말을 core 에서 찾아(GET /api/otto/search) 고르면 대화가 그 말까지 거슬러 올라간다.
//   빈 글이면 최근에 간 곳. 못 찾으면 명조 한 문장 + 「OTTO 에게 묻기」(그 글을 OTTO 줄에 채움).
//   ↑↓ 고르기, Enter 가기, Esc 닫기. 결과 줄은 높이 52(누름 칸 44 이상).
import { localDay } from "@otto/shared/tz";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { recordsApi, type RecordAppInfo, type RecordData } from "../records/records-api.ts";
import { loadRecent, PALETTE_KINDS, pushRecent, recentItems, searchPalette, talkItems, type PaletteAction, type PaletteItem } from "../palette.ts";
import { api, type OttoSearchHit, type OttoSourceHit } from "../api.ts";
import { docHash, TABS, TALKS_HASH, DAY_BOOK_HASH, tabPathHash, toolHash, WORKSHOP_DRAFTS_HASH, WORKSHOP_LIST_HASH, WORKSHOP_USAGE_HASH } from "../nav.ts";
import { GrainDot } from "../design/marks.tsx";
import { fillLine } from "../shell/line-events.ts";
import { revealAfterNav } from "../shell/frame.tsx";
import { APP_LENS } from "../records/book/base-lenses.ts";
import { todayIso } from "../records/book/dates.ts";
import { t, useT } from "../i18n.ts";
import { AskMark, askHl } from "../asking.tsx";
import { docsApi } from "./docs-api.ts";
import { pagesApi, type PageHit } from "../pages/pages-api.ts";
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
  return /^\d{4}-\d\d-\d\d$/.test(date) && date !== today ? tabPathHash("records", "all", "day", date) : DAY_BOOK_HASH;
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

// ── OTTO 와 나눈 말(O-69) ─────────────────────────────

/** 찾은 말을 모으기 전 기다리는 시간(치는 동안 묻지 않게) */
export const TALK_WAIT_MS = 250;

/** 자료 종류 → 이름 낱말 */
const SOURCE_WORD: Record<string, () => string> = {
  heard: () => t("shell.sourceHeard"),
  talk: () => t("shell.sourceTalk"),
  meeting: () => t("shell.sourceMeeting"),
  diary: () => t("shell.sourceDiary"),
  memo: () => t("shell.sourceMemo"),
  reading: () => t("shell.sourceReading"),
  share: () => t("shell.sourceShare"),
  video: () => t("shell.sourceVideo"),
  notification: () => t("shell.sourceNotification"),
  chat: () => t("shell.sourceChat"),
  ledger: () => t("shell.sourceLedger"),
  workout: () => t("shell.sourceWorkout"),
  meal: () => t("shell.sourceMeal"),
  travel: () => t("shell.sourceTravel"),
  record: () => t("shell.sourceRecord"),
};
/** 자료 종류 → 이름 낱말(모르면 종류 그대로) */
export const sourceWord = (kind: string): string => SOURCE_WORD[kind]?.() ?? kind;
/** 자료 ref 의 기록 표 → 기록 앱(기록장 그 날·그 줄로). 가계부는 하루 묶음(rec_ledger:day:<날>) → 그 날 */
const REC_TABLE: Record<string, string> = { rec_diary: "diary", rec_memo: "memo", rec_reading: "reading", rec_workout: "workout", rec_meal: "meal", rec_travel: "travel" };

/**
 * 찾은 자료 → 찾기 줄(O-71, 순수). 이름 = 자료 제목, 흐린 글 = 종류 · 날짜 · 둘레 글, 누르면 원래 자리:
 * 일기·메모·독서 → 기록장 그 날의 그 줄 · 회의록 → 기록장 그 날 · 들은 대화·대화 정리 → 들은 것 그 날 ·
 * 영상 글 → 그 글 · 대화 말·공유 → 대화 시트에서 그 말 · 알림 → 갈 곳 없음(줄만).
 */
export function sourceItems(hits: OttoSourceHit[], today = todayIso()): PaletteItem[] {
  return hits.map((h) => {
    const day = /^\d{4}-\d\d-\d\d$/.test(h.at) ? h.at : Number.isFinite(Date.parse(h.at)) ? localDay(Date.parse(h.at)) : "";
    const colon = h.ref.indexOf(":");
    const table = h.ref.slice(0, colon);
    const rest = h.ref.slice(colon + 1);
    const app = REC_TABLE[table];
    const word = SOURCE_WORD[h.kind]?.() ?? h.kind;
    const item: PaletteItem = {
      id: app ? `r:${app}/${rest}` : h.kind === "ledger" ? `r:ledger/day/${rest.slice(4)}` : `src:${h.ref}`,
      kind: "source",
      title: (h.title || h.snippet).slice(0, 60),
      sub: [word, day ? shortDate(day) : "", h.snippet].filter(Boolean).join(" · "),
      ...(app && RECORD_LENS[app] ? { grain: RECORD_LENS[app].grain } : {}),
    };
    const messageId = h.kind === "chat" && table === "messages" ? rest : h.messageId;
    if (app || h.kind === "meeting" || h.kind === "ledger" || h.kind === "record") item.href = recordDayHash(day, today);
    else if (h.kind === "heard" || h.kind === "talk") item.href = day ? `${TALKS_HASH}/day/${day}` : TALKS_HASH;
    else if (h.kind === "video") {
      const [folder, ...file] = rest.split("/");
      item.href = toolHash("youtube", "p", folder ?? "", file.join("/"));
    } else if (messageId && h.threadId) item.action = { type: "message", id: messageId, threadId: h.threadId };
    return item;
  });
}

/** 글 하나로 OTTO 와 나눈 말과 자료를 모은다(GET /api/otto/search — 말 묶음 뒤에 자료 묶음). 못 읽으면 빈 목록 */
export async function loadTalkItems(
  q: string,
  now = Date.now(),
  search: (q: string) => Promise<{ hits: OttoSearchHit[]; sources?: OttoSourceHit[] }> = api.ottoSearch,
  pages: (q: string) => Promise<{ pages: PageHit[] }> = pagesApi.search,
  docs: () => Promise<{ docs: { id: string; title: string }[] }> = docsApi.list,
): Promise<PaletteItem[]> {
  const x = q.trim();
  if (!x) return [];
  const [r, p, d] = await Promise.all([search(x).catch(() => null), pages(x).catch(() => null), docs().catch(() => null)]);
  return [...talkItems(r?.hits ?? [], now), ...docItems(d?.docs ?? [], x), ...pageItems(p?.pages ?? []), ...sourceItems(r?.sources ?? [], localDay(now))];
}

/** OTTO 가 대화에서 만든 문서 → 찾기 줄(이름으로 거른다). 누르면 크게 보기 */
export const docItems = (docs: readonly { id: string; title: string }[], q: string): PaletteItem[] =>
  docs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase())).slice(0, 5).map((d) => ({ id: `d:${d.id}`, kind: "page", title: d.title, sub: t("shell.doc"), href: docHash(d.id) }));

/** 찾은 주제 쪽 → 찾기 줄(O-72, 순수). 누르면 쪽 시트 */
export function pageItems(pages: PageHit[]): PaletteItem[] {
  const word: Record<string, () => string> = {
    person: () => t("otto.pageKindPerson"),
    project: () => t("otto.pageKindProject"),
    topic: () => t("otto.pageKindTopic"),
    place: () => t("otto.pageKindPlace"),
    inbox: () => t("otto.pageKindInbox"),
  };
  return pages.map((p) => ({
    id: `pg:${p.id}`,
    kind: "page",
    title: p.title,
    sub: [word[p.kind]?.() ?? p.kind, p.summary.slice(0, 60)].filter(Boolean).join(" · "),
    hint: t("otto.pageSources", { count: p.sourceCount }),
    action: { type: "page", id: p.id },
  }));
}

// ── 최근 줄의 caption ─────────────────────────────

const TAB_HASHES = new Set(TABS.map((x) => x.hash));

/** 최근 줄 오른쪽 caption: 무엇인지(자리 · 렌즈 · 프로젝트 · 세션 · 대화 · 작업실 · 설정 · 하기) */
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
      if (h.startsWith("#/settings")) return t("otto.settings");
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

/** 결과 묶음(빈 글: 최근에 간 곳) — 순수. talk: 그 글로 찾은 OTTO 와 나눈 말(맨 앞 묶음) */
export function findGroups(items: PaletteItem[], q: string, recent: string[], here = "", talk: PaletteItem[] = []): { label: string; rows: PaletteItem[] }[] {
  if (q.trim()) {
    const hits = [...talk, ...searchPalette(items.filter((x) => x.kind !== "conv"), q)];
    return PALETTE_KINDS.map((k) => ({ label: k.label, rows: hits.filter((x) => x.kind === k.kind) })).filter((g) => g.rows.length > 0);
  }
  const r = recentItems(
    items.filter((x) => x.href !== here && x.kind !== "record" && x.kind !== "conv"),
    recent,
  );
  return [{ label: recentLabel(), rows: r }].filter((g) => g.rows.length > 0);
}

export function FindBody({
  items,
  onClose,
  onAction,
  initialRecords = null,
  initialTalk = null,
  initialQuery = "",
}: {
  items: PaletteItem[];
  onClose: () => void;
  onAction: (a: PaletteAction) => void;
  initialRecords?: PaletteItem[] | null;
  /** OTTO 와 나눈 말(시험·미리 모은 값). 없으면 칠 때마다 모은다 */
  initialTalk?: PaletteItem[] | null;
  /** 처음 글(시험) */
  initialQuery?: string;
}) {
  const t = useT();
  const [q, setQ] = useState(initialQuery);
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
  // OTTO 와 나눈 말: 치기를 잠깐 멈추면 그 글로 찾는다(늦게 온 옛 글의 답은 버린다)
  const [talk, setTalk] = useState<{ q: string; rows: PaletteItem[] }>({ q: "", rows: [] });
  useEffect(() => {
    const x = q.trim();
    if (initialTalk || !x) return;
    let live = true;
    const h = setTimeout(() => {
      void loadTalkItems(x).then((rows) => live && setTalk({ q: x, rows }));
    }, TALK_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q, initialTalk]);
  const talkRows = initialTalk ?? (talk.q === q.trim() ? talk.rows : []);
  const all = useMemo(() => [...items, ...records], [items, records]);
  const here = typeof location === "undefined" ? "" : location.hash;
  const groups = useMemo(() => findGroups(all, q, recent, here, talkRows), [all, q, recent, here, talkRows]);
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
      if (it.kind === "record" || it.id.startsWith("r:")) revealAfterNav(recordLineIds(it.id));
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
