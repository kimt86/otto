// 일기 화면(U37b — 모모 nanalog/diary/diary-app.tsx 를 OTTO API 로 다시 짬). 주소: #/records/diary(피드) · /new(새 일기) · /e/<번호>(한 편).
// 본문은 DB 마크다운(bodyMd) — 저장은 DocEntry(doc-save.ts)가 마크다운 본문을 새 일기 POST·있던 일기 바뀐 칸만 PATCH 로 보낸다(모모는 구글 문서 3-way 병합).
// 피드: 달마다 묶음 · 찾기(제목·장소·사람·태그·본문, #태그) · 달 거르기 · 자주 쓴 태그 · 카드 미리보기. 모모의 달력·기간 칩·드라이브 전문 검색은 옮기지 않았다(open-items U37b).
import { useMemo, useState } from "react";
import { Button } from "../../ui/button.tsx";
import { Banner } from "../../ui/notice.tsx";
import { tabPathHash } from "../../nav.ts";
import { useAppDelete, useAppRows } from "../app-flow.ts";
import { DocEntry } from "../doc-entry.tsx";
import { Busy, Fab, Field, fullDay, localToday, PageHead, SearchBox, SheetActions, shortDay, TagInput } from "../kit.tsx";
import { colsOf, type Row } from "../model.ts";
import { previewLines } from "../preview.ts";
import { DeleteScope, Deletable, SelectButton } from "../record-delete.tsx";
import type { AppScreenProps } from "../space.tsx";
import { forgetDoc, useDocBlocks } from "../use-doc-blocks.ts";
import { byMonth, filterEntries, list, matchEntry, monthCounts, monthLabel, str, tokensOf, topTags, usedValues } from "./diary-model.ts";
import "./diary.css";

const go = (...parts: string[]) => {
  location.hash = tabPathHash("records", "diary", ...parts);
};
const MOODS = ["🥰", "😊", "🙂", "😌", "😐", "😔", "😢", "😣", "😡", "😴", "🤩", "🤔"];
const WEATHERS = ["☀️", "⛅", "☁️", "🌧️", "⛈️", "🌨️", "🌫️", "🌈"];
const PAGE = 20;

/** 이모지 고르기(기분·날씨) — 고른 것을 다시 누르면 빈다. 목록 밖 값이 있으면 그것도 보인다 */
export function EmojiPick({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  const all = value && !options.includes(value) ? [...options, value] : options;
  return (
    <div className="nldy-pick">
      <span className="nlk-field__label">{label}</span>
      <span className="nldy-pick__opts" role="radiogroup" aria-label={label}>
        {all.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} aria-label={o} className={`nldy-pick__opt${value === o ? " nldy-pick__opt--on" : ""}`} onClick={() => onChange(value === o ? "" : o)}>
            {o}
          </button>
        ))}
      </span>
    </div>
  );
}

