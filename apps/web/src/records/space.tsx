// 기록 공간(U37a — 모모 nanalog/space.tsx 를 옮겨 다시 짬, docs/migration.md §3.9 「기록: 앱 목록 + 위 한 줄 입력」).
//   첫 화면 #/records: 날짜 한 줄 · 첫 문장(오늘 기록 빈 곳 — GET /api/records/gaps) · 한 줄 입력(line-input.tsx — U28) · 앱 격자(레지스트리 순서 + 보관함 + 직접 만드는 앱).
//   #/records/<앱>/…: 그 앱 화면 자리. 앱 화면이 있는 앱(U37b~U39 가 APP_SCREENS 에 더함)은 그 화면, 표가 있는 레지스트리 앱은 공통 목록 화면(GenericApp — kit·record-list·col-form 로),
//     비밀 보관함·사진·직접 만드는 앱(U39)은 레지스트리 정보 없이 제 화면(VaultScreen·PhotosScreen·CustomScreen), 화면이 아직 없는 앱만 「준비 중」 자리.
//   넓은 화면 왼쪽 목록은 RecordsList(App 의 SideNav 가 그린다 — 첫 화면에는 없다, side-nav.tsx sideNavOf).
// 모모에서 뺀 것: 나날로그 구글 연결 안내·연결 상태 줄, 모모 초안(nanalog-view.tsx — 기록 후보는 후보함 kind=record, U27·U28), 나날로그 설정(앱 배치), 유튜브 칸(영상 글은 레지스트리 앱).
// 화면 강조색은 그 앱 색(--nl-hue). 모양은 records-space.css(nls-·nlh-·nll-) + 홈 틀(heard-home.css 의 .sp·.home__*·.hband).
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentType, type CSSProperties, type LazyExoticComponent, type ReactNode } from "react";
import { AuthError } from "../api.ts";
import { RECORDS_HASH, tabPathHash } from "../nav.ts";
import { sayText, type SayPart } from "../talk-lines.ts";
import { Button } from "../ui/button.tsx";
import { Crash } from "../ui/crash.tsx";
import { Icon } from "../ui/icon.tsx";
import { Banner, Empty } from "../ui/notice.tsx";
import { toast } from "../ui/toast.tsx";
import { findApp, type RecApp } from "./apps.ts";
import { createRecord, saveChanged } from "./col-form.tsx";
import { josa } from "./delete-queue.ts";
import { Busy, errText, Fab, fullDay, PageHead, SheetActions } from "./kit.tsx";
import { LineInput } from "./line-input.tsx";
import { colsOf, initialValues, localToday, rowOf, type Row, type Values } from "./model.ts";
import { DeleteScope, SelectButton, useRecordDelete } from "./record-delete.tsx";
import { cellText, RecordList, ViewFirst } from "./record-list.tsx";
import { recordsApi, type RecordAppInfo } from "./records-api.ts";
import { loadSpace, useRecordsSpace, type SpaceState } from "./space-store.ts";
import { RECORDS_LIVE, useLiveRefresh, type DataEvent } from "../live-data.ts";
import { useRecordsLive } from "./app-flow.ts";
import "../heard-home.css";
import "./records-space.css";

/** 앱 화면 한 장이 받는 것 */
export interface AppScreenProps {
  app: RecApp;
  info: RecordAppInfo;
  /** 앱 주소 뒤 조각(#/records/memo/e/3 → ["e", "3"]) */
  path: string[];
  onError: (e: unknown) => void;
}
/** 레지스트리 정보가 없는 앱 화면(비밀 보관함·사진·직접 만드는 앱 — U39)이 받는 것 */
export interface VaultScreenProps {
  app: RecApp;
  path: string[];
  onError: (e: unknown) => void;
}
const VaultScreen = lazy(() => import("./vault/vault-app.tsx"));
const PhotosScreen = lazy(() => import("./photos/photos-app.tsx"));
const CustomScreen = lazy(() => import("./custom/custom-app.tsx"));
const CustomCreateScreen = lazy(() => import("./custom/custom-app.tsx").then((m) => ({ default: m.CustomCreate })));

