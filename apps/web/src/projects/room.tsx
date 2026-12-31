// 프로젝트 방 — docs/design.md §5.4 「프로젝트 방」. #/workshop/projects/<id>.
// 위 → 아래: label 목표 태그(OTTO 권함은 점선 밑줄 「+ 체력 되찾기?」, 누르면 확정) → display 이름 → 「지금 상황」 인용문(O-30 — 사람 말 3~5 문장,
//   첫 문장 lead, 나머지 body, 왼쪽 2px 먹 세로선) + caption 「12월 11일 14:20 기준 · 다시 쓰기 · CURRENT.md 원문」(원문은 접힘)
//   → 띠 이름 줄(위에 붙어 따라오고, 누르면 그 띠로 뛴다) → 띠 다섯 장 「세션 · 맡긴 일 · 회의록 · 문서 · 할 일」
//   → 맨 아래 「방 손질」(목표 붙이기 · 프로젝트 수정 · 보관). 이름·폴더는 이름 아래 「수정」 시트에서도 고친다(edit-project.tsx).
// 띠 줄 = 제목 + 상태 낱말(「승인 기다림」 인주 / 「도는 중」 + 숨쉬는 점 / 「오류」 / 「끝남」 ink-3) + 마지막 한 줄(caption, mono).
// 띠 안은 받은 차례(최근 것 먼저). 「내 차례」 판단은 없다(O-30) — 상태는 세션이 실제로 있는 상태만 낱말로.
// 시키기 입력칸은 방에 따로 두지 않는다 — 데스크 OTTO 줄은 방에서도 OTTO 와의 대화이고, 「#이름 …」이라고 치면 세션으로 시킨다(O-84, shell/route-line.ts).
import { serviceShort } from "@otto/shared/agents";
import { wallClock } from "@otto/shared/tz";
import { useCallback, useContext, useEffect, useState } from "react";
import { useKeyAction, useRovingList } from "../shell/key-layer.tsx";
import type { CcHost, CcSession } from "../api.ts";
import { Button, EmptyLine, WordLink, WordLinks } from "../design/index.ts";
import { WORKSHOP_LIST_HASH } from "../nav.ts";
import { SessionsContext } from "../sessions.tsx";
import { toast } from "../ui/toast.tsx";
import { t as tt, useT } from "../i18n.ts";
import { EditProjectSheet } from "./edit-project.tsx";
import { projectsApi, type GoalBrief, type ProjectBrief, type ProjectSessionLine, type ProjectView, type SessionStart } from "./projects-api.ts";
import { docsSession, manyDevices, roomBands, taggableGoals, tagViews, type Band, type BandInput, type BandKey, type BandLine, type TagView } from "./room-model.ts";
import { agoWord } from "./workshop-list.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import { RunMark, runHl } from "../running.tsx";
import { AskMark, askHl, useAsking, type AskKind } from "../asking.tsx";
import "./workshop.css";

// ── 줄의 얼굴 ─────────────────────────────

/** unknown·busy·quiet·exited 는 터미널 줄(term/faces.tsx)에서만 온다 — 상태를 모르면 모른다고 적는다 */
export type LineState = "ask" | "running" | "done" | "idle" | "error" | "failed" | "unknown" | "busy" | "quiet" | "exited" | null;

/** 상태 낱말(사실만 — O-30) */
export const STATE_WORD: Record<Exclude<LineState, null>, string> = {
  get ask() { return tt("workshop.roomAsk"); },
  get running() { return tt("workshop.roomRunning"); },
  get done() { return tt("workshop.roomDone"); },
  get idle() { return tt("workshop.roomIdle"); },
  get error() { return tt("workshop.roomError"); },
  get failed() { return tt("workshop.roomFailed"); },
  get unknown() { return tt("terminal.stateUnknown"); },
  get busy() { return tt("terminal.stateBusy"); },
  get quiet() { return tt("terminal.stateQuiet"); },
  get exited() { return tt("terminal.stateExited"); },
};