export default function DiaryApp({ app, info, path, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const { rows: all, error, reading, reload } = useAppRows(info, onError);
  const del = useAppDelete(info, "일기", "편", reload);
  const rows = del.shown(all ?? []);
  const tags = useMemo(() => usedValues(rows, "tags"), [rows]);
  const people = useMemo(() => usedValues(rows, "people"), [rows]);
  /** 방금 새로 저장한 일기(그 주소로 다시 열 때 「저장했어요」) */
  const [justSaved, setJustSaved] = useState<string | null>(null);

  const close = (changed: boolean) => {
    const md = path[0] === "e" ? str(rows.find((r) => r.id === path[1]) ?? ({ values: {} } as Row), "bodyMd") : "";
    if (changed && md) forgetDoc(md);
    go();
    if (changed) void reload();
  };

  if (path[0] === "new" || path[0] === "e") {
    if (all === null && !error) return <Busy label="일기를 읽는 중" />;
    const row = path[0] === "e" ? (rows.find((r) => r.id === path[1]) ?? null) : null;
    if (path[0] === "e" && !row)
      return (
        <>
          <PageHead title="일기" back={{ label: "목록", onClick: () => go() }} />
          <div className="nls__pad">
            <Banner tone="amber" action={<Button size="sm" onClick={() => go()}>목록으로</Button>}>
              {error ?? "그 일기를 찾을 수 없어요 — 지워졌거나 주소가 바뀌었을 수 있어요."}
            </Banner>
          </div>
        </>
      );
    return (
      <DeleteScope del={del}>
        <DocEntry
          key={row?.id ?? "new"}
          app="diary"
          cols={cols}
          docKey="bodyMd"
          row={row}
          initial={() => ({ date: localToday(), title: null, mood: null, weather: null, place: null, people: [], tags: [] })}
          noun="일기"
          draftPrefix="otto-record-diary-draft"
          validate={(v) => (v.date ? [] : ["날짜를 골라 주세요"])}
          note={row && justSaved === row.id ? "저장했어요." : null}
          onSaved={(id, isNew) => {
            if (!isNew) return;
            setJustSaved(id);
            void reload().then(() => go("e", id));
          }}
          onClose={close}
          {...(row
            ? {
                onRemove: () => {
                  go();
                  del.remove([row]);
                },
              }
            : {})}
          viewMeta={(v) => {
            const title = String(v.title ?? "").trim();
            return {
              title: title || fullDay(v.date) || "일기",
              line: [title && fullDay(v.date), String(v.mood ?? ""), String(v.weather ?? ""), String(v.place ?? ""), ((v.people as string[] | null) ?? []).join(", ")],
              tags: (v.tags as string[] | null) ?? [],
            };
          }}
          renderMeta={(v, set) => (
            <>
              <input className="nlk-title-input" value={String(v.title ?? "")} placeholder="오늘의 한 줄" aria-label="제목" onChange={(e) => set("title", e.target.value)} />
              <div className="nlk-grid">
                <Field label="날짜">
                  <input type="date" value={String(v.date ?? "")} onChange={(e) => set("date", e.target.value || null)} />
                </Field>
                <Field label="장소">
                  <input value={String(v.place ?? "")} placeholder="어디서" onChange={(e) => set("place", e.target.value)} />
                </Field>
              </div>
              <EmojiPick label="기분" options={MOODS} value={String(v.mood ?? "")} onChange={(x) => set("mood", x || null)} />
              <EmojiPick label="날씨" options={WEATHERS} value={String(v.weather ?? "")} onChange={(x) => set("weather", x || null)} />
              <div className="nlk-grid">
                <Field label="사람">
                  <TagInput value={(v.people as string[] | null) ?? []} onChange={(x) => set("people", x)} suggestions={people} placeholder="함께한 사람" />
                </Field>
                <Field label="태그">
                  <TagInput value={(v.tags as string[] | null) ?? []} onChange={(x) => set("tags", x)} suggestions={tags} placeholder="러닝, 독서" />
                </Field>
              </div>
            </>
          )}
        />
      </DeleteScope>
    );
  }

  return (
    <DeleteScope del={del}>
      <PageHead
        title="일기"
        icon={app.icon}
        sub={all ? `${rows.length.toLocaleString("ko-KR")}편` : undefined}
        actions={
          <>
            {rows.length > 0 && <SelectButton del={del} />}
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => go("new")}>
              새 일기
            </Button>
            <SheetActions onReload={reload} busy={reading} />
          </>
        }
      />
      <div className="nls__pad nldy-pad">
        {error && <Banner tone="red">{error}</Banner>}
        {all === null && !error ? <Busy label="일기를 읽는 중" /> : <DiaryFeed rows={rows} />}
      </div>
      <Fab onClick={() => go("new")} label="새 일기" />
    </DeleteScope>
  );
}