/** 앱 이름 → 화면(처음 열 때 받는다 — React.lazy). 뒤 단위(U37b 가계부·일기·캘린더·메모, U38, U39)가 한 줄씩 더한다 */
export const APP_SCREENS: Record<string, LazyExoticComponent<ComponentType<AppScreenProps>>> = {
  ledger: lazy(() => import("./ledger/ledger-app.tsx")),
  diary: lazy(() => import("./diary/diary-app.tsx")),
  calendar: lazy(() => import("./calendar/calendar-app.tsx")),
  memo: lazy(() => import("./memo/memo-app.tsx")),
  workout: lazy(() => import("./workout/workout-app.tsx")),
  meal: lazy(() => import("./meal/meal-app.tsx")),
  reading: lazy(() => import("./reading/reading-app.tsx")),
  travel: lazy(() => import("./travel/travel-app.tsx")),
  videos: lazy(() => import("./videos/videos-view.tsx")),
};

/** 앱 한 줄(왼쪽 목록) */
function AppLink({ a, on }: { a: RecApp; on?: boolean }) {
  return (
    <a className={`snav__item nls-item${on ? " snav__item--on" : ""}`} href={tabPathHash("records", a.key)} aria-current={on ? "page" : undefined}>
      <span className="nls-icon" style={{ color: a.hue }} aria-hidden="true">
        <Icon name={a.icon} size={16} />
      </span>
      <span>{a.name}</span>
    </a>
  );
}