export interface LineFace {
  id: string;
  title: string;
  href?: string;
  state: LineState;
  /** 마지막 한 줄(caption, mono) */
  last?: string;
  /** 승인·질문 카드를 기다리는 세션 줄(인주 물) */
  ask: boolean;
  /** 기다리는 카드 종류(asking.tsx) — 없으면 ask 가 참일 때 「승인」 */
  asking?: AskKind | null;
  /** 세션 줄의 서비스 표지(「Claude」·「Antigravity」 — O-58). 세션이 아닌 줄은 없다 */
  svc?: string;
  /** 세션이 도는 기기 — 폴더가 여러 기기에 있는 프로젝트에서만 */
  at?: string;
}

const SESSION_WORD: Record<string, LineState> = {
  working: "running",
  needs_attention: "ask",
  waiting_input: "idle",
  done: "done",
  ended: "done",
  error: "error",
};

/** room-model 의 흐린 글(「하는 중, 12/7」)에서 상태 낱말을 읽고 나머지를 마지막 줄로 */
function fromSub(l: BandLine): { state: LineState; rest: string } {
  const parts = (l.sub ?? "").split(", ").filter(Boolean);
  const head = parts[0] ?? "";
  // 한국어 낱말(정규식) 또는 지금 언어의 room-model 낱말 그대로
  const is = (re: RegExp, ...words: string[]) => re.test(head) || words.includes(head);
  const state: LineState = is(/하는 중|도는 중|이어지는 중/, tt("workshop.roomModelAsideRunning"), tt("workshop.roomModelWorking"), tt("workshop.roomModelLive"))
    ? "running"
    : is(/끝남|완료/, tt("workshop.roomModelAsideDone"), tt("workshop.roomModelDone"), tt("workshop.roomModelEnded"))
      ? "done"
      : is(/실패/, tt("workshop.roomModelAsideFailed"))
        ? "failed"
        : is(/오류/, tt("workshop.roomModelError"))
          ? "error"
          : null;
  const rest = (state ? parts.slice(1) : parts).join(" · ");
  return { state, rest };
}

/** 띠 줄 → 얼굴. 세션은 세션 목록(App)에서 마지막 말을 읽는다 */
export function lineFaces(key: BandKey, lines: BandLine[], o: { sessions?: ProjectSessionLine[]; live?: CcSession[]; askOf?: (s: ProjectSessionLine) => AskKind | null; devices?: boolean } = {}): LineFace[] {
  const faces = lines.map((l): LineFace => {
    if (key === "sessions") {
      const raw = (o.sessions ?? []).find((s) => l.id === `s:${s.host}/${s.sessionId}`);
      const cc = raw ? (o.live ?? []).find((s) => s.host === raw.host && s.sessionId === raw.sessionId) : undefined;
      const asking = raw && o.askOf ? o.askOf(raw) : null;
      // 보고판이 늦게 읽은 「승인 기다림」이라도 지금 기다리지 않으면 낱말을 걸지 않는다(App 목록이 더 새로움)
      const state: LineState = raw ? (o.askOf && SESSION_WORD[raw.state] === "ask" && !asking ? null : (SESSION_WORD[raw.state] ?? null)) : null;
      const last = (cc?.taskLine ?? cc?.lastMessage ?? cc?.lastPrompt ?? "").replace(/\s+/g, " ").trim();
      // 방이 이미 그 프로젝트라 「otto-ui · 」 저장소 앞머리는 뗀다 — 세션 이름만
      const title = cc ? sessionOwnTitle(cc) : l.title.replace(/^[^·]+ · /, "");
      const svc = raw || cc ? serviceShort(raw?.agent ?? cc?.agent) : undefined;
      const ask = o.askOf && raw ? !!asking : l.ask;
      return { id: l.id, title, ...(l.href ? { href: l.href } : {}), state, ...(last ? { last } : {}), ask, ...(asking ? { asking } : {}), ...(svc ? { svc } : {}), ...(o.devices && raw ? { at: raw.host } : {}) };
    }
    const { state, rest } = fromSub(l);
    return { id: l.id, title: l.title, ...(l.href ? { href: l.href } : {}), state, ...(rest ? { last: rest } : {}), ask: l.ask };
  });
  // 세션 띠: 질문·승인 카드를 기다리는 줄이 맨 위(O-47·O-68), 나머지는 받은 차례 그대로
  return key === "sessions" ? [...faces.filter((f) => f.ask), ...faces.filter((f) => !f.ask)] : faces;
}

