// 탭 더하기 시트(O-77): 찾기 한 줄 · 지금 보는 화면 · 최근 · 프로젝트 · 기록 · 주제 · 문서 · 오늘·계획. 아래 「열린 탭」에서 차례 바꾸기·닫기
//   (끌기를 못 하는 폰에서도 같은 일을 하는 보이는 길).
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../design/icon.tsx";
import { Sheet } from "../design/sheet.tsx";
import { t as tr, useT } from "../i18n.ts";
import { docsApi } from "../otto/docs-api.ts";
import { pagesApi } from "../pages/pages-api.ts";
import { moveKey, RECORD_REFS, recentTargets, recordName, tabName, tabWhy, type TabItem } from "./tabs.ts";
import type { TargetKind } from "./view-target.ts";

export interface AddChoice {
  key: string;
  kind: TargetKind;
  ref: string;
  name: string;
}
export interface AddGroup {
  id: "now" | "recent" | "projects" | "records" | "pages" | "docs" | "places";
  label: string;
  items: AddChoice[];
}
/** 찾지 않을 때 묶음마다 보일 수 */
const SHOWN = 6;

const choice = (kind: TargetKind, ref: string, name: string): AddChoice => ({ key: `${kind}:${ref}`, kind, ref, name });

/** 고를 것 묶음(순수): 이미 열린 것은 빼고, 찾는 글이 있으면 이름으로 거른다 */
export function addGroups(o: {
  open: readonly string[];
  now: string | null;
  recent: readonly string[];
  projects: readonly { id: string; name: string }[];
  pages: readonly { id: number; title: string }[];
  docs: readonly { id: string; title: string }[];
  q: string;
}): AddGroup[] {
  const projects = o.projects.map((p) => choice("project", p.id, p.name));
  const records = RECORD_REFS.map((r) => choice("record", r, recordName(r)));
  const pages = o.pages.map((p) => choice("page", String(p.id), p.title));
  const docs = o.docs.map((d) => choice("doc", d.id, d.title));
  const places = [choice("today", "today", tr("shell.tabToday")), choice("plan", "plan", tr("shell.tabPlan"))];
  const by = new Map([...projects, ...records, ...pages, ...docs, ...places].map((x) => [x.key, x]));
  const q = o.q.trim().toLowerCase();
  const closed = (l: AddChoice[]) => l.filter((x) => !o.open.includes(x.key));
  const groups: AddGroup[] = q
    ? []
    : [
        { id: "now", label: tr("shell.addNow"), items: closed(o.now ? [by.get(o.now)].filter((x): x is AddChoice => !!x) : []) },
        { id: "recent", label: tr("shell.addRecent"), items: closed(o.recent.filter((k) => k !== o.now).flatMap((k) => by.get(k) ?? [])).slice(0, 4) },
      ];
  const rest: [AddGroup["id"], string, AddChoice[]][] = [
    ["projects", tr("shell.projects"), projects],
    ["records", tr("shell.myRecords"), records],
    ["pages", tr("shell.addPages"), pages],
    ["docs", tr("shell.addDocs"), docs],
    ["places", tr("shell.addPlaces"), places],
  ];
  for (const [id, label, items] of rest) {
    const left = closed(items);
    groups.push({ id, label, items: q ? left.filter((x) => x.name.toLowerCase().includes(q)) : id === "records" ? left : left.slice(0, SHOWN) });
  }
  return groups.filter((g) => g.items.length > 0);
}

export function TabAddSheet({
  open,
  tabs,
  now,
  projects,
  onAdd,
  onCloseTab,
  onOrder,
  onClose,
}: {
  open: boolean;
  tabs: TabItem[];
  /** 지금 보는 대상 열쇠 */
  now: string | null;
  projects: readonly { id: string; name: string }[];
  onAdd: (kind: TargetKind, ref: string) => void;
  onCloseTab: (key: string) => void;
  onOrder: (keys: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const [pages, setPages] = useState<{ id: number; title: string }[]>([]);
  const [docs, setDocs] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    setQ("");
    let live = true;
    pagesApi.list().then((r) => live && setPages(r.pages.filter((p) => p.kind !== "inbox")), () => {});
    docsApi.list().then((r) => live && setDocs(r.docs), () => {});
    return () => {
      live = false;
    };
  }, [open]);
  const keys = tabs.map((x) => x.key);
  const groups = useMemo(() => (open ? addGroups({ open: keys, now, recent: recentTargets(), projects, pages, docs, q }) : []), [open, keys.join("|"), now, projects, pages, docs, q]);
  return (
    <Sheet open={open} onClose={onClose} title={t("shell.tabAdd")} detent="full">
      <div className="tabadd">
        <input className="tabadd__q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("shell.addFind")} aria-label={t("shell.addFind")} />
        {groups.map((g) => (
          <section key={g.id} className="tabadd__group" aria-label={g.label}>
            <h3 className="t-label tabadd__label">{g.label}</h3>
            <ul className="tabadd__list">
              {g.items.map((x) => (
                <li key={x.key}>
                  <button type="button" className="tabadd__row" onClick={() => onAdd(x.kind, x.ref)}>
                    <span className="tabadd__name">{x.name}</span>
                    <Icon name="plus" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {q.trim() && groups.length === 0 && <p className="t-caption">{t("shell.addNone")}</p>}
        {!q.trim() && tabs.length > 0 && (
          <section className="tabadd__group" aria-label={t("shell.addOpen")}>
            <h3 className="t-label tabadd__label">{t("shell.addOpen")}</h3>
            <ul className="tabadd__list tabadd__list--open">
              {tabs.map((x, i) => {
                const name = tabName(x);
                const why = tabWhy(x);
                return (
                  <li key={x.key} className="tabadd__open">
                    <span className="tabadd__what">
                      <span className="tabadd__name">{name}</span>
                      {why && <span className="t-caption tabadd__why">{why}</span>}
                    </span>
                    <button type="button" className="tabadd__act" disabled={i === 0} aria-label={t("shell.tabForward", { name })} onClick={() => onOrder(moveKey(keys, x.key, -1))}>
                      ↑
                    </button>
                    <button type="button" className="tabadd__act" disabled={i === tabs.length - 1} aria-label={t("shell.tabBackward", { name })} onClick={() => onOrder(moveKey(keys, x.key, 1))}>
                      ↓
                    </button>
                    <button type="button" className="tabadd__act" aria-label={t("shell.tabCloseLabel", { name })} onClick={() => onCloseTab(x.key)}>
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Sheet>
  );
}