/** 넓은 화면 왼쪽 목록(SideNav 안): 기록 첫 화면 · 앱들 */
export function RecordsList({ current }: { current: string | null }) {
  const space = useRecordsSpace();
  return (
    <section className="snav__sec snav__sec--nl" aria-label="기록 앱">
      <div className={`snav__head${current === null ? " snav__head--on" : ""}`}>
        <a className="snav__title" href={RECORDS_HASH} aria-current={current === null ? "page" : undefined}>
          <Icon name="grid" size={18} />
          <span>기록</span>
        </a>
      </div>
      <div className="nls-list" role="list" aria-label="앱">
        {space.apps.map((a) => (
          <div role="listitem" key={a.key}>
            <AppLink a={a} on={current === a.key} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** 첫 문장 — 오늘 기록 빈 곳(저녁 정리와 같은 셈: daily 앱 중 오늘 기록이 없는 것). 모르면(읽는 중·못 읽음) 묻는 말 */
export function gapsSay(gaps: { label: string }[] | null): SayPart[] {
  if (!gaps) return [{ text: "오늘 무엇을 적을까요?" }];
  if (!gaps.length) return [{ text: "오늘 기록에 빈 곳이 없어요." }];
  const names = gaps.map((g) => g.label).join("·");
  return [{ text: "오늘 " }, { text: names, tone: "warn" }, { text: `${josa(names, "이", "가")} 아직 비어 있어요.` }];
}

/** 기록 첫 화면의 몸(상태 없음 — 시험이 그대로 그린다) */
export function HomeBody({ space, gaps, today, labelOf, onError = () => {} }: { space: SpaceState; gaps: { label: string }[] | null; today: string; labelOf?: (app: string) => string | undefined; onError?: (e: unknown) => void }) {
  const say = gapsSay(gaps);
  return (
    <div className="sp sp--in nlh">
      <div className="home__col">
        <p className="home__date">{fullDay(today) ?? today}</p>
        <h1 className="home__say" aria-label={sayText(say)}>
          {say.map((p, i) => (p.tone ? <em key={i} className={`home__num home__num--${p.tone}`}>{p.text}</em> : <span key={i}>{p.text}</span>))}
        </h1>
        <LineInput {...(labelOf ? { labelOf } : {})} onError={onError} />
        {space.phase === "error" && (
          <Banner tone="red" action={<Button size="sm" icon="refresh" onClick={() => void loadSpace(true, onError)}>다시 보기</Button>}>
            기록 앱 목록을 못 읽었어요 — {space.error}
          </Banner>
        )}
        {space.listError && <Banner tone="amber">{space.listError}</Banner>}

        <section className="hsec hband nlh-sec" aria-label="앱">
          <h2 className="hsec__label hband__head">앱</h2>
          <div className="nlh-apps" role="list">
            {space.apps.map((a) => (
              <div role="listitem" key={a.key}>
                <a className="nla" href={tabPathHash("records", a.key)}>
                  <span className="nla__name">
                    <span className="nla__icon" style={{ color: a.hue }} aria-hidden="true">
                      <Icon name={a.icon} size={16} />
                    </span>
                    <span>{a.name}</span>
                  </span>
                  <small>{a.desc}</small>
                </a>
              </div>
            ))}
            <div role="listitem">
              <a className="nla" href={tabPathHash("records", "custom-new")}>
                <span className="nla__name">
                  <span className="nla__icon" aria-hidden="true">
                    <Icon name="plus" size={16} />
                  </span>
                  <span>새 앱 만들기</span>
                </span>
                <small>칸을 정해 나만의 기록 앱을</small>
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

/** 기록 첫 화면의 앱 목록을 다시 읽을 이벤트 — 직접 만드는 앱이 생기거나·바뀌거나·지워짐(core records/custom.ts op app.*) */
export const homeAppsEvent = (e: DataEvent): boolean => e.type === "records.changed" && typeof e.data.op === "string" && e.data.op.startsWith("app.");

/** 첫 화면 — 오늘 기록 빈 곳을 읽어 HomeBody 를 그린다 */
function Home({ space, now, onError }: { space: SpaceState; now: number; onError: (e: unknown) => void }) {
  const today = localToday(new Date(now));
  const [gaps, setGaps] = useState<{ label: string }[] | null>(null);
  const [gapsKey, setGapsKey] = useState(0);
  useEffect(() => {
    let alive = true;
    recordsApi.gaps(today).then(
      (r) => alive && setGaps(r.gaps),
      (e: unknown) => {
        if (e instanceof AuthError) onError(e);
      },
    );
    return () => {
      alive = false;
    };
  }, [today, onError, gapsKey]);
  // 열려 있는 동안 기록이 늘면 「오늘 … 비어 있어요」를, 직접 만드는 앱이 생기거나 지워지면 앱 목록을 다시 읽는다(G3-2)
  useLiveRefresh(RECORDS_LIVE, () => {
    setGapsKey((k) => k + 1);
  });
  useLiveRefresh(["records.changed"], () => loadSpace(true, onError), { match: homeAppsEvent });
  const labelOf = useCallback((app: string) => space.apps.find((a) => a.key === app)?.name, [space.apps]);
  return (
    <>
      {/* 폰 머리(넓은 화면은 홈처럼 머리 없이 — records-space.css .nlh-head) */}
      <div className="nlh-head">
        <PageHead title="기록" icon="grid" back={null} />
      </div>
      <HomeBody space={space} gaps={gaps} today={today} labelOf={labelOf} onError={onError} />
    </>
  );
}

function NotReady({ a }: { a: RecApp }) {
  return (
    <>
      <PageHead title={a.name} icon={a.icon} />
      <div className="nls__pad">
        <Empty icon={a.icon} title={`${a.name} 화면은 준비 중이에요`}>
          {a.name} 화면은 다음 단계에서 같은 부품으로 옮겨요. 그동안은 위 한 줄 입력이나 OTTO 에게 말로 넣을 수 있어요.
        </Empty>
      </div>
    </>
  );
}

/** 목록 줄 제목 — 제목 칸(titleField) 글, 비었으면 첫 글 칸, 그것도 없으면 「<앱> 기록」 */
export function rowTitle(info: RecordAppInfo, r: Row): string {
  const cols = colsOf(info);
  const key = info.titleField ?? cols.find((c) => c.kind === "text")?.key;
  const c = cols.find((x) => x.key === key);
  return (c && cellText(c, r.values[c.key])) || `${info.label} 기록`;
}

/** 목록 줄 아래 글 — 날짜 칸(과 끝 날짜) */
export function rowSub(info: RecordAppInfo, r: Row): string {
  const cols = colsOf(info);
  const at = (k?: string) => {
    const c = k ? cols.find((x) => x.key === k) : undefined;
    return c ? cellText(c, r.values[c.key]) : null;
  };
  return [at(info.dateField), at(info.endDateField)].filter(Boolean).join(" ~ ");
}

/** 앱 화면이 아직 없는 레지스트리 앱의 공통 목록 화면 — 목록·찾기·보기·새로 쓰기·고치기(바뀐 칸만)·밀어 지우기(되돌리기) */
export function GenericApp({ app, info, onError }: AppScreenProps) {
  const cols = useMemo(() => colsOf(info), [info]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [open, setOpen] = useState<{ row: Row | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setReading(true);
    try {
      const r = await recordsApi.list(info.app, { limit: 500 });
      setRows(r.records.map((d) => rowOf(info, d)));
      setError(null);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setError(errText(e));
    } finally {
      setReading(false);
    }
  }, [info, onError]);
  useEffect(() => {
    void load();
  }, [load]);
  useRecordsLive(info.app, load);
  const del = useRecordDelete<Row>({
    noun: app.name,
    unit: "개",
    keyOf: (r) => r.id,
    commit: async (items) => {
      for (const r of items) await recordsApi.remove(info.app, r.id);
    },
    reload: load,
  });
  const save = async (v: Values) => {
    if (!open) return;
    setSaving(true);
    try {
      if (open.row) await saveChanged(info.app, open.row.id, open.row.values, v, cols);
      else await createRecord(info.app, v, cols);
      setOpen(null);
      await load();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      toast("저장하지 못했어요", { body: errText(e), tone: "error" });
    } finally {
      setSaving(false);
    }
  };
  const shown = del.shown(rows ?? []);
  return (
    <>
      <PageHead
        title={app.name}
        icon={app.icon}
        sub={rows ? `${shown.length}개` : undefined}
        actions={
          <>
            <SelectButton del={del} />
            <Button variant="primary" icon="plus" className="nlk-wide" onClick={() => setOpen({ row: null })}>
              새 기록
            </Button>
            <SheetActions onReload={load} busy={reading} />
          </>
        }
      />
      <div className="nls__pad">
        {error && <Banner tone="red">{error}</Banner>}
        {rows === null && !error ? (
          <Busy label={`${app.name} 기록을 읽는 중`} />
        ) : (
          <DeleteScope del={del}>
            <RecordList rows={shown} cols={cols} placeholder={`${app.name}에서 찾기`} title={(r) => rowTitle(info, r)} sub={(r) => rowSub(info, r)} onOpen={(r) => setOpen({ row: r })} empty={`아직 ${app.name} 기록이 없어요. + 로 새로 적거나 첫 화면 한 줄 입력을 써 보세요.`} />
          </DeleteScope>
        )}
      </div>
      <Fab label={`새 ${app.name} 기록`} onClick={() => setOpen({ row: null })} />
      {open && (
        <ViewFirst
          noun={app.name}
          cols={cols}
          row={open.row}
          initial={initialValues(info)}
          busy={saving}
          onClose={() => setOpen(null)}
          onSave={(v) => void save(v)}
          {...(open.row
            ? {
                onDelete: () => {
                  del.remove([open.row!]);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
    </>
  );
}

const CUSTOM_NEW: RecApp = { key: "custom-new", name: "새 앱 만들기", desc: "", icon: "grid", hue: "var(--accent)" };

/** 기록 탭 화면(App 의 TabScreen 이 path 를 준다) */
export function RecordsSpace({ path, now = Date.now(), onError = () => {} }: { path: string[]; now?: number; onError?: (e: unknown) => void }) {
  const space = useRecordsSpace();
  useEffect(() => {
    void loadSpace(false, onError);
  }, [onError]);
  const [key, ...rest] = path;
  const app = key ? findApp(key, space.apps) : null;
  let body: ReactNode;
  if (!key) body = <Home space={space} now={now} onError={onError} />;
  else if (key === "custom-new") body = <CustomCreateScreen app={CUSTOM_NEW} path={rest} onError={onError} />;
  else if (space.phase === "loading" && !app?.info)
    body = (
      <div className="nls__pad">
        <Busy label="기록 앱 목록을 읽는 중" />
      </div>
    );
  else if (!app)
    body = (
      <>
        <PageHead title="기록" />
        <div className="nls__pad">
          <Banner tone="amber">그런 앱이 없어요({key}) — 지워졌거나 주소가 바뀌었을 수 있어요.</Banner>
        </div>
      </>
    );
  else if (app.key === "vault") body = <VaultScreen app={app} path={rest} onError={onError} />;
  else if (app.key === "photos") body = <PhotosScreen app={app} path={rest} onError={onError} />;
  else if (app.custom) body = <CustomScreen app={app} path={rest} onError={onError} />;
  else if (app.info && APP_SCREENS[app.key]) {
    const Screen = APP_SCREENS[app.key]!;
    body = <Screen app={app} info={app.info} path={rest} onError={onError} />;
  } else if (app.info?.table) body = <GenericApp app={app} info={app.info} path={rest} onError={onError} />;
  else body = <NotReady a={app} />;
  return (
    <div className={`nls${app ? ` nls--app nls--${app.key}` : ""}`} style={app ? ({ "--nl-hue": app.hue } as CSSProperties) : undefined} data-app={app?.key}>
      <div className="nls__body">
        <Crash where={`records/${app?.custom ? "custom" : (key ?? "home")}`} home={RECORDS_HASH} resetKey={path.join("/")}>
          <Suspense
            fallback={
              <div className="nls__pad">
                <Busy label="화면을 불러오는 중" />
              </div>
            }
          >
            {body}
          </Suspense>
        </Crash>
      </div>
    </div>
  );
}