/** 줄이 기다리는 카드 종류(없으면 null) */
export const faceAsking = (f: Pick<LineFace, "ask" | "asking">): AskKind | null => f.asking ?? (f.ask ? "approval" : null);

export function StateWord({ state }: { state: LineState }) {
  if (!state) return null;
  if (state === "running") return <RunMark className="ws-state--running" />;
  return (
    <span className={`ws-state ws-state--${state} t-label`} data-state={state}>
      {STATE_WORD[state]}
    </span>
  );
}

/** 한글이 든 둘째 줄은 사람 말(ui 글꼴 caption), 경로·명령만 mono */
const HANGUL = /[\uac00-\ud7a3]/;

/** 띠 줄 하나: 제목 + 상태 낱말, 아래 마지막 한 줄(caption mono). 승인 기다림은 인주 물. 방 띠·모든 세션 화면이 같이 쓴다 */
export function FaceLine({ f }: { f: LineFace }) {
  const asking = faceAsking(f);
  const body = (
    <>
      <span className="ws-line__top">
        <span className="ws-line__title t-body-strong">{f.title}</span>
        {f.svc && <span className="ws-line__svc svc-tag" data-svc={f.svc}>{f.svc}</span>}
        {f.at && <span className="ws-line__at t-caption">{f.at}</span>}
        {asking ? <AskMark kind={asking} className="ws-line__ask" /> : <StateWord state={f.state} />}
      </span>
      {f.last && <span className={`ws-line__last${HANGUL.test(f.last) ? " ws-line__last--words t-caption" : ""}`}>{f.last}</span>}
    </>
  );
  return (
    <li className={`ws-line${f.ask ? " ws-line--ask" : ""}${askHl(asking)}${runHl(!asking && f.state === "running")}`} data-ask={f.ask ? "1" : "0"}>
      {f.href ? (
        <a className="ws-line__in" href={f.href}>
          {body}
        </a>
      ) : (
        <span className="ws-line__in">{body}</span>
      )}
    </li>
  );
}

/** 방에서 새 세션을 띄울 곳: 켜진 기기에 있는 프로젝트 폴더 — 가장 최근 세션의 기기 먼저, 없으면 첫 폴더(폴더 없는 프로젝트면 null — 시트가 평소처럼 열린다) */
export function sessionStartOf(room: Pick<ProjectView, "repos"> & Partial<Pick<ProjectView, "sessions">>, hosts: Pick<CcHost, "name">[]): SessionStart | null {
  const up = room.repos.filter((x) => hosts.some((h) => h.name === x.host));
  const recent = (room.sessions ?? []).find((s) => up.some((x) => x.host === s.host))?.host;
  const r = up.find((x) => x.host === recent) ?? up[0];
  return r ? { host: r.host, path: r.path, places: room.repos.map((x) => ({ host: x.host, path: x.path })) } : null;
}

/** 빈 띠(읽었는데 줄이 없음 — 읽는 중·실패는 아님). 폰은 세션 띠 말고는 이런 띠와 그 목차 낱말을 숨긴다(O-47) */
export function bandEmpty(band: Pick<Band, "note">, faces: LineFace[]): boolean {
  return !faces.length && band.note !== tt("workshop.roomModelLoading") && band.note !== tt("workshop.roomModelLoadFailed");
}