/** 일기 피드 — 찾기 · 달 거르기 · 태그 · 달마다 카드(상태는 찾는 글·달·쪽뿐이라 시험이 처음 값을 줘서 그린다) */
export function DiaryFeed({ rows, q: q0 = "", month: month0 = null }: { rows: Row[]; q?: string; month?: string | null }) {
  const [q, setQ] = useState(q0);
  const [month, setMonth] = useState<string | null>(month0);
  const [limit, setLimit] = useState(PAGE);
  const shown = useMemo(() => filterEntries(rows, month, q), [rows, month, q]);
  const groups = useMemo(() => byMonth(shown.slice(0, limit)), [shown, limit]);
  const counts = useMemo(() => new Map(byMonth(shown).map(([k, rs]) => [k, rs.length] as const)), [shown]);
  const months = useMemo(() => monthCounts(rows), [rows]);
  const tagChips = topTags(rows, 14);
  const searching = !!q.trim();
  const toggleTag = (t: string) => {
    setLimit(PAGE);
    setQ(q.trim() === `#${t}` ? "" : `#${t}`);
  };
  return (
    <div className="nldy">
      <section className="nldy-feed" aria-label="일기 피드">
        <SearchBox
          value={q}
          onChange={(v) => {
            setLimit(PAGE);
            setQ(v);
          }}
          placeholder="제목·본문·태그·사람·장소로 찾기"
        />
        {months.length > 1 && (
          <div className="ui-chips nldy-periods" role="group" aria-label="달">
            <button type="button" className="ui-chip" aria-pressed={month === null} onClick={() => setMonth(null)}>
              전체
            </button>
            {months.slice(0, 12).map(([m, n]) => (
              <button key={m} type="button" className="ui-chip" aria-pressed={month === m} onClick={() => setMonth(month === m ? null : m)}>
                {monthLabel(m)} {n}
              </button>
            ))}
          </div>
        )}
        {tagChips.length > 0 && (
          <div className="nldy-tags" role="group" aria-label="자주 쓴 태그">
            {tagChips.map(([t, n]) => (
              <button key={t} type="button" className={`nldy-tag${tokensOf(q).includes(`#${t}`.toLowerCase()) ? " nldy-tag--on" : ""}`} aria-pressed={tokensOf(q).includes(`#${t}`.toLowerCase())} onClick={() => toggleTag(t)}>
                #{t} <small>{n}</small>
              </button>
            ))}
          </div>
        )}
        <p className="nldy-count" role="status">
          <b>{shown.length.toLocaleString("ko-KR")}편</b> {searching || month ? <span className="nldy-muted">{[month && monthLabel(month), searching && `“${q.trim()}”`].filter(Boolean).join(" · ")}</span> : <span className="nldy-muted">최신순</span>}
        </p>
        {shown.length === 0 && <p className="nlr-empty">{searching ? "찾는 일기가 없어요." : rows.length ? "이 달엔 일기가 없어요." : "아직 일기가 없어요 — 오늘의 한 줄부터 적어 보세요."}</p>}
        {groups.map(([k, rs]) => (
          <section key={k} className="nldy-month" aria-label={k === "날짜 없음" ? k : monthLabel(k)}>
            <h3 className="nlmm-group">
              {k === "날짜 없음" ? k : monthLabel(k)} <span>{counts.get(k)}편</span>
            </h3>
            <div className="nldy-cards">
              {rs.map((r) => (
                <Deletable key={r.id} item={r}>
                  <FeedCard row={r} inBody={searching && matchEntry(r, q) === "body"} />
                </Deletable>
              ))}
            </div>
          </section>
        ))}
        {limit < shown.length && (
          <div className="nldy-more">
            <Button onClick={() => setLimit((n) => n + PAGE)}>더 보기 ({(shown.length - limit).toLocaleString("ko-KR")}편 남음)</Button>
          </div>
        )}
      </section>
    </div>
  );
}

function FeedCard({ row, inBody }: { row: Row; inBody: boolean }) {
  const [ref, blocks] = useDocBlocks<HTMLAnchorElement>(str(row, "bodyMd") || null);
  const lines = useMemo(() => previewLines(blocks, 4), [blocks]);
  const date = str(row, "date");
  const title = str(row, "title");
  const meta = [str(row, "mood"), str(row, "weather"), str(row, "place"), list(row, "people").join(", ")].filter(Boolean).join(" · ");
  const tags = list(row, "tags");
  return (
    <a ref={ref} className="nldy-card" href={tabPathHash("records", "diary", "e", row.id)}>
      <span className="nldy-card__date">{date ? <b>{shortDay(date)}</b> : <b>날짜 없음</b>}</span>
      <span className="nldy-card__main">
        {title && <span className="nldy-card__title">{title}</span>}
        {meta && <span className="nldy-card__meta">{meta}</span>}
        {lines.length > 0 && <span className="nldy-card__text">{lines.join("\n")}</span>}
        {!title && lines.length === 0 && <span className="nldy-card__meta">빈 일기</span>}
        {inBody && <span className="nldy-card__hit">본문에서 찾았어요</span>}
        {tags.length > 0 && (
          <span className="nldy-card__tags">
            {tags.map((t) => (
              <span key={t} className="nlk-chip">
                {t}
              </span>
            ))}
          </span>
        )}
      </span>
    </a>
  );
}