function BandChapter({ band, faces, action }: { band: Band; faces: LineFace[]; action?: { label: string; onClick: () => void } }) {
  const t = useT();
  return (
    <section
      className={`ws-band ws-band--${band.key}`}
      id={`ws-band-${band.key}`}
      data-band={band.key}
      data-empty={bandEmpty(band, faces) ? "" : undefined}
      aria-labelledby={`ws-band-${band.key}-h`}
    >
      <div className="ws-band__head">
        <h2 className="t-title ws-band__title" id={`ws-band-${band.key}-h`}>
          {band.label}
        </h2>
        {(!faces.length || action) && (
          <div className="ws-band__end">
            {!faces.length && <p className="t-caption ws-band__note">{band.note ?? t("workshop.roomEmpty")}</p>}
            {action && <WordLink label={action.label} onClick={action.onClick} />}
          </div>
        )}
      </div>
      {faces.length > 0 && (
        <ul className="ws-band__lines d-plate">
          {faces.map((f) => (
            <FaceLine key={f.id} f={f} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 띠 이름 줄: 위에 붙어 따라온다. 누르면 그 띠로 뛴다. 승인을 기다리는 줄이 있는 띠는 인주 점 */
function BandIndex({ bands, faces }: { bands: Band[]; faces: Record<string, LineFace[]> }) {
  const t = useT();
  const jump = (k: BandKey) => {
    const el = document.getElementById(`ws-band-${k}`);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <nav className="ws-index" aria-label={t("workshop.roomIndex")}>
      {bands.map((b, i) => (
        <span key={b.key} className="ws-index__item" data-empty={b.key !== "sessions" && bandEmpty(b, faces[b.key] ?? []) ? "" : undefined}>
          {i > 0 && (
            <span className="ws-index__sep" aria-hidden="true">
              ·
            </span>
          )}
          <WordLink label={b.label} onClick={() => jump(b.key)} dot={(faces[b.key] ?? []).some((f) => f.ask)} />
        </span>
      ))}
    </nav>
  );
}

// ── 하는 일 ─────────────────────────────

/** 방에서 하는 일(시험이 가짜 fetch 로 부른다) */
export interface RoomActions {
  confirmTag: (goalId: string) => Promise<void>;
  dismissTag: (goalId: string) => Promise<void>;
  removeTag: (goalId: string) => Promise<void>;
  addTag: (goalId: string) => Promise<void>;
  archive: () => Promise<void>;
  unarchive: () => Promise<void>;
  /** 다른 기기의 같은 프로젝트를 이 프로젝트로 묶기 */
  join: (from: string) => Promise<void>;
}

/** 방 하는 일: API 를 부르고 다시 읽는다(실패는 onError) */
export function roomActions(room: { id: string; name: string }, o: { reload: () => void; onError: (e: unknown) => void; afterArchive?: () => void }): RoomActions {
  const run = (f: () => Promise<unknown>, done?: string) => async () => {
    try {
      await f();
      if (done) toast(done, { tone: "success", timeout: 2500 });
      o.reload();
    } catch (e) {
      o.onError(e);
    }
  };
  return {
    confirmTag: (g) => run(() => projectsApi.confirmTag(room.id, g))(),
    dismissTag: (g) => run(() => projectsApi.dismissTag(room.id, g))(),
    removeTag: (g) => run(() => projectsApi.removeGoalTag(room.id, g))(),
    addTag: (g) => run(() => projectsApi.addGoalTag(room.id, g))(),
    archive: async () => {
      try {
        await projectsApi.archive(room.id);
        toast(tt("workshop.roomArchived", { name: room.name }), { tone: "success", body: tt("workshop.roomArchivedBody"), timeout: 4000 });
        o.reload();
        o.afterArchive?.();
      } catch (e) {
        o.onError(e);
      }
    },
    unarchive: () => run(() => projectsApi.unarchive(room.id), tt("workshop.roomRestored"))(),
    join: (from) => run(() => projectsApi.join(room.id, from), tt("workshop.roomJoined"))(),
  };
}

// ── 머리 ─────────────────────────────

/** label 목표 태그: 확정은 「↑ 이번 주 · …」, OTTO 권함은 점선 밑줄 「+ … ?」(누르면 확정) + 「아니요」 */
function TagLine({ tags, act }: { tags: TagView[]; act: RoomActions }) {
  const t = useT();
  if (!tags.length) return null;
  return (
    <ul className="ws-tags" aria-label={t("workshop.roomTags")}>
      {tags.map((tag) => (
        <li key={tag.goalId} className={`ws-tag${tag.suggested ? " ws-tag--suggested" : ""}`} data-goal={tag.goalId}>
          {tag.suggested ? (
            <>
              <WordLink label={`+ ${tag.label}?`} suggested ariaLabel={t("workshop.roomSuggestAdd", { label: tag.label })} onClick={() => void act.confirmTag(tag.goalId)} />
              <WordLink label={t("workshop.roomNo")} ariaLabel={t("workshop.roomSuggestDismiss", { label: tag.label })} onClick={() => void act.dismissTag(tag.goalId)} />
            </>
          ) : (
            <span className="t-label ws-tag__on">↑ {tag.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** ms → 「12월 11일 14:20」(한국 시각) */
export function briefStamp(at: number): string {
  const d = wallClock(at);
  return tt("workshop.roomStamp", { m: d.getUTCMonth() + 1, d: d.getUTCDate(), hm: `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` });
}

/**
 * 「지금 상황」(O-30): 사람 말 3~5 문장 인용문. 첫 문장(무엇인지) lead, 나머지 body.
 * 아래 caption: 「12월 11일 14:20 기준」(사실만 모았으면 「· 사실만 모음」) · 「다시 쓰기」 · 「CURRENT.md 원문」(누르면 원문 펼침).
 */
export function BriefBlock({ brief, busy = false, onRewrite }: { brief: ProjectBrief | null; busy?: boolean; onRewrite?: () => void }) {
  const t = useT();
  const [raw, setRaw] = useState(false);
  // 폰은 첫 문장만 보이고 나머지는 「더 보기」(O-47 — 넓은 화면은 낱말을 숨겨 늘 펼침, workshop.css)
  const [open, setOpen] = useState(false);
  if (!brief || !brief.sentences.length) return null;
  const [first, ...rest] = brief.sentences;
  const writing = busy || brief.refreshing;
  return (
    <section className="ws-brief" aria-label={t("workshop.roomBrief")} data-from={brief.from} data-open={open ? "" : undefined}>
      <blockquote className="ws-quote ws-brief__quote">
        <p className="t-lead ws-quote__line">{first}</p>
        {rest.map((l, i) => (
          <p key={i} className="t-body ws-brief__line">
            {l}
          </p>
        ))}
      </blockquote>
      <p className="t-caption ws-brief__foot">
        {rest.length > 0 && (
          <span className="ws-brief__more">
            <WordLink label={open ? t("workshop.roomLess") : t("workshop.roomMore")} onClick={() => setOpen((v) => !v)} />
            <span aria-hidden="true"> · </span>
          </span>
        )}
        <span>
          {t("workshop.roomAsOf", { at: briefStamp(brief.at) })}
          {brief.from === "rule" ? t("workshop.roomFactsOnly") : ""}
        </span>
        {onRewrite && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={writing ? t("workshop.roomRewriting") : t("workshop.roomRewrite")} disabled={writing} onClick={onRewrite} />
          </>
        )}
        {brief.doc && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={t("workshop.roomSource", { name: brief.doc.name })} {...(raw ? { current: true } : {})} onClick={() => setRaw((v) => !v)} />
          </>
        )}
      </p>
      {raw && brief.doc && <pre className="ws-brief__raw">{brief.doc.text}</pre>}
    </section>
  );
}

// ── 방 손질(목표·저장소·보관) ─────────────────────────────

function Upkeep({ room, tags, goals, act, onEdit }: { room: ProjectView; tags: TagView[]; goals: GoalBrief[] | null; act: RoomActions; onEdit: () => void }) {
  const t = useT();
  const [open, setOpen] = useState<"goal" | null>(null);
  const can = goals ? taggableGoals(goals, room.goalTags) : [];
  const fixed = tags.filter((tag) => !tag.suggested);
  if (room.archivedAt)
    return (
      <footer className="ws-upkeep">
        <WordLinks items={[{ label: t("workshop.roomRestore"), onClick: () => void act.unarchive(), seal: true }]} />
      </footer>
    );
  return (
    <footer className="ws-upkeep">
      <p className="t-label ws-upkeep__label">{t("workshop.roomUpkeep")}</p>
      <WordLinks
        items={[
          { label: t("workshop.roomLinkGoal"), onClick: () => setOpen((o) => (o === "goal" ? null : "goal")), ...(open === "goal" ? { current: true } : {}) },
          { label: t("workshop.editTitle"), onClick: onEdit },
          { label: t("workshop.roomArchive"), onClick: () => void act.archive() },
        ]}
      />
      {open === "goal" && (
        <div className="ws-upkeep__open">
          {fixed.map((tag) => (
            <p key={tag.goalId} className="ws-upkeep__row">
              <span className="t-body">{tag.label}</span>
              <WordLink label={t("workshop.roomRemove")} ariaLabel={t("workshop.roomRemoveX", { x: tag.label })} onClick={() => void act.removeTag(tag.goalId)} />
            </p>
          ))}
          {can.map((g) => (
            <p key={g.id} className="ws-upkeep__row ws-upkeep__row--can">
              <span className="t-body">{g.text}</span>
              <WordLink label={t("workshop.roomLink")} ariaLabel={t("workshop.roomLinkX", { x: g.text })} onClick={() => void act.addTag(g.id)} />
            </p>
          ))}
          {!fixed.length && !can.length && <p className="t-caption ws-upkeep__none">{t("workshop.roomNoGoals")}</p>}
        </div>
      )}
    </footer>
  );
}

// ── 방 ─────────────────────────────

export interface RoomViewProps {
  room: ProjectView;
  /** 「지금 상황」(아직 못 읽었으면 null) */
  brief: ProjectBrief | null;
  /** 「다시 쓰기」 — 없으면 낱말을 안 그린다 */
  onRewrite?: () => void;
  /** 다시 쓰는 중 */
  rewriting?: boolean;
  goals: GoalBrief[] | null;
  bands: Band[];
  hosts: CcHost[];
  act: RoomActions;
  now?: number;
  /** 세션 목록(마지막 말) — 없으면 SessionsContext */
  live?: CcSession[];
  /** 세션 띠의 「+ 새 세션」(이 방 저장소로 미리 고른 새 세션 시트). 없거나 연결된 맥이 없으면 낱말을 안 그린다 */
  onNewSession?: (at: SessionStart | null) => void;
  /** 수정 시트가 저장한 뒤 · 실패 — 둘 다 있어야 시트를 그린다 */
  onSaved?: () => void;
  onError?: (e: unknown) => void;
}

/** 프로젝트 방(그리기만) */
export function ProjectRoomView({ room, brief, onRewrite, rewriting, goals, bands, hosts, act, now, live, onNewSession, onSaved, onError }: RoomViewProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const ctx = useContext(SessionsContext);
  const tags = tagViews(room.goalTags, goals);
  const faces: Record<string, LineFace[]> = {};
  const asks = useAsking();
  for (const b of bands) faces[b.key] = lineFaces(b.key, b.lines, { sessions: room.sessions, live: live ?? ctx, askOf: asks.of, devices: manyDevices(room) });
  // 머리 caption: 질문·승인 카드를 기다리는 세션 수(사실만) · 마지막 움직임
  const turns = room.sessions.filter((s) => asks.of(s)).length;
  const when = now !== undefined ? agoWord(room.lastAt, now) : "";
  // 보관한 방·연결된 맥이 없으면 새 세션 낱말을 그리지 않는다. 프로젝트 폴더가 있는 기기가 모두 꺼졌으면 낱말 대신 그 말을 적는다
  const away = !!room.repos.length && !sessionStartOf(room, hosts);
  const newSession = onNewSession && hosts.length && !room.archivedAt && !away ? { label: t("workshop.roomNewSession"), onClick: () => onNewSession(sessionStartOf(room, hosts)) } : null;
  // J/K 세션 띠 줄 · N 이 방의 새 세션(O-38)
  useRovingList(".ws-room", { items: "a.ws-line__in" });
  useKeyAction("new", newSession ? newSession.onClick : null);
  return (
    <article className="ws-room" aria-label={t("workshop.roomAria", { name: room.name })}>
      <header className="ws-room__head">
        {room.archivedAt ? <p className="t-label ws-room__eyebrow">{t("workshop.roomVault")}</p> : <TagLine tags={tags} act={act} />}
        <h1 className="t-display ws-room__name">{room.name}</h1>
        {(turns > 0 || when || !room.archivedAt) && (
          <p className="t-caption ws-room__meta">
            {turns > 0 && <span className="ws-room__turns">{t("workshop.roomTurns", { n: turns })}</span>}
            {turns > 0 && when && <span aria-hidden="true"> · </span>}
            {when && <span>{t("workshop.roomMoved", { when })}</span>}
            {!room.archivedAt && (
              <>
                {(turns > 0 || when) && <span aria-hidden="true"> · </span>}
                <WordLink label={t("workshop.editOpen")} ariaLabel={t("workshop.editTitle")} onClick={() => setEditing(true)} />
              </>
            )}
          </p>
        )}
        {(room.joinable ?? []).map((j) => (
          <p key={j.id} className="t-caption ws-room__join">
            <span>{t(j.same === "name" ? "workshop.roomJoinSame" : "workshop.roomJoinRepo", { hosts: j.hosts.join(", "), name: j.name })}</span>
            <span aria-hidden="true"> · </span>
            <WordLink label={t("workshop.roomJoin")} suggested onClick={() => void act.join(j.id)} />
          </p>
        ))}
        {away && hosts.length > 0 && !room.archivedAt && <p className="t-caption ws-room__join">{t("workshop.roomAway", { hosts: [...new Set(room.repos.map((r) => r.host))].join(", ") })}</p>}
      </header>
      {/* 「지금 상황」은 머리 밖 — 폰은 세션 띠 뒤로 내린다(O-47, workshop.css 의 order) */}
      <BriefBlock brief={brief} busy={!!rewriting} {...(onRewrite ? { onRewrite } : {})} />
      {bands.length > 0 && <BandIndex bands={bands} faces={faces} />}
      <div className="ws-room__bands">
        {bands.map((b) => (
          <BandChapter key={b.key} band={b} faces={faces[b.key] ?? []} {...(b.key === "sessions" && newSession ? { action: newSession } : {})} />
        ))}
      </div>
      <Upkeep room={room} tags={tags} goals={goals} act={act} onEdit={() => setEditing(true)} />
      {onSaved && onError && <EditProjectSheet open={editing} room={room} hosts={hosts} onClose={() => setEditing(false)} onSaved={onSaved} onError={onError} />}
    </article>
  );
}

/** 방 띠 자료 읽기(띠마다 따로 — 하나가 실패해도 다른 띠는 보인다) */
async function loadBands(room: ProjectView, set: (f: (b: Omit<BandInput, "sessions" | "now">) => Omit<BandInput, "sessions" | "now">) => void) {
  const at = docsSession(room);
  const one = <K extends "aside" | "notes" | "docs" | "todos">(k: K, p: Promise<NonNullable<BandInput[K]>>) =>
    p.then(
      (v) => set((b) => ({ ...b, [k]: v })),
      () => set((b) => ({ ...b, [k]: null })),
    );
  await Promise.all([
    one("aside", projectsApi.asideChats(room.id).then((r) => r.chats)),
    one("notes", projectsApi.notes(room.id).then((r) => r.notes)),
    one("todos", projectsApi.todos(room.id).then((r) => r.todos)),
    one("docs", at ? projectsApi.docs(at.host, at.sessionId).then((r) => ({ items: r.items, at })) : Promise.resolve({ items: [], at: null })),
  ]);
}

/** 프로젝트 방(자료 읽기 + 그리기). signal 이 오르면 다시 읽는다. 읽는 동안은 이름 자리만(글자 로딩 없음) */
export function ProjectRoom({
  id,
  now,
  hosts,
  signal,
  onReloadList,
  onError,
  onNewSession,
}: {
  id: string;
  now: number;
  hosts: CcHost[];
  signal: number;
  onReloadList: () => void;
  onError: (e: unknown) => void;
  onNewSession?: (at: SessionStart | null) => void;
}) {
  const t = useT();
  const [room, setRoom] = useState<ProjectView | null | "missing">(null);
  const [brief, setBrief] = useState<ProjectBrief | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [goals, setGoals] = useState<GoalBrief[] | null>(null);
  const [extra, setExtra] = useState<Omit<BandInput, "sessions" | "now">>({});
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => {
    setTick((n) => n + 1);
    onReloadList();
  }, [onReloadList]);
  useEffect(() => {
    let live = true;
    projectsApi
      .room(id)
      .then((r) => {
        if (!live) return;
        setRoom(r);
        void loadBands(r, (f) => live && setExtra(f));
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof Error && /404|not_found|없/.test(e.message)) setRoom("missing");
        else onError(e);
      });
    return () => {
      live = false;
    };
  }, [id, signal, tick, onError]);
  // 「지금 상황」: 받아 둔 것을 바로 그리고, 뒤에서 다시 쓰는 중이면 6초마다 다시 읽는다(여섯 번까지)
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (left: number) =>
      projectsApi.brief(id).then(
        (b) => {
          if (!live) return;
          setBrief(b);
          if (b.refreshing && left > 0) timer = setTimeout(() => void load(left - 1), 6000);
        },
        () => {},
      );
    void load(6);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, signal, tick]);
  const rewrite = useCallback(() => {
    setRewriting(true);
    projectsApi
      .rewriteBrief(id)
      .then(setBrief, onError)
      .finally(() => setRewriting(false));
  }, [id, onError]);
  useEffect(() => {
    projectsApi.goals().then(
      (r) => setGoals(r.goals),
      () => setGoals([]),
    );
  }, [signal, tick]);
  if (room === "missing")
    return (
      <div className="ws-room">
        <EmptyLine big sentence={t("workshop.roomMissing")} action={<Button onClick={() => (location.hash = WORKSHOP_LIST_HASH)}>{t("workshop.roomBack")}</Button>} />
      </div>
    );
  if (!room) return <div className="ws-room" aria-busy="true" />;
  const act = roomActions(room, { reload, onError, afterArchive: () => (location.hash = WORKSHOP_LIST_HASH) });
  return <ProjectRoomView room={room} brief={brief} onRewrite={rewrite} rewriting={rewriting} goals={goals} bands={roomBands({ sessions: room.sessions, ...extra, now })} hosts={hosts} act={act} now={now} onSaved={reload} onError={onError} {...(onNewSession ? { onNewSession } : {})} />;
}
