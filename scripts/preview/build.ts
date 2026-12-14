// 미리 보기 가짜 데이터(2026-12-09 사용자 「가라 데이터로 채워서 어떻게 보일지 제대로 보여줘」).
// buildPreview({ dataDir }) 가 그 폴더에 core 와 같은 방식(openDb — 마이그레이션 포함)으로 otto.db 를 새로 만들고 앱의 모든 화면이 살아 보이게 채운다.
//   - 날짜는 부른 때 기준(지난 90일 ~ 앞으로 30일, 한국 날짜). 같은 now·같은 씨앗이면 같은 데이터(난수는 씨앗 고정).
//   - 사람·회사·가게 이름은 모두 지어낸 것이다. 실제 계정·연락처·메일은 넣지 않는다. 보관함(vault)은 지어낸 열쇠(<dataDir>/preview-vault.key)로 지어낸 항목을 잠가 둔다 — core 는 미리 보기·시험 폴더에서만 이 파일을 읽는다.
//   - 스키마가 바뀌어도 덜 깨지게 검사가 있는 저장소 함수(PlanStore·TodoStore·RecordStore·WorkoutStore·CustomStore·ProjectsService·ingestHealth)를 먼저 쓰고,
//     저장소 함수가 없는 표(들은 것·OTTO 대화·알림·브리핑·돌아보기·후보·세션·맡긴 일)만 SQL 로 넣는다.
//   - 영상 글은 <dataDir>/blog 아래 md 파일(OTTO_VIDEO_BLOG_DIR 로 가리킨다), 목소리 샘플은 <dataDir>/voice(짧은 소리 파일을 만들어 둔다).
//   - 자산·잔액: 따로 표가 없다. 결제 수단(method)별 흐름(지출·수입·이체)으로 잔액 추이를 계산할 수 있게 시작 잔액을 kv preview.ledger.opening 에 둔다
//     (화면이 쓰지 않으면 무시해도 된다 — 앱 기능이 읽는 열쇠가 아님).
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../../apps/core/src/db/db.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { PhotoStore } from "../../apps/core/src/photos/store.ts";
import { PlanStore } from "../../apps/core/src/plan/store.ts";
import { ProjectsService } from "../../apps/core/src/projects/service.ts";
import { CustomStore } from "../../apps/core/src/records/custom.ts";
import { ingestHealth } from "../../apps/core/src/records/health.ts";
import { RecordRegistry } from "../../apps/core/src/records/registry.ts";
import { RecordStore } from "../../apps/core/src/records/store.ts";
import { WORKOUT_APP, WorkoutStore } from "../../apps/core/src/records/workout.ts";
import { TodoStore } from "../../apps/core/src/todos/store.ts";
import { formatKey, generateKey } from "../../apps/core/src/vault/crypto.ts";
import { VaultService } from "../../apps/core/src/vault/service.ts";
import { MemorySecrets } from "../../apps/core/src/memory-secrets.ts";
import { PREVIEW_VAULT_KEY_FILE } from "../../apps/core/src/vault/preview-key.ts";
import { demoRelay } from "./demo-relay.ts";
import { writePreviewDrafts } from "./drafts.ts";
import { DEMO_ACCOUNTS_FILE, type DemoAccountsFixture } from "../../apps/core/src/demo-accounts.ts";
import { tokenWeight } from "../../apps/core/src/cc/sub-usage.ts";
import { SCENES, scenePng } from "./photos.ts";
import { DEFAULT_TIME_ZONE, localDay, ownerTimeZone, setOwnerTimeZone, wallClock, zonedIso, zonedMs } from "../../packages/shared/src/tz.ts";
import { localizePreview } from "./en.ts";

export interface BuildOptions {
  dataDir: string;
  dbFile?: string;
  /** 기준 시각(ms). 기본 지금 */
  now?: number;
  /** 난수 씨앗 */
  seed?: number;
  /** 데이터 글의 언어. en 이면 다 만든 뒤 en.ts 사전으로 글을 영어로 바꾼다(기본 ko) */
  lang?: "ko" | "en";
  /** 주인 시간대(IANA). 날짜·시각을 이 시간대 벽시계로 만든다(기본 Asia/Seoul) */
  timeZone?: string;
  log?: (m: string) => void;
}

export interface BuildResult {
  dbPath: string;
  /** 표별 행 수(0 이 아닌 것) */
  counts: Record<string, number>;
  posts: number;
  voices: number;
  /** lang en 일 때 사전에 없어 한글이 남은 글(고칠 거리) */
  untranslated?: string[];
}

const DAY_MS = 86_400_000;
export const PREVIEW_HOST = "demo-studio";
export const GLASSES_DEVICE = "g2-demo";
/** 가짜 코드 세션 ID(relay 와 같은 UUID 모양이어야 세션 화면 API 가 받는다) */
export const DEMO_SESS = {
  otto1: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0001",
  otto2: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0002",
  otto3: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0003",
  crew1: "0d7e5c1a-6b2f-4c8e-9a11-0000000b0001",
  crew2: "0d7e5c1a-6b2f-4c8e-9a11-0000000b0002",
} as const;
export const PHONE_DEVICE = "web-phone-mic";

/** 씨앗 고정 난수(mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    chance: (p: number) => next() < p,
    round: (lo: number, hi: number, step: number) => Math.round((lo + next() * (hi - lo)) / step) * step,
    /** 겹치지 않게 뽑는 패: 다 쓸 때까지 같은 것을 다시 내지 않고, 다 쓰면 새로 섞는다.
     *  찾기에서 같은 제목이 줄줄이 되풀이되지 않게(J5-5) — 날마다 R.pick 하던 제목은 이것으로 뽑는다 */
    deck: <T>(xs: readonly T[]): (() => T) => {
      let left: T[] = [];
      return () => {
        if (!left.length) {
          left = [...xs];
          for (let i = left.length - 1; i > 0; i--) {
            const j = Math.floor(next() * (i + 1));
            [left[i], left[j]] = [left[j]!, left[i]!];
          }
        }
        return left.pop()!;
      };
    },
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const hm = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

export async function buildPreview(o: BuildOptions): Promise<BuildResult> {
  // core 저장소 함수(주·달 기간 셈 등)도 같은 시간대를 쓰게 — 끝나면 되돌린다
  const prevTz = ownerTimeZone();
  setOwnerTimeZone(o.timeZone ?? DEFAULT_TIME_ZONE);
  try {
    return await build(o);
  } finally {
    setOwnerTimeZone(prevTz);
  }
}

async function build(o: BuildOptions): Promise<BuildResult> {
  const tz = o.timeZone ?? DEFAULT_TIME_ZONE;
  const log = o.log ?? (() => {});
  const base = o.now ?? Date.now();
  const R = rng(o.seed ?? 20261209);
  fs.mkdirSync(o.dataDir, { recursive: true });
  const dbPath = path.join(o.dataDir, o.dbFile ?? "otto.db");
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) fs.rmSync(f, { force: true });
  const db = openDb(dbPath);
  const repo = new Repo(db);

  // ── 날짜 도우미(주인 시간대 날짜 — 기본 한국) ─────────────────────────────
  const todayStr = localDay(base, tz);
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  /** 오늘에서 n 날 떨어진 한국 날짜 */
  const day = (n: number) => new Date(todayMs + n * DAY_MS).toISOString().slice(0, 10);
  const atMs = (n: number, hhmm: string) => zonedMs(day(n), hhmm, tz);
  /** 오늘에서 n 날, 한국 HH:MM 의 UTC ISO */
  const at = (n: number, hhmm: string) => new Date(atMs(n, hhmm)).toISOString();
  /** 요일(0=일) */
  const dow = (n: number) => new Date(todayMs + n * DAY_MS).getUTCDay();
  const isPast = (n: number, hhmm: string) => atMs(n, hhmm) <= base;
  /** 미래면 지금으로 */
  const notAfterNow = (ms: number) => Math.min(ms, base);

  let clock = base;
  const now = () => clock;
  const registry = new RecordRegistry();
  if (!registry.get(WORKOUT_APP.app)) registry.register(WORKOUT_APP);
  const records = new RecordStore(repo, registry);
  const workouts = new WorkoutStore(repo, records);
  const plan = new PlanStore({ repo, now, records: () => records, countPosts: () => (from, to) => postDates.filter((d) => d >= from && d <= to).length });
  const todos = new TodoStore({ repo, now });
  const projects = new ProjectsService({ repo, sessions: () => [], now });
  const custom = new CustomStore(repo);

  /** 만든 시각을 기록 날에 맞춘다(목록 정렬이 자연스럽게) */
  const backdate = (table: string, id: unknown, iso: string) => db.prepare(`UPDATE ${table} SET created_at = ?, updated_at = ? WHERE id = ?`).run(iso, iso, Number(id));
  const rec = (app: string, n: number, input: Record<string, unknown>, time = "21:30") => {
    const r = records.create(app, input as never);
    backdate(registry.get(app)!.table!, r.id, new Date(notAfterNow(atMs(n, time))).toISOString());
    return Number(r.id);
  };

  // 영상 글 날짜(목표 세기·글 파일이 같이 쓴다)
  const postDates: string[] = [];

  // ── 1. 인생·올해·이번 달·이번 주 목표 ─────────────────────────────
  log("목표 사다리");
  clock = atMs(-85, "21:00");
  plan.saveLife({
    direction:
      "몸과 마음이 가벼운 사람으로 오래 일한다. 만드는 일로 하루를 채우고, 가까운 사람과 보내는 시간을 미루지 않는다. 돈은 걱정거리가 아니라 선택지가 되게.",
    areas: [
      { name: "건강", vision: "마흔에도 하프 마라톤을 웃으며 뛴다. 아프기 전에 쉰다." },
      { name: "일", vision: "내가 쓰는 도구를 내가 만든다. OTTO 가 하루를 대신 챙기는 수준까지." },
      { name: "관계", vision: "가족과 한 달에 두 번은 밥을 먹고, 친구에게 먼저 연락한다." },
      { name: "돈", vision: "생활비 6개월치 비상금, 수입의 30%는 자동으로 모은다." },
      { name: "배움", vision: "한 달에 두 권, 읽은 것은 짧게라도 글로 남긴다." },
    ],
  });
  type L = "year" | "month" | "week";
  const goalPlan: { key: string; text: string; level: L; date: string; measure: unknown; parent?: string; status?: "done" | "carried" | "dropped"; sort: number }[] = [
    { key: "yRun", text: "올해 러닝 300km 달리기", level: "year", date: todayStr, measure: { source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", period: "year", target: 300 }, sort: 1 },
    { key: "yRead", text: "책 24권 읽기", level: "year", date: todayStr, measure: { source: "reading", agg: "count", period: "year", target: 24 }, sort: 2 },
    { key: "yOtto", text: "OTTO 를 매일 쓰는 앱으로 만들기", level: "year", date: todayStr, measure: { source: "check" }, sort: 3 },
    { key: "ySave", text: "비상금 1,200만 원 모으기", level: "year", date: todayStr, measure: { source: "check" }, sort: 4 },
    { key: "yPost", text: "영상 글 60편 남기기", level: "year", date: todayStr, measure: { source: "videos", agg: "count", period: "year", target: 60 }, sort: 5 },
    { key: "pmRun", text: "지난달 러닝 70km", level: "month", date: day(-31), measure: { source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", period: "month", target: 70 }, parent: "yRun", status: "done", sort: 1 },
    { key: "pmRead", text: "지난달 책 2권", level: "month", date: day(-31), measure: { source: "reading", agg: "count", period: "month", target: 2 }, parent: "yRead", status: "carried", sort: 2 },
    { key: "pmEat", text: "외식비 40만 원 이하", level: "month", date: day(-31), measure: { source: "expense", filter: { category: "식비" }, agg: "sum", field: "amount", period: "month", target: 400000, direction: "atMost" }, parent: "ySave", sort: 3 },
    { key: "mRun", text: "이번 달 러닝 80km", level: "month", date: todayStr, measure: { source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", period: "month", target: 80 }, parent: "yRun", sort: 1 },
    { key: "mRead", text: "책 2권 끝내기", level: "month", date: todayStr, measure: { source: "reading", agg: "count", period: "month", target: 2 }, parent: "yRead", sort: 2 },
    { key: "mOtto", text: "OTTO 새 화면 미리 보기 내놓기", level: "month", date: todayStr, measure: { source: "check" }, parent: "yOtto", sort: 3 },
    { key: "mEat", text: "외식비 35만 원 이하", level: "month", date: todayStr, measure: { source: "expense", filter: { category: "식비" }, agg: "sum", field: "amount", period: "month", target: 350000, direction: "atMost" }, parent: "ySave", sort: 4 },
    { key: "pwRun", text: "러닝 3번", level: "week", date: day(-7), measure: { source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 }, parent: "mRun", status: "done", sort: 1 },
    { key: "pwDiary", text: "일기 7편", level: "week", date: day(-7), measure: { source: "diary", agg: "count", period: "week", target: 7 }, sort: 2 },
    // 지난주의 못 이룬 목표 — 돌아보기(아직 닫지 않음)에서 이어가기·줄이기·내려놓기를 실제로 고르는 장면이 살아 있게
    { key: "pwLong", text: "러닝 40km", level: "week", date: day(-7), measure: { source: "workout", filter: { kind: "run" }, agg: "sum", field: "distance", period: "week", target: 40 }, sort: 3 },
    { key: "pwBook", text: "책 한 권 끝내기", level: "week", date: day(-7), measure: { source: "reading", agg: "count", period: "week", target: 1 }, sort: 5 },
    { key: "pwSketch", text: "기록 화면 스케치 두 장", level: "week", date: day(-7), measure: { source: "check" }, sort: 4 },
    { key: "wRun", text: "러닝 3번(한 번은 10km)", level: "week", date: todayStr, measure: { source: "workout", filter: { kind: "run" }, agg: "count", period: "week", target: 3 }, parent: "mRun", sort: 1 },
    { key: "wDiary", text: "일기 5편 쓰기", level: "week", date: todayStr, measure: { source: "diary", agg: "count", period: "week", target: 5 }, sort: 2 },
    { key: "wOtto", text: "기록 화면 시안 확정", level: "week", date: todayStr, measure: { source: "check" }, parent: "mOtto", sort: 3 },
    { key: "wTodo", text: "할 일 15개 끝내기", level: "week", date: todayStr, measure: { source: "todos", agg: "count", period: "week", target: 15 }, sort: 4 },
    { key: "wMeal", text: "점심 도시락 3번", level: "week", date: todayStr, measure: { source: "meal", filter: { slot: "lunch" }, agg: "count", period: "week", target: 3 }, parent: "mEat", sort: 5 },
  ];
  // 지난주·지난달 목표의 위 목표가 이번 달·이번 주 것이면 기간이 안 겹친다 — 위 목표는 같은 기간이 겹칠 때만 잇는다
  const goals: Record<string, string> = {};
  for (const g of goalPlan) {
    clock = g.level === "year" ? atMs(-85, "09:00") : notAfterNow(zonedMs(g.date, "08:00", tz));
    let parentId: string | null = g.parent ? (goals[g.parent] ?? null) : null;
    try {
      const r = await plan.create({ text: g.text, level: g.level, date: g.date, measure: g.measure, parentId, sort: g.sort });
      goals[g.key] = r.goal.id;
    } catch {
      parentId = null;
      const r = await plan.create({ text: g.text, level: g.level, date: g.date, measure: g.measure, parentId: null, sort: g.sort });
      goals[g.key] = r.goal.id;
    }
    if (g.status) plan.update(goals[g.key]!, { status: g.status });
  }
  clock = base;

  // ── 2. 프로젝트(보고판·카드)와 코드 세션 ─────────────────────────────
  log("프로젝트");
  const projectPlan: { key: string; name: string; repo: string | null; summary: string; tags: string[]; quietDays: number; createdDays: number }[] = [
    { key: "otto", name: "OTTO 새 화면", repo: "/Users/demo/Projects/otto-ui", summary: "오늘·계획·기록 세 화면을 새 디자인 언어로 다시 짜는 중\n기록 화면 시안 두 개 중 고를 차례\n남은 일: 들은 것 화면, 움직임 다듬기", tags: ["mOtto", "wOtto"], quietDays: 0.01, createdDays: 40 },
    { key: "crew", name: "러닝 크루 홈페이지", repo: "/Users/demo/Projects/run-crew", summary: "주말 모임 신청 폼 붙임\n사진첩 칸 만드는 중", tags: ["mRun"], quietDays: 0.15, createdDays: 25 },
    { key: "move", name: "이사 준비", repo: null, summary: "3월 이사 — 집 두 곳 비교 중\n대출 서류 목록 정리함", tags: ["ySave"], quietDays: 0.6, createdDays: 30 },
    { key: "blog", name: "영상 글 블로그", repo: null, summary: "이번 주 영상 글 세 편 올림\n태그 정리 남음", tags: ["yPost"], quietDays: 1.4, createdDays: 70 },
    { key: "photo", name: "가족 사진첩", repo: null, summary: "2019~2022 사진 고르기 끝\n인화할 40장 고르는 중", tags: [], quietDays: 4, createdDays: 60 },
    { key: "report", name: "가계부 월간 리포트", repo: "/Users/demo/Projects/ledger-report", summary: "월별 지출 그래프 초안", tags: [], quietDays: 45, createdDays: 88 },
  ];
  const P: Record<string, string> = {};
  for (const p of projectPlan) {
    clock = base - p.createdDays * DAY_MS;
    const row = projects.create({ name: p.name, ...(p.repo ? { repos: [{ host: PREVIEW_HOST, path: p.repo }] } : {}), goalIds: p.tags.map((k) => goals[k]!).filter(Boolean), by: "user" });
    P[p.key] = row.id;
    db.prepare("UPDATE projects SET summary = ?, summary_at = ?, last_active_at = ? WHERE id = ?").run(
      p.summary,
      new Date(base - p.quietDays * DAY_MS).toISOString(),
      new Date(base - p.quietDays * DAY_MS).toISOString(),
      row.id,
    );
  }
  // OTTO 가 권한 태그(확인 전)
  db.prepare("INSERT OR IGNORE INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, 1, ?)").run(P.blog!, goals.yOtto!, new Date(base - 3600_000).toISOString());
  clock = base;

  // 가짜 호스트(맥) — core 가 demo-relay.json 을 보고 「연결됨」으로 붙인다. 토큰은 아무도 모르는 무작위 값의 해시
  repo.createHost(PREVIEW_HOST, randomUUID().replace(/-/g, ""));
  // 코드 세션(승인 기다림·작업 중·끝남) — relay 가 없어도 DB 에서 보인다
  const session = (o2: { id: string; cwd: string; title: string; state: string; minsAgo: number; prompt: string; message: string; taskLine: string; situation?: { asked: string; did: string; wait: string | null; next: string | null } }) => {
    const t = new Date(base - o2.minsAgo * 60_000).toISOString();
    const s = {
      host: PREVIEW_HOST,
      sessionId: o2.id,
      // 가짜 relay(core cc/demo-relay.ts)가 보낸 말을 그 세션 기록에 붙이는 열쇠 — 끝난 세션은 칸이 없다
      pane: o2.state === "done" || o2.state === "ended" ? null : o2.id,
      tabId: null,
      title: o2.title,
      cwd: o2.cwd,
      repoRoot: o2.cwd,
      state: o2.state,
      stateAt: t,
      lastPrompt: o2.prompt,
      lastPromptAt: new Date(base - (o2.minsAgo + 12) * 60_000).toISOString(),
      lastMessage: o2.message,
      lastMessageAt: t,
      lastError: null,
      viaHerdr: true,
      hooked: true,
      startedAt: new Date(base - (o2.minsAgo + 90) * 60_000).toISOString(),
      updatedAt: t,
      endedAt: o2.state === "ended" ? t : null,
    };
    db.prepare("INSERT INTO cc_sessions (host, session_id, pane, state, updated_at, data, task_line, task_line_at, situation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      PREVIEW_HOST,
      o2.id,
      s.pane,
      o2.state,
      t,
      JSON.stringify(s),
      o2.taskLine,
      t,
      o2.situation ? JSON.stringify({ ...o2.situation, from: t, at: t }) : null,
    );
  };
  session({
    id: DEMO_SESS.otto1,
    cwd: "/Users/demo/Projects/otto-ui",
    title: "기록 화면 시안",
    state: "needs_attention",
    minsAgo: 6,
    prompt: "기록 화면을 타임라인형과 카드형 두 시안으로 만들어 줘",
    message: "두 시안을 만들었어요. 어느 쪽으로 갈지 골라 주세요: ① 하루 타임라인 ② 앱별 카드 묶음",
    taskLine: "기록 화면 시안 두 개 비교 중",
    situation: { asked: "기록 화면을 두 시안으로 만들어 달라고 함", did: "타임라인형·카드형 시안을 만들고 스크린샷을 남김", wait: "시안 하나 고르기", next: null },
  });
  session({
    id: DEMO_SESS.otto2,
    cwd: "/Users/demo/Projects/otto-ui",
    title: "오늘 화면 움직임",
    state: "working",
    minsAgo: 2,
    prompt: "오늘 화면 카드가 들어올 때 움직임을 부드럽게",
    message: "카드 등장 움직임을 바꾸는 중이에요.",
    taskLine: "오늘 화면 카드 움직임 다듬는 중",
  });
  // 쉬는 세션 「main」 — 방에서 「main 에서 …」 시키기가 5초 셈(확신)으로 가는 장면
  session({
    id: DEMO_SESS.otto3,
    cwd: "/Users/demo/Projects/otto-ui",
    title: "main",
    state: "waiting_input",
    minsAgo: 25,
    prompt: "타입 검사 돌려 줘",
    message: "타입 검사를 통과했어요. 다음 일을 기다려요.",
    taskLine: "타입 검사 통과",
  });
  session({
    id: DEMO_SESS.crew1,
    cwd: "/Users/demo/Projects/run-crew",
    title: "사진첩 칸",
    state: "waiting_input",
    minsAgo: 40,
    prompt: "모임 사진첩 칸을 만들어 줘",
    message: "사진첩 칸을 붙였어요. 미리 보기 주소에서 확인해 보세요.",
    taskLine: "모임 사진첩 칸 붙임",
    situation: { asked: "모임 사진첩 칸을 만들어 달라고 함", did: "사진 격자와 올리기 단추를 붙임", wait: null, next: "사진 크기 줄이기 붙이기" },
  });
  session({
    id: DEMO_SESS.crew2,
    cwd: "/Users/demo/Projects/run-crew",
    title: "신청 폼",
    state: "done",
    minsAgo: 300,
    prompt: "주말 모임 신청 폼 만들어 줘",
    message: "신청 폼을 만들고 시험을 통과했어요.",
    taskLine: "주말 모임 신청 폼 끝",
  });

  // ── 3. 할 일(오늘·밀린 것·반복·마감 시각·끝낸 것) ─────────────────────────────
  log("할 일");
  const todo = (title: string, f: { due?: number; time?: string; repeat?: string; goal?: string; project?: string; notes?: string; remind?: string; created?: number } = {}) => {
    clock = notAfterNow(base - (f.created ?? R.int(1, 10)) * DAY_MS);
    const r = todos.create({
      title,
      ...(f.due !== undefined ? { dueDate: day(f.due) } : {}),
      ...(f.time ? { dueTime: f.time } : {}),
      ...(f.repeat ? { repeat: f.repeat } : {}),
      ...(f.goal ? { goalId: goals[f.goal] } : {}),
      ...(f.project ? { projectId: P[f.project] } : {}),
      ...(f.notes ? { notes: f.notes } : {}),
      ...(f.remind ? { remindAt: f.remind } : {}),
    });
    return r.todo.id;
  };
  // 오늘
  todo("기록 화면 시안 하나 고르기", { due: 0, time: "11:00", goal: "wOtto", project: "otto", remind: at(0, "10:30") });
  todo("치과 가기 전 보험 서류 챙기기", { due: 0, time: "14:30" });
  todo("러닝 8km (한강)", { due: 0, time: "19:30", goal: "wRun" });
  todo("관리비 이체", { due: 0, repeat: "FREQ=MONTHLY;BYMONTHDAY=" + Number(todayStr.slice(8, 10)), created: 40 });
  todo("영양제 먹기", { due: 0, repeat: "daily", created: 60 });
  todo("오늘 일기 쓰기", { due: 0, time: "23:00", repeat: "daily", goal: "wDiary", created: 30 });
  todo("이사 업체 견적 세 곳 받기", { due: 0, project: "move", notes: "포장 이사 · 3월 둘째 주 · 엘리베이터 있음" });
  // 밀린 것
  todo("크루 홈페이지 사진 크기 줄이기", { due: -1, project: "crew" });
  todo("엄마 생신 선물 고르기", { due: -2, notes: "목도리 아니면 따뜻한 실내화" });
  todo("자동차 보험 갱신 비교", { due: -4 });
  // 앞으로
  const wireTodo = todo("들은 것 화면 와이어 그리기", { due: 1, time: "10:00", project: "otto", goal: "mOtto" });
  todo("영상 글 태그 정리", { due: 1, project: "blog", goal: "yPost" });
  todo("주간 돌아보기", { due: (7 - dow(0)) % 7, time: "21:00", repeat: "FREQ=WEEKLY;BYDAY=SU", created: 50 });
  todo("집 보러 가기 (두 번째 집)", { due: 3, time: "11:00", project: "move" });
  todo("하프 마라톤 신청", { due: 5, goal: "yRun" });
  todo("사진 인화 주문", { due: 6, project: "photo" });
  todo("연말 정산 서류 모으기", { due: 12 });
  todo("스탠드업 메모 쓰기", { due: 1, repeat: "weekdays", created: 45 });
  // 날짜 없음
  todo("읽고 싶은 책 목록 정리", { goal: "yRead" });
  todo("자전거 바람 넣기");
  todo("크루 단체복 치수 묻기", { project: "crew" });
  // 끝낸 것(지난 90일 — 돌아보기·「할 일 15개」 세기 재료)
  const doneTitles = [
    "분리수거", "세탁소 맡기기", "OTTO 색 시안 정리", "보고판 카드 모양 확정", "러닝화 주문", "가계부 정리", "책 반납", "치과 예약", "크루 공지 쓰기",
    "부모님께 전화", "장보기", "이력서 갱신", "영상 글 초안 쓰기", "자동 이체 날짜 바꾸기", "노트북 백업", "화분 물 주기", "택배 반품", "주간 계획 세우기",
    "사진 백업", "카드 명세서 확인", "OTTO 아이콘 다듬기", "회의 메모 정리", "헬스장 재등록", "우유 사기",
  ];
  const goalTitles: Record<string, string[]> = {
    wRun: ["러닝화 끈 갈기", "인터벌 코스 정하기", "러닝 기록 시계 충전", "크루 러닝 사진 올리기"],
    wOtto: ["기록 화면 시안 A 다듬기", "OTTO 색 시안 정리", "기록 화면 글꼴 고르기"],
    mOtto: ["OTTO 아이콘 다듬기", "보고판 카드 모양 확정", "미리 보기 주소 정리"],
  };
  let doneCount = 0;
  for (let n = -85; n <= 0; n++) {
    const k = n >= -6 ? R.int(1, 3) : R.chance(0.6) ? R.int(0, 2) : 0;
    for (let i = 0; i < k; i++) {
      const doneAt = atMs(n, hm(R.int(9, 22), R.int(0, 59)));
      if (doneAt > base) continue;
      clock = doneAt - R.int(1, 4) * DAY_MS;
      const g = R.chance(0.25) ? R.pick(["wOtto", "wRun", "mOtto"]) : undefined;
      // 목표에 묶인 할 일은 그 목표에 맞는 일로(「러닝 3번」에 「장보기」가 닿아 보이지 않게)
      const title = g ? R.pick(goalTitles[g]!) : R.pick(doneTitles);
      const proj = g === "wRun" ? undefined : R.chance(0.3) ? R.pick(["otto", "crew", "move", "blog"]) : undefined;
      const r = todos.create({ title, dueDate: day(n), ...(proj ? { projectId: P[proj] } : {}), ...(g && goals[g] ? { goalId: goals[g] } : {}) });
      clock = doneAt;
      todos.complete(r.todo.id);
      doneCount++;
    }
  }
  clock = base;

  // ── 4. 기록 캘린더(Google 없이도 오늘 일정이 보이게) ─────────────────────────────
  log("일정");
  const cal = (n: number, title: string, f: { start?: string; end?: string; endDate?: number; place?: string; repeat?: string; note?: string } = {}) =>
    rec(
      "calendar",
      Math.min(n, 0),
      {
        title,
        date: day(n),
        ...(f.start ? { startTime: f.start } : {}),
        ...(f.end ? { endTime: f.end } : {}),
        ...(f.endDate !== undefined ? { endDate: day(f.endDate) } : {}),
        ...(f.place ? { place: f.place } : {}),
        ...(f.repeat ? { repeat: f.repeat } : {}),
        ...(f.note ? { note: f.note } : {}),
      },
      "08:00",
    );
  // 반복(주간 회의는 오늘 요일에 맞춤)
  cal(-63, "팀 주간 회의", { start: "09:30", end: "10:00", place: "회의실 3", repeat: "weekly" });
  cal(-70 + ((dow(0) + 7 - dow(-70)) % 7), "필라테스", { start: "07:10", end: "08:00", place: "동네 스튜디오", repeat: "weekly" });
  cal(-200, "엄마 생신", { repeat: "yearly", note: "전날 꽃 주문" });
  // 오늘
  cal(0, "디자인 리뷰 — 기록 화면", { start: "11:00", end: "12:00", place: "화상" });
  cal(0, "점심 — 하람이랑", { start: "12:30", end: "13:30", place: "성수동 국숫집" });
  cal(0, "치과 정기 검진", { start: "15:00", end: "15:40", place: "동네 치과" });
  cal(0, "크루 저녁 러닝", { start: "19:30", end: "21:00", place: "반포 한강공원" });
  // 앞으로
  cal(1, "OTTO 데모 녹화", { start: "16:00", end: "17:00" });
  cal(2, "도윤 결혼식", { start: "13:00", end: "15:00", place: "강남 웨딩홀" });
  cal(3, "집 보기 (두 번째 집)", { start: "11:00", end: "12:00", place: "망원동" });
  cal(5, "치과 스케일링", { start: "10:00", end: "10:30" });
  cal(8, "연말 크루 모임", { start: "19:00", end: "22:00", place: "을지로" });
  cal(13, "부산 출장", { endDate: 14, place: "부산" });
  cal(18, "하프 마라톤 대회", { start: "08:00", end: "11:00", place: "잠실" });
  cal(22, "제주 여행", { endDate: 25, place: "제주" });
  cal(28, "건강 검진", { start: "08:30", end: "11:00", place: "검진 센터" });
  // 지난
  // 지난 일정은 날마다 다른 제목으로(같은 「크루 러닝」이 찾기에 줄줄이 나오지 않게 — J5-5). 사람 이름은 지어낸 것
  const pastEvent = R.deck([
    ["점심 — 서진", "회사 근처"],
    ["점심 — 팀 사람들", "회사 앞 백반집"],
    ["점심 — 로운", "을지로"],
    ["점심 — 하람", "성수동"],
    ["크루 러닝 — 잠수교 왕복", "반포 한강공원"],
    ["크루 인터벌 — 트랙 400m", "동네 운동장"],
    ["크루 언덕 훈련", "남산 순환로"],
    ["크루 러닝 — 여의도 한 바퀴", "여의도 한강공원"],
    ["크루 회복 조깅", "서울숲"],
    ["저녁 — 가족", "본가"],
    ["아빠 생신 저녁", "본가"],
    ["누나네 집들이", "누나 집"],
    ["스터디 — 타입 시스템", "카페"],
    ["스터디 — 디자인 토큰", "카페"],
    ["스터디 — 회고", "카페"],
    ["내과 진료", "동네 의원"],
    ["정형외과 — 무릎", "동네 의원"],
    ["안과 검진", "동네 안과"],
    ["영화 — 겨울 다큐", "극장"],
    ["전시 — 종이와 빛", "미술관"],
    ["공연 — 현악 사중주", "작은 공연장"],
    ["머리 자르기", "동네 미용실"],
    ["집 보기 (첫 번째 집)", "합정동"],
    ["중고 거래 — 모니터", "역 앞"],
    ["치과 상담", "동네 치과"],
    ["세차", "주유소"],
    ["점심 — 디자인팀", "회사 근처"],
    ["저녁 — 대학 동기", "신촌"],
    ["크루 10km 기록회", "올림픽공원"],
    ["크루 새벽 조깅 — 양재천", "양재천"],
    ["필라테스 체험", "동네 스튜디오"],
    ["독서 모임 — 느린 아침의 기술", "동네 책방"],
    ["독서 모임 — 작은 집의 사계절", "동네 책방"],
    ["은행 — 대출 상담", "은행 지점"],
    ["부동산 — 전세 상담", "망원동"],
    ["엄마랑 장보기", "시장"],
    ["조카 돌잔치", "뷔페"],
    ["노트북 수리 맡기기", "서비스 센터"],
    ["사진 인화 찾기", "사진관"],
    ["친구 이사 돕기", "연남동"],
    ["회사 워크숍", "가평"],
    ["팀 저녁", "회사 근처"],
    ["요가 클래스", "동네 스튜디오"],
    ["강의 녹화", "작업실"],
  ] as const);
  for (let n = -88; n < 0; n += R.int(2, 5)) {
    const [t, pl] = pastEvent();
    cal(n, t, { start: hm(R.int(10, 20), R.pick([0, 30])), place: pl });
  }

  // ── 5. 가계부(지출·수입·이체 — 결제 수단별 잔액 추이) ─────────────────────────────
  log("가계부");
  repo.setKv("preview.ledger.opening", JSON.stringify({ asOf: day(-90), balances: { "은행 통장": 4_850_000, 현금: 120_000, 신용카드: -620_000, "적금 통장": 6_400_000, "증권 계좌": 3_150_000 } }));
  const L = (n: number, kind: "expense" | "income" | "transfer", amount: number, category: string, method: string, memo: string, time = "20:00") =>
    rec("ledger", n, { date: day(n), kind, amount, category, method, memo }, time);
  // 처음 잔액은 「기초 잔액」 이체 줄로도 적는다 — 자산 보기는 거래에서 잔액을 세므로(기초 잔액은 자본이라 계정에서 빠짐). 빚(카드)은 반대 방향
  for (const [acct, v] of Object.entries({ "은행 통장": 4_850_000, 현금: 120_000, 신용카드: -620_000, "적금 통장": 6_400_000, "증권 계좌": 3_150_000 }))
    v > 0 ? L(-90, "transfer", v, acct, "기초 잔액", "처음 잔액", "00:00") : L(-90, "transfer", -v, "기초 잔액", acct, "처음 잔액", "00:00");
  // 카드값은 지난달 카드 쓴 돈 그대로(15일) — 카드 잔액은 이번 달 쓴 만큼 갚을 것으로 남는다
  const cardByMonth = new Map<string, number>([[day(-90).slice(0, 7), 620_000]]);
  const cardL: typeof L = (n, kind, amount, category, method, memo, time) => {
    if (kind === "expense" && method === "신용카드") cardByMonth.set(day(n).slice(0, 7), (cardByMonth.get(day(n).slice(0, 7)) ?? 0) + amount);
    return L(n, kind, amount, category, method, memo, time);
  };
  const lunchIds = new Map<number, number>();
  // 드문 건강 지출은 겹치지 않게(J5-5 — 「러닝 양말」 세 줄이 찾기에 되풀이되던 것)
  const healthBuy = R.deck(["내과 진료", "러닝 양말 두 켤레", "비타민 D", "러닝 벨트", "약국 파스", "폼롤러", "인공눈물", "마사지볼", "정형외과 물리치료"]);
  for (let n = -89; n <= 0; n++) {
    const wd = dow(n);
    const weekday = wd >= 1 && wd <= 5;
    if (n === 0 && !isPast(0, "12:00")) continue;
    // 점심
    if (weekday && R.chance(0.7)) lunchIds.set(n, cardL(n, "expense", R.round(8000, 14000, 500), "식비", R.chance(0.8) ? "신용카드" : "현금", R.pick(["김치찌개", "제육덮밥", "쌀국수", "돈가스", "비빔밥", "샐러드", "칼국수"]), "12:40"));
    // 커피
    if (R.chance(0.55)) cardL(n, "expense", R.pick([4500, 5000, 5500, 6000]), "식비", "신용카드", R.pick(["아메리카노", "라테", "콜드브루"]), "09:10");
    // 교통
    if (weekday) cardL(n, "expense", R.pick([1500, 1550, 2900, 3100]), "교통", "신용카드", R.pick(["지하철", "버스", "지하철 왕복"]), "08:30");
    if (R.chance(0.12)) cardL(n, "expense", R.round(9000, 24000, 100), "교통", "신용카드", "택시", "23:10");
    // 저녁·외식
    if (!weekday && R.chance(0.6)) cardL(n, "expense", R.round(18000, 62000, 1000), "식비", "신용카드", R.pick(["가족 외식", "친구랑 저녁", "배달 치킨", "초밥"]), "19:30");
    // 생활·문화
    if (R.chance(0.18)) cardL(n, "expense", R.round(6000, 48000, 100), "생활", "신용카드", R.pick(["생활용품", "세제·휴지", "마트 장보기", "약국"]), "18:20");
    if (R.chance(0.08)) cardL(n, "expense", R.round(12000, 35000, 1000), "문화·여가", "신용카드", R.pick(["영화", "책", "전시", "음악 구독"]), "21:00");
    if (R.chance(0.05)) cardL(n, "expense", R.round(20000, 80000, 1000), "건강", "신용카드", healthBuy(), "17:00");
    const dom = Number(day(n).slice(8, 10));
    if (dom === 25) {
      L(n, "income", 4_200_000, "월급", "은행 통장", "월급", "09:00");
      L(n, "transfer", 1_000_000, "적금 통장", "은행 통장", "자동 저축", "09:05");
      L(n, "transfer", 300_000, "증권 계좌", "은행 통장", "적립식 투자", "09:06");
    }
    if (dom === 15) {
      const prev = new Date(`${day(n).slice(0, 7)}-01T00:00:00Z`);
      prev.setUTCMonth(prev.getUTCMonth() - 1);
      const owed = cardByMonth.get(prev.toISOString().slice(0, 7)) ?? 0;
      if (owed > 0) L(n, "transfer", owed, "신용카드", "은행 통장", "카드값", "10:00");
    }
    if (dom === 1) {
      cardL(n, "expense", 650_000, "주거·통신", "은행 통장", "월세", "10:00");
      cardL(n, "expense", 59_000, "주거·통신", "은행 통장", "휴대폰·인터넷", "10:01");
    }
    if (dom === 10) cardL(n, "expense", 132_000, "주거·통신", "은행 통장", "관리비", "10:00");
    if (dom === 20 && R.chance(0.7)) L(n, "income", R.round(150_000, 600_000, 10_000), "기타 수입", "은행 통장", R.pick(["영상 글 원고료", "중고 거래", "강의료"]), "15:00");
    if (R.chance(0.03)) L(n, "transfer", 50_000, "현금", "은행 통장", "현금 인출", "13:00");
  }

  // ── 6. 일기 ─────────────────────────────
  log("일기");
  // 날마다 다른 제목·글(J5-5 — 같은 「새벽 러닝」이 찾기에 세 번 넘게 나오지 않게). 뽑는 패라 다 쓰기 전에는 겹치지 않는다
  const diaryBits = [
    ["새벽 러닝", "해 뜨기 전에 한강을 8km 뛰었다. 숨이 차는 구간에서 페이스를 버틴 게 오늘 제일 잘한 일.", "🙂", "☀️", ["러닝"]],
    ["입김 나는 아침", "올겨울 들어 처음으로 장갑을 끼고 뛰었다. 6km 내내 손끝이 시렸지만 머리는 맑다.", "🙂", "☀️", ["러닝"]],
    ["처음으로 5분대 초반", "크루 사람들과 10km. 하람이 페이스를 끌어 줘서 처음으로 5분대 초반.", "🤩", "☀️", ["러닝", "크루"]],
    ["다리가 무거운 날", "인터벌 400m 여섯 번 중 넷에서 멈췄다. 어제 잠이 모자랐던 탓. 무리하지 않은 걸로 됐다.", "😐", "⛅", ["러닝"]],
    ["잠수교 왕복", "크루와 잠수교를 왕복했다. 바람이 맞은편에서 불어 돌아오는 길이 두 배로 길었다.", "🙂", "☁️", ["러닝", "크루"]],
    ["러닝화 바꿀 때", "밑창이 다 닳은 걸 이제야 봤다. 600km 넘게 같이 뛴 신발. 다음 주엔 새 걸로.", "😌", "⛅", ["러닝"]],
    ["하프까지 열여드레", "장거리 14km. 마지막 2km를 올려 봤는데 생각보다 버텼다. 대회가 조금 덜 무섭다.", "😊", "☀️", ["러닝", "하프"]],
    ["비 오는 날", "비 때문에 러닝을 쉬고 실내 자전거. 대신 일기를 길게 쓴다.", "😐", "🌧️", []],
    ["조용한 하루", "일이 크게 없어서 미뤄 둔 정리를 했다. 책상이 비니 머리도 비는 느낌.", "😌", "⛅", ["정리"]],
    ["서랍 하나", "서랍 하나만 비우자고 시작했는데 저녁이 됐다. 버린 것보다 찾은 게 더 많다.", "😌", "☁️", ["정리"]],
    ["시안 두 개", "기록 화면을 두 가지로 그려 봤다. 타임라인 쪽이 더 '나의 하루' 같다. 내일 다시 보고 정하기.", "🤔", "☁️", ["OTTO", "디자인"]],
    ["여백을 덜어 내다", "카드 사이 여백을 반으로 줄였더니 오히려 숨이 막혔다. 다시 늘리고 글자를 키웠다.", "🤔", "⛅", ["OTTO", "디자인"]],
    ["명조 한 줄", "제목만 명조로 바꿨는데 화면 전체가 차분해졌다. 글꼴 하나가 이렇게 많은 걸 한다.", "😊", "☀️", ["OTTO", "디자인"]],
    ["버그 하나에 반나절", "시간대 계산이 하루씩 밀리는 문제. 결국 한국 시각 9시간을 두 번 더하고 있었다.", "😔", "☁️", ["OTTO"]],
    ["리뷰 끝", "디자인 리뷰에서 기록 화면이 통과했다. 고칠 점 셋은 내일 아침에 바로.", "😊", "⛅", ["OTTO", "디자인"]],
    ["가족 저녁", "본가에서 저녁. 엄마가 김장 얘기를 하셨다. 다음 주말에 도와드리기로.", "🥰", "☀️", ["가족"]],
    ["김장 하는 날", "배추 마흔 포기. 허리가 아프지만 수육이 다 했다. 엄마는 내년엔 줄이자고 매년 말씀하신다.", "🥰", "☁️", ["가족"]],
    ["누나의 전화", "누나가 조카 사진을 잔뜩 보냈다. 한 달 사이에 얼굴이 또 바뀌었다.", "😊", "⛅", ["가족"]],
    ["아빠와 산책", "저녁 먹고 아빠랑 동네를 한 바퀴. 말수가 적은 분인데 오늘은 옛날 이야기를 오래 하셨다.", "🥰", "☀️", ["가족"]],
    ["피곤", "회의가 몰려서 하루가 쪼개졌다. 저녁엔 아무것도 안 하고 쉬었다.", "😔", "🌧️", []],
    ["회의 다섯 개", "아침부터 저녁까지 회의만 다섯. 정작 만든 건 하나도 없다. 내일은 오전을 비워 두자.", "😔", "☁️", []],
    ["일찍 잠", "열 시에 불을 껐다. 아무것도 안 했는데 그게 오늘 제일 잘한 선택 같다.", "😌", "🌧️", []],
    ["책 한 권 끝", "『느린 아침의 기술』을 다 읽었다. 아침 30분을 지키는 것만으로 하루 결이 바뀐다는 말이 남는다.", "😊", "⛅", ["독서"]],
    ["밑줄 세 개", "『작은 집의 사계절』 절반. 「물건은 자리가 있어야 쉰다」에 밑줄을 그었다.", "🙂", "☁️", ["독서"]],
    ["지하철 독서", "출퇴근길에만 읽었는데 사흘 만에 한 권. 휴대폰을 가방에 넣어 두는 게 비결.", "🙂", "⛅", ["독서"]],
    ["이사 고민", "두 집 중 어디로 갈지. 한 곳은 넓고, 한 곳은 한강이 가깝다. 아마 한강 쪽.", "🤔", "☁️", ["이사"]],
    ["두 번째 집", "망원동 집을 다시 봤다. 해는 덜 들지만 한강까지 걸어서 7분. 마음이 기운다.", "🤔", "⛅", ["이사"]],
    ["견적 셋", "포장 이사 견적을 세 군데서 받았다. 가장 싼 곳과 비싼 곳이 15만 원 차이.", "😐", "☁️", ["이사"]],
    ["좋은 피드백", "크루 홈페이지를 보고 다들 좋다고 했다. 만든 걸 누가 써 주는 기분은 늘 좋다.", "😊", "☀️", ["크루"]],
    ["사진첩 칸", "크루 홈페이지에 사진첩을 붙였다. 사진 크기를 줄이니 휴대폰에서도 금방 뜬다.", "🙂", "⛅", ["크루"]],
    ["단체복 치수", "단체복 치수를 받는 폼을 만들었다. 열두 명 중 아홉 명이 하루 만에 냈다.", "🙂", "☀️", ["크루"]],
    ["카페에서 오후", "새로 생긴 카페 창가에서 세 시간. 일은 반쯤, 멍은 반쯤.", "😌", "⛅", []],
    ["도시락", "처음으로 도시락을 싸 갔다. 현미밥과 두부 조림. 점심값보다 기분이 더 남는다.", "🙂", "☀️", ["식사"]],
    ["국수 한 그릇", "하람이랑 성수동 국숫집. 국물이 진해서 둘 다 말없이 먹었다.", "😊", "☁️", ["식사"]],
    ["첫눈", "퇴근길에 첫눈이 왔다. 우산 없이 천천히 걸었다.", "🥰", "🌨️", []],
    ["바람 부는 날", "바람이 세서 창문이 하루 종일 덜컹거렸다. 집에서 차를 세 잔 마셨다.", "😐", "☁️", []],
    ["늦잠", "알람을 두 번 끄고 아홉 시에 일어났다. 아침 루틴이 통째로 날아갔지만 몸은 가볍다.", "😐", "⛅", []],
    ["아침 30분", "일곱 시에 일어나 30분 동안 글만 썼다. 일주일째 지키는 중.", "🙂", "☀️", ["습관"]],
    ["스트레칭 일주일", "자기 전 스트레칭 10분을 일주일 했다. 아침에 허리가 덜 뻣뻣하다.", "🙂", "☁️", ["습관"]],
    ["가계부 정리", "한 달 카드값을 정리했다. 커피가 생각보다 많다. 다음 달엔 텀블러.", "🤔", "⛅", ["돈"]],
    ["적금 만기", "1년짜리 적금이 끝났다. 작지만 처음부터 끝까지 지킨 첫 적금.", "😊", "☀️", ["돈"]],
    ["스터디 회고", "타입 스터디 마지막 날. 다음 기수는 디자인 토큰으로 하기로 했다.", "🙂", "⛅", ["스터디"]],
    ["전시 하나", "종이와 빛을 다룬 전시. 하얀 종이 한 장에 그림자만으로 계절을 그린 방이 좋았다.", "🤩", "☁️", ["전시"]],
    ["현악 사중주", "작은 공연장에서 현악 사중주. 앙코르로 들은 느린 곡이 아직 귀에 남았다.", "🥰", "🌧️", ["공연"]],
    ["무릎 조심", "정형외과에서 무릎은 괜찮다고. 대신 엉덩이 근육을 키우라는 숙제를 받았다.", "😐", "☁️", ["몸"]],
    ["치과 다녀옴", "스케일링 예약을 잡고 왔다. 치실을 매일 쓰라는 말을 올해만 세 번째 듣는다.", "😐", "⛅", ["몸"]],
    ["머리 자름", "머리를 짧게 잘랐다. 거울 볼 때마다 낯설다.", "🙂", "☀️", []],
    ["중고 거래", "쓰지 않던 모니터를 팔았다. 사 가신 분이 아이 숙제용이라며 좋아하셨다.", "😊", "☀️", ["정리"]],
    ["밤 산책", "잠이 안 와서 열한 시에 동네를 걸었다. 편의점 불빛만 환했다.", "😌", "🌫️", []],
    ["연말 계획", "올해 남은 3주에 할 일 셋만 적었다. 하프 완주, 이사 계약, 일기 매일.", "🙂", "⛅", ["계획"]],
  ] as const;
  const diaryBit = R.deck(diaryBits);
  let diaryCount = 0;
  for (let n = -88; n <= 0; n++) {
    if (n === 0 && !isPast(0, "22:00")) continue;
    if (!(n >= -6 ? R.chance(0.75) : R.chance(0.5))) continue;
    const [title, body, mood, weather, tags] = diaryBit();
    const people = R.chance(0.3) ? [R.pick(["하람", "도윤", "서진", "엄마", "누나", "로운"])] : [];
    rec("diary", n, { date: day(n), title, bodyMd: body, mood, weather, tags: [...tags], people, place: R.pick(["집", "회사", "한강", "본가", "카페"]) }, "23:10");
    diaryCount++;
  }

  // ── 7. 식사 ─────────────────────────────
  log("식사");
  const meals = {
    breakfast: [["그릭요거트와 그래놀라", 320, 18], ["토스트와 달걀", 410, 20], ["바나나와 두유", 260, 9], ["오트밀", 300, 11]],
    lunch: [["김치찌개", 650, 28], ["제육덮밥", 780, 32], ["닭가슴살 도시락", 520, 42], ["쌀국수", 590, 25], ["비빔밥", 620, 22], ["샐러드볼", 430, 30]],
    dinner: [["연어 포케", 560, 34], ["된장찌개와 현미밥", 610, 26], ["닭갈비", 820, 45], ["파스타", 720, 24], ["두부 스테이크", 480, 31]],
    snack: [["아몬드 한 줌", 170, 6], ["프로틴 쉐이크", 150, 25], ["사과", 95, 0]],
  } as const;
  for (let n = -40; n <= 0; n++) {
    for (const slot of ["breakfast", "lunch", "dinner", "snack"] as const) {
      const time = { breakfast: "08:00", lunch: "12:40", dinner: "19:20", snack: "16:00" }[slot];
      if (!isPast(n, time)) continue;
      if (!R.chance(slot === "snack" ? 0.35 : slot === "breakfast" ? 0.6 : 0.85)) continue;
      const [food, kcal, protein] = R.pick(meals[slot] as readonly (readonly [string, number, number])[]);
      const lunchLedger = slot === "lunch" ? lunchIds.get(n) : undefined;
      rec(
        "meal",
        n,
        {
          date: day(n),
          slot,
          food,
          kcal,
          proteinG: protein,
          nutri: "estimated",
          place: slot === "lunch" ? R.pick(["회사 근처", "도시락", "구내식당"]) : "집",
          rating: R.int(3, 5),
          ...(lunchLedger ? { ledgerId: lunchLedger } : {}),
        },
        time,
      );
    }
  }

  // 「지난해 오늘」 줄(글 렌즈 대표 자리)이 보이게: 한 해·반년·석 달·한 달 전 같은 날 일기
  {
    const sameDay = (months: number) => {
      const d = new Date(`${todayStr}T00:00:00Z`);
      const dd = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - months);
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      d.setUTCDate(Math.min(dd, last));
      return Math.round((d.getTime() - todayMs) / DAY_MS);
    };
    const agoBits: [number, string, string, string, string][] = [
      [12, "첫눈", "올해 첫눈이 왔다. 출근길에 우산 없이 걸었는데 생각보다 춥지 않았다. 내년 이맘때는 무엇을 하고 있을까 적어 둔다 — 매일 조금씩 기록하는 사람.", "😌", "🌨️"],
      [6, "장마 시작", "장마가 시작됐다. 러닝 대신 집에서 스트레칭. 반년 뒤의 나에게: 아침 30분은 지키고 있니?", "😐", "🌧️"],
      [3, "가을 하늘", "하늘이 높다. 점심 먹고 한 바퀴 걸었다. 미뤄 둔 책을 다시 펴기로.", "🙂", "☀️"],
    ];
    for (const [m, title, body, mood, weather] of agoBits) {
      const n = sameDay(m);
      const has = db.prepare(`SELECT 1 FROM ${registry.get("diary")!.table} WHERE date = ?`).get(day(n));
      if (has) continue;
      rec("diary", n, { date: day(n), title, bodyMd: body, mood, weather, tags: [], people: [], place: "집" }, "23:10");
      diaryCount++;
    }
  }
  // 긴 일기 한 편(읽기 지면의 문단 나눔이 보이게 — 빈 줄로 나눈 문단 여럿)
  {
    const n = -2;
    const long = [
      "아침에 눈을 뜨니 창밖이 아직 어두웠다. 알람보다 십 분 일찍 깼고, 그 십 분을 그냥 누워서 보냈다.",
      "출근길 버스에서 어제 읽다 만 책을 폈다. 여백이 일을 한다는 문장에서 한참 멈췄다. 화면도 그렇고 하루도 그렇다.",
      "점심은 회사 앞 국숫집. 늘 먹던 것 말고 처음 보는 메뉴를 골랐는데 생각보다 좋았다. 작은 모험.",
      "오후 회의는 길었다. 결론은 짧았다. 회의록을 한 줄로 줄이는 연습을 해 보자고 마음먹었다.",
      "퇴근하고 한강까지 걸었다. 바람이 차서 금방 돌아왔지만, 걷는 동안 머리가 조용해졌다.",
      "저녁엔 내일 할 일을 세 개만 적었다. 세 개면 충분하다.",
    ].join("\n\n");
    const has = db.prepare(`SELECT id FROM ${registry.get("diary")!.table} WHERE date = ?`).get(day(n)) as { id: number } | undefined;
    if (has) records.update("diary", Number(has.id), { title: "여백이 일을 한다", bodyMd: long } as never);
    else {
      rec("diary", n, { date: day(n), title: "여백이 일을 한다", bodyMd: long, mood: "🙂", weather: "⛅", tags: ["독서"], people: [], place: "회사" }, "23:10");
      diaryCount++;
    }
  }

  // ── 8. 독서 ─────────────────────────────
  log("독서");
  const books: { title: string; author: string; status: string; started?: number; finished?: number; rating?: number; note?: string }[] = [
    { title: "느린 아침의 기술", author: "한도윤", status: "done", started: -40, finished: -12, rating: 5, note: "아침 30분이 하루 결을 바꾼다." },
    { title: "작은 도구의 힘", author: "서은재", status: "done", started: -70, finished: -45, rating: 4, note: "도구는 손에 맞아야 쓴다." },
    { title: "달리는 사람의 문장", author: "김하율", status: "done", started: -90, finished: -62, rating: 4 },
    { title: "숫자로 보는 생활비", author: "이도해", status: "done", started: -30, finished: -3, rating: 3, note: "고정비부터 줄이자." },
    // 읽는 책의 쪽수는 한 줄 평 끝 「읽은/전체쪽」(D2-5 읽은 것 렌즈 — core 에 쪽 칸이 생기면 옮긴다)
    { title: "디자인의 빈자리", author: "정무진", status: "reading", started: -9, note: "여백이 일을 한다는 말이 좋다 164/320쪽" },
    { title: "밤의 도시 산책", author: "오세린", status: "reading", started: -2, note: "48/236쪽" },
    { title: "기억하는 기계", author: "박지안", status: "want" },
    { title: "오래 일하는 몸", author: "최라온", status: "want" },
    { title: "단순한 집", author: "윤솔", status: "want" },
    { title: "한 줄 일기의 기적", author: "문가온", status: "paused", started: -50, note: "중간에 멈춤 — 다음 달에 다시" },
    { title: "모든 것의 목록", author: "강이든", status: "dropped", started: -75 },
  ];
  for (const b of books) {
    rec("reading", Math.min(b.finished ?? b.started ?? -20, 0), {
      title: b.title,
      author: b.author,
      status: b.status,
      ...(b.started !== undefined ? { started: day(b.started) } : {}),
      ...(b.finished !== undefined ? { finished: day(b.finished) } : {}),
      ...(b.rating ? { rating: b.rating } : {}),
      ...(b.note ? { note: b.note } : {}),
    });
  }
  // 올해 앞쪽에 다 읽은 책(올해 24권 목표 진척이 그럴듯하게)
  for (let i = 0; i < 14; i++) {
    const f = -95 - i * 18;
    if (day(f).slice(0, 4) !== todayStr.slice(0, 4)) break;
    rec("reading", f, { title: `${R.pick(["가벼운", "느린", "작은", "깊은", "푸른"])} ${R.pick(["생각", "습관", "여름", "도시", "숲", "문장"])}의 책 ${i + 1}`, author: R.pick(["한가람", "도해솔", "이누리", "박새봄"]), status: "done", started: day(f - 14), finished: day(f), rating: R.int(3, 5) });
  }

  // ── 9. 여행 ─────────────────────────────
  log("여행");
  rec("travel", -60, { title: "강릉 겨울 바다", startDate: day(-62), endDate: day(-60), place: "강릉", tags: ["바다", "혼자"], note: "기차 왕복", bodyMd: "새벽 바다 러닝 6km. 순두부 골목 아침. 오후엔 카페에서 책만 읽었다." });
  rec("travel", -25, { title: "가족 경주 나들이", startDate: day(-27), endDate: day(-25), place: "경주", tags: ["가족"], note: "차 렌트", bodyMd: "부모님과 대릉원 산책. 저녁엔 황리단길에서 한정식." });
  rec("travel", -5, { title: "부산 당일치기", startDate: day(-5), place: "부산", tags: ["출장"], note: "KTX" });
  rec("travel", 0, { title: "제주 연말 여행", startDate: day(22), endDate: day(25), place: "제주", tags: ["계획", "친구"], note: "항공권 끊음 · 숙소 고르는 중", bodyMd: "- 첫날: 동쪽 해안 러닝\n- 둘째 날: 오름 두 곳\n- 셋째 날: 시장·카페" });

  // ── 10. 메모 ─────────────────────────────
  log("메모");
  const memos: [string, string, string[], string, boolean][] = [
    ["OTTO 화면 원칙", "- 첫 화면은 지금 할 것 하나\n- 숫자는 크게, 설명은 작게\n- 손가락 한 번에 기록", ["OTTO"], "yellow", true],
    ["하프 마라톤 준비", "주 3회: 인터벌 · 템포 · 장거리\n대회 2주 전부터 거리 줄이기", ["러닝"], "green", true],
    ["이사 체크리스트", "- 전입 신고\n- 인터넷 이전\n- 우편 주소 바꾸기\n- 관리비 정산", ["이사"], "blue", false],
    ["선물 아이디어", "엄마: 실내화 · 누나: 향초 · 도윤 결혼: 그릇 세트", ["가족"], "purple", false],
    ["읽고 싶은 것", "기억하는 기계 / 오래 일하는 몸 / 단순한 집", ["독서"], "gray", false],
    ["영상 글 주제", "도구 만들기 · 러닝과 집중 · 기록 습관", ["블로그"], "red", false],
    ["와이파이 이름", "거실 공유기 이름은 home-5g (비밀번호는 보관함에)", ["집"], "gray", false],
    ["크루 단체복", "S 3 · M 7 · L 5 · XL 2", ["크루"], "green", false],
  ];
  memos.forEach(([title, body, tags, color, pinned], i) => rec("memo", -i * 6, { title, bodyMd: body, tags, color, pinned, date: day(-i * 6) }));

  // ── 11. 운동(워치 가져오기·손으로 적은 웨이트·몸 재기) ─────────────────────────────
  log("운동");
  const runs: Record<string, unknown>[] = [];
  // 지난주(월~일)는 화·목·토 세 번을 빼지 않는다 — 목표 「러닝 3번」을 「이룸」(done)으로 두므로 센 값도 3 이상이어야
  // 돌아보기 편지(「이뤘어요」)와 표(3/3)가 같은 말을 한다. 그 앞 주들만 15% 쉰다.
  const lastWeekStart = -((dow(0) + 6) % 7) - 7;
  // 워치 운동 이름은 코스 + 종류로 날마다 다르게(J5-5 — 「아침 러닝」 여덟 줄이 찾기에 되풀이되던 것). 코스는 공원·강변 이름만
  const courses = ["반포 한강", "잠수교", "여의도", "망원 한강", "서울숲", "양재천", "석촌호수", "불광천", "안양천", "중랑천"];
  const weekRun = R.deck(courses.flatMap((c) => ["아침 러닝", "템포 런", "인터벌", "회복 러닝"].map((k) => `${c} ${k}`)));
  const longRun = R.deck(["반포에서 잠실까지 장거리", "여의도 두 바퀴 장거리", "양재천 끝까지 장거리", "한강 북단 장거리", "망원에서 뚝섬까지 장거리", "올림픽공원 둘레 장거리", "중랑천 따라 장거리", "안양천 왕복 장거리", "서울숲 돌아오는 장거리", "남산 둘레 장거리", "석촌호수 열 바퀴", "잠수교 건너 장거리", "불광천 따라 장거리"]);
  for (let n = -89; n <= 0; n++) {
    const wd = dow(n);
    const planned = wd === 2 || wd === 4 || wd === 6 || (wd === 0 && R.chance(0.4));
    if (!planned || (n < lastWeekStart && !R.chance(0.85))) continue;
    const start = wd === 6 ? "07:30" : "06:40";
    if (!isPast(n, start)) continue;
    const km = wd === 6 ? R.round(10, 16, 0.1) : R.round(5, 8.5, 0.1);
    const paceS = Math.round(R.round(318, 372, 1) - (n + 90) * 0.12);
    const dur = Math.round(km * paceS);
    const indoor = R.chance(0.15);
    runs.push({
      id: `demo-run-${day(n)}`,
      type: indoor ? "Indoor Run" : "Outdoor Run",
      title: indoor ? `트레드밀 ${km.toFixed(1)}km` : wd === 6 ? longRun() : weekRun(),
      start: zonedIso(day(n), start, tz),
      durationS: dur,
      distanceKm: km,
      energyKcal: Math.round(km * 68),
      avgHr: R.int(142, 162),
      cadence: R.int(168, 182),
    });
  }
  const ing = ingestHealth(records, repo, { source: "health", workouts: runs });
  db.prepare("UPDATE rec_workout SET created_at = date || 'T00:00:00.000Z', updated_at = date || 'T00:00:00.000Z' WHERE source = 'health'").run();
  // 웨이트(손으로 + 세트)
  let weightCount = 0;
  for (let n = -88; n <= 0; n++) {
    const wd = dow(n);
    if (!(wd === 1 || wd === 5) || !R.chance(0.8) || !isPast(n, "19:00")) continue;
    const upper = wd === 1;
    const w = workouts.create(
      { date: day(n), kind: "weight", title: upper ? "상체" : "하체", startTime: "19:00", durationS: R.int(45, 70) * 60, tags: [upper ? "상체" : "하체"] },
      {
        sets: upper
          ? [
              { exercise: "벤치 프레스", weightKg: 50 + Math.floor((n + 90) / 20) * 2.5, reps: 8 },
              { exercise: "벤치 프레스", weightKg: 50 + Math.floor((n + 90) / 20) * 2.5, reps: 8 },
              { exercise: "랫 풀다운", weightKg: 45, reps: 10 },
              { exercise: "덤벨 숄더 프레스", weightKg: 14, reps: 10 },
            ]
          : [
              { exercise: "스쿼트", weightKg: 70 + Math.floor((n + 90) / 20) * 5, reps: 6 },
              { exercise: "스쿼트", weightKg: 70 + Math.floor((n + 90) / 20) * 5, reps: 6 },
              { exercise: "루마니안 데드리프트", weightKg: 60, reps: 8 },
              { exercise: "런지", weightKg: 12, reps: 12 },
            ],
      },
    );
    backdate("rec_workout", w.id, at(n, "20:10"));
    weightCount++;
  }
  // 몸(2주마다 — 추이)
  for (let n = -84, i = 0; n <= 0; n += 14, i++) {
    rec("workout", n, { date: day(n), kind: "body", title: "체성분", weightKg: Math.round((74.8 - i * 0.35 + R.next() * 0.3) * 10) / 10, fatPct: Math.round((21.5 - i * 0.4) * 10) / 10, muscleKg: Math.round((33.1 + i * 0.12) * 10) / 10, device: "인바디 H30" }, "07:00");
  }

  // ── 12. 직접 만든 앱 ─────────────────────────────
  log("직접 만든 앱");
  const water = custom.createApp({
    name: "물 마시기",
    spec: {
      format: 1,
      cols: [
        { key: "date", header: "날짜", kind: "date", required: true },
        { key: "time", header: "시각", kind: "time" },
        { key: "amount", header: "양", kind: "number", unit: "ml" },
        { key: "kind", header: "종류", kind: "select", options: ["물", "차", "탄산수"] },
      ],
      date: "date",
      record: { title: "{kind} {amount}ml", sub: "{time}" },
      icon: "droplet",
      hue: 200,
      desc: "하루 2L 채우기",
    },
  });
  for (let n = -20; n <= 0; n++) {
    for (const t of ["08:30", "10:30", "13:00", "15:30", "18:00", "21:00"]) {
      if (!isPast(n, t) || !R.chance(0.75)) continue;
      const r = custom.createRow(water.id, { date: day(n), time: t, amount: R.pick([250, 300, 350, 500]), kind: R.pick(["물", "물", "물", "차", "탄산수"]) });
      backdate("custom_rows", r.id, at(n, t));
    }
  }
  const mood = custom.createApp({
    name: "컨디션",
    spec: {
      format: 1,
      cols: [
        { key: "date", header: "날짜", kind: "date", required: true },
        { key: "sleep", header: "잠", kind: "number", unit: "시간" },
        { key: "energy", header: "기운", kind: "rating", max: 5 },
        { key: "focus", header: "집중", kind: "rating", max: 5 },
        { key: "note", header: "한 줄", kind: "text" },
      ],
      date: "date",
      record: { title: "기운 {energy} · 집중 {focus}", sub: "잠 {sleep}시간" },
      icon: "battery",
      hue: 140,
    },
  });
  for (let n = -30; n <= 0; n++) {
    if (n === 0 && !isPast(0, "09:00")) continue;
    if (!R.chance(0.8)) continue;
    const r = custom.createRow(mood.id, { date: day(n), sleep: R.round(5.5, 8, 0.5), energy: R.int(2, 5), focus: R.int(2, 5), ...(R.chance(0.3) ? { note: R.pick(["개운함", "오후에 졸림", "러닝 덕에 맑음", "회의가 많았다"]) } : {}) });
    backdate("custom_rows", r.id, at(n, "09:00"));
  }

  // ── 12b. 사진(D2-5 사진 렌즈 — 색 띠로 그린 가짜 PNG, 실제 사진 아님) ─────────────────────────────
  log("사진");
  const photos = new PhotoStore({ repo, dataDir: o.dataDir });
  fs.rmSync(path.join(o.dataDir, "photos"), { recursive: true, force: true });
  let shot = 0;
  for (const [n, k] of [[0, 2], [-1, 3], [-3, 1], [-5, 4], [-6, 2], [-9, 1], [-12, 3], [-16, 2], [-20, 1], [-25, 3], [-27, 2], [-34, 2]] as const) {
    for (let i = 0; i < k; i++) {
      const t = `${String(9 + ((shot * 5) % 11)).padStart(2, "0")}:${String((shot * 17) % 60).padStart(2, "0")}`;
      if (!isPast(n, t)) continue;
      const scene = SCENES[shot % SCENES.length]!;
      photos.add({ bytes: scenePng(scene, 1000 + shot), takenAt: at(n, t), ...(i === 0 && scene.caption ? { caption: scene.caption } : {}) });
      shot++;
    }
  }

  // ── 13. 영상 글(글 폴더 md) ─────────────────────────────
  log("영상 글");
  const blogDir = path.join(o.dataDir, "blog");
  fs.rmSync(blogDir, { recursive: true, force: true });
  const channels = ["만드는사람", "러닝랩", "생활의숫자"];
  const postTopics = [
    ["작은 도구를 직접 만드는 이유", "남이 만든 앱에 나를 맞추지 않고, 내 하루에 맞는 도구를 만든다."],
    ["달리기와 집중의 관계", "가벼운 유산소가 오후 집중을 어떻게 바꾸는지."],
    ["고정비부터 줄이는 가계부", "변동비보다 고정비를 먼저 보는 습관."],
    ["기록을 오래 하는 사람들의 공통점", "적는 데 드는 힘이 작을수록 오래 간다."],
    ["인터벌 훈련 처음 하는 법", "400m 여섯 번으로 시작하기."],
    ["화면 하나에 하나만", "첫 화면이 한 가지 일만 할 때 생기는 일."],
    ["아침 30분 지키기", "아침을 지키면 저녁이 편하다."],
    ["돈 걱정을 줄이는 숫자 세 개", "비상금 개월 수 · 저축률 · 고정비 비율."],
    ["손으로 쓰는 계획표가 남는 이유", "적는 손이 기억을 붙잡는다."],
    ["주말 장거리 달리기 준비", "전날 저녁과 당일 아침에 할 것."],
    ["구독 서비스 정리하는 날", "석 달 안 쓴 것부터 끊는다."],
    ["책상 위를 비우는 습관", "물건 하나가 생각 하나를 잡아먹는다."],
    ["회의록을 한 줄로", "결정과 다음 할 일만 남기기."],
    ["겨울 러닝 옷 고르기", "세 겹이면 충분하다."],
    ["집에서 만드는 작은 자동화", "버튼 하나로 끝나는 일 다섯 가지."],
    ["한 달 식비 돌아보기", "외식과 장보기의 비율."],
    ["읽은 책을 오래 기억하는 법", "한 줄 평과 다시 펴 볼 쪽."],
    ["알림을 줄이면 생기는 시간", "꼭 필요한 알림 세 개만."],
    ["오후 세 시의 산책", "졸음 대신 걷기."],
    ["작은 팀의 도구 고르기", "모두가 쓰는 것 하나가 좋은 것 열보다 낫다."],
    ["사진 정리를 미루지 않는 법", "찍은 날 한 장만 고르기."],
    ["여행 짐을 반으로", "두 번 입을 옷만 챙긴다."],
    ["비 오는 날의 실내 운동", "매트 하나로 30분."],
    ["저축 자동이체의 힘", "월급날 바로 떼어 두기."],
    ["메모 앱을 하나로 합친 이야기", "흩어진 메모는 없는 메모다."],
    ["잠들기 전 십 분", "화면 대신 종이."],
    ["첫 하프 마라톤 회고", "21km 에서 배운 페이스."],
    ["가계부 앱 없이 가계부 쓰기", "한 줄로 적고 나중에 묶는다."],
    ["좋은 질문을 적어 두는 습관", "답보다 질문이 오래 간다."],
    ["올해의 도구 다섯 가지", "매일 손이 간 것만."],
  ] as const;
  const thumbIds: string[] = [];
  for (let n = -88, i = 0; n <= 0; n += R.int(2, 5), i++) {
    const [title, summary] = postTopics[i % postTopics.length]!;
    const ch = channels[i % channels.length]!;
    const date = day(n);
    postDates.push(date);
    const dir = path.join(blogDir, ch);
    fs.mkdirSync(dir, { recursive: true });
    // 제목 끝에 「(2)」 같은 꼬리를 붙이지 않는다 — 주제가 넉넉해 한 철에 같은 제목이 거의 안 겹친다
    const t: string = title;
    if (i % 7 !== 6) thumbIds.push(`demo${String(i).padStart(7, "0")}`);
    const front = [
      "---",
      `title: "${t}"`,
      `source_title: "${t} | ${ch}"`,
      // 일곱 편에 한 편은 영상 ID·주소 없는 옛 글(썸네일 자리 빈 상자 — 2026-12-11)
      ...(i % 7 === 6 ? [] : [`id: demo${String(i).padStart(7, "0")}`, `url: https://example.com/watch/demo${i}`]),
      `group: ${ch}`,
      `published: ${date}`,
      `created: ${date}`,
      `summary: "${summary}"`,
      `duration: ${R.int(420, 1800)}`,
      "---",
      "",
      `# ${t}`,
      "",
      summary,
      "",
      "## 요점",
      "",
      "- 처음엔 작게 시작한다.",
      "- 매일 쓰는 것만 남긴다.",
      "- 숫자로 돌아본다.",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, `${date}_${t.replace(/[\\/:*?"<>|]/g, "")}.md`), front);
  }
  // 아직 글이 안 된 새 영상(영상 글 렌즈 대표 자리의 「새 영상」 줄): 셋 — 하나는 만드는 중
  {
    const vdir = path.join(o.dataDir, "videos");
    fs.mkdirSync(vdir, { recursive: true });
    const seenAt = (n: number, t: string) => new Date(atMs(n, t)).toISOString().slice(0, 16);
    const fresh = [
      { ch: 0, id: "demonew0001", title: "책상 하나로 만드는 작업실", duration: 842, seen: seenAt(0, "07:00") },
      { ch: 1, id: "demonew0002", title: "겨울 새벽 러닝 루틴", duration: 1124, seen: seenAt(0, "07:00") },
      { ch: 2, id: "demonew0003", title: "연말 정산 전에 볼 숫자 다섯", duration: 1530, seen: seenAt(-1, "07:00") },
    ];
    const latest: Record<string, { name: string; at: string; videos: { id: string; title: string; duration: number; rank: number; seen: string }[] }> = {};
    fresh.forEach((v, rank) => {
      const cid = `youtube:demo-${v.ch}`;
      const c = (latest[cid] ??= { name: channels[v.ch]!, at: v.seen, videos: [] });
      c.videos.push({ id: v.id, title: v.title, duration: v.duration, rank, seen: v.seen });
    });
    fs.writeFileSync(path.join(vdir, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
    // 썸네일(core 가 i.ytimg.com 에서 받아 두는 자리 data/videos/thumbs) — 미리 보기는 바깥에서 받지 않게 지어낸 그림을 미리 둔다
    const tdir = path.join(vdir, "thumbs");
    fs.mkdirSync(tdir, { recursive: true });
    [...thumbIds, ...fresh.map((v) => v.id)].forEach((id, k) => fs.writeFileSync(path.join(tdir, `${id}.jpg`), scenePng({ ...SCENES[k % SCENES.length]!, w: 320, h: 180 }, 500 + k)));
    const running = fresh[1]!;
    const startedAt = new Date(base - 4 * 60_000).toISOString();
    fs.writeFileSync(
      path.join(vdir, "jobs.json"),
      JSON.stringify([{ videoId: running.id, title: running.title, channelId: `youtube:demo-${running.ch}`, channel: channels[running.ch]!, mode: "subtitle", status: "running", step: "자막 읽는 중", error: null, requestedAt: startedAt, startedAt, finishedAt: null, post: null, note: null }], null, 2) + "\n",
    );
  }

  // 채널 설정(아카디브에서 가져오지 않게 미리 둔다)
  fs.mkdirSync(path.join(o.dataDir, "videos"), { recursive: true });
  fs.writeFileSync(
    path.join(o.dataDir, "videos", "channels.json"),
    JSON.stringify(
      {
        version: 1,
        paused: true,
        channels: channels.map((name, i) => ({ id: `youtube:demo-${i}`, name, handle: `demo-${i}`, enabled: false, mode: "subtitle", every: null, times: ["07:00"], days: [0, 1, 2, 3, 4, 5, 6] })),
      },
      null,
      2,
    ),
  );

  // ── 14. 들은 것(안경·폰 대화·요점·힌트·목소리·소리·장소·노래) ─────────────────────────────
  log("들은 것");
  type Line = [speaker: string, text: string];
  type Talk = {
    device: string;
    title: string;
    summary: string;
    kind: "meeting" | "errand" | "call" | "work" | "family" | "other";
    scene: string;
    record: Record<string, string | string[]>;
    lines: Line[];
    points: string[];
    decisions: string[];
    todos: { text: string; due?: number }[];
    theirs?: { who: string; text: string }[];
    events?: { text: string; date: number; time: string | null }[];
    diary?: string;
    project?: string;
  };
  const talks: Talk[] = [
    {
      device: GLASSES_DEVICE,
      title: "기록 화면 디자인 리뷰",
      summary: "기록 화면을 하루 타임라인 중심으로 가기로 하고, 앱별 카드는 펼침으로 두기로 함.",
      kind: "meeting",
      scene: "회의실 · 화면 공유",
      record: { topic: "기록 화면 시안", people: ["서진", "도윤"], points: ["타임라인이 하루를 한눈에", "카드는 펼침"], decided: ["타임라인 시안으로"], next: ["금요일 다시 보기"] },
      lines: [
        ["1", "두 시안 다 봤는데요, 타임라인 쪽이 하루가 한 번에 보여서 좋아요."],
        ["2", "카드형은 앱이 많아지면 스크롤이 길어지더라고요."],
        ["1", "그럼 타임라인을 기본으로 하고, 앱별 모음은 펼쳐서 보게 하죠."],
        ["3", "숫자 요약은 맨 위에 크게 두면 좋겠어요. 오늘 쓴 돈, 달린 거리 같은 거."],
        ["1", "좋아요. 금요일까지 다듬어서 다시 볼게요."],
        ["2", "그때 들은 것 화면도 같이 보면 좋겠네요."],
        ["1", "네, 들은 것은 와이어만이라도 그려 올게요."],
      ],
      points: ["타임라인이 하루를 한눈에 보여 줌", "카드형은 앱이 늘면 길어짐", "숫자 요약은 맨 위에 크게"],
      decisions: ["기록 화면은 타임라인을 기본으로"],
      todos: [{ text: "기록 화면 타임라인 시안 다듬기", due: 2 }, { text: "들은 것 화면 와이어 그리기", due: 2 }],
      theirs: [{ who: "서진", text: "숫자 요약 칸 문구 정리해 주기" }],
      events: [{ text: "기록 화면 다시 보기", date: 2, time: "11:00" }],
      project: "otto",
    },
    {
      device: PHONE_DEVICE,
      title: "이사 업체 통화",
      summary: "포장 이사 견적을 물었고, 3월 둘째 주 토요일이 가능하다고 함. 견적은 내일 문자로 받기로.",
      kind: "call",
      scene: "전화 · 이사 견적",
      record: { with: "이사 업체", about: "포장 이사 견적", decided: ["3월 둘째 주 토요일 가능", "견적은 문자로"] },
      lines: [
        ["1", "안녕하세요, 3월에 포장 이사 견적 좀 여쭤보려고요."],
        ["2", "네, 몇 평에서 몇 평으로 가세요?"],
        ["1", "투룸에서 투룸이고, 둘 다 엘리베이터 있어요."],
        ["2", "3월 둘째 주 토요일이면 가능합니다. 견적은 내일 문자로 보내 드릴게요."],
        ["1", "네, 그럼 문자 기다릴게요. 감사합니다."],
      ],
      points: ["둘 다 엘리베이터 있음", "3월 둘째 주 토요일 가능"],
      decisions: ["견적은 문자로 받기"],
      todos: [{ text: "이사 견적 문자 확인", due: 1 }],
      theirs: [{ who: "이사 업체", text: "내일 견적 문자 보내기" }],
      project: "move",
    },
    {
      device: GLASSES_DEVICE,
      title: "하람이랑 점심",
      summary: "하람이 하프 마라톤을 같이 나가자고 함. 신청은 이번 주 안에 하기로.",
      kind: "family",
      scene: "점심 · 국숫집",
      record: { where: "성수동 국숫집", what: "점심, 하프 마라톤 이야기", quotes: ["이번엔 2시간 안에 들어가 보자"] },
      lines: [
        ["2", "다음 달 하프 마라톤 같이 나갈래? 이번엔 2시간 안에 들어가 보자."],
        ["1", "좋지. 신청 언제까지야?"],
        ["2", "이번 주 금요일까지래. 늦으면 자리 없어."],
        ["1", "그럼 오늘 저녁에 바로 신청할게."],
        ["2", "주말 장거리도 같이 뛰자. 토요일 아침 7시 반."],
      ],
      points: ["하프 마라톤 신청 마감 금요일", "토요일 아침 장거리 같이"],
      decisions: ["하프 마라톤 같이 나가기"],
      todos: [{ text: "하프 마라톤 신청", due: 0 }],
      events: [{ text: "하람이랑 장거리 러닝", date: (6 - dow(0) + 7) % 7 || 7, time: "07:30" }],
      diary: "하람이랑 점심. 같이 하프를 나가기로 했다. 2시간 안에 들어가 보자는 말에 괜히 설렌다.",
    },
    {
      device: GLASSES_DEVICE,
      title: "치과 검진",
      summary: "잇몸 상태는 괜찮고, 다음 스케일링은 다음 주에. 치실을 매일 쓰라는 조언.",
      kind: "errand",
      scene: "치과",
      record: { did: "정기 검진", next: "다음 주 스케일링", money: "15,000원", advice: ["치실 매일", "오른쪽 아래 어금니 살피기"] },
      lines: [
        ["2", "잇몸은 전보다 좋아졌어요. 치실 계속 쓰시죠?"],
        ["1", "가끔요. 매일은 잘 안 돼요."],
        ["2", "매일 쓰시는 게 좋아요. 오른쪽 아래 어금니 쪽만 조금 봐야겠어요."],
        ["2", "스케일링은 다음 주에 하시죠. 수요일 오전 어떠세요?"],
        ["1", "네, 수요일 10시로 해 주세요."],
      ],
      points: ["잇몸 상태 좋아짐", "오른쪽 아래 어금니 살피기"],
      decisions: ["스케일링 다음 주 수요일 10시"],
      todos: [{ text: "치실 매일 쓰기" }],
      events: [{ text: "치과 스케일링", date: 5, time: "10:00" }],
    },
    {
      device: PHONE_DEVICE,
      title: "크루 홈페이지 회의",
      summary: "사진첩 칸 먼저, 단체복 치수 받는 폼은 다음 주에. 사진 크기를 줄여서 올리기로.",
      kind: "work",
      scene: "화상 회의",
      record: { points: ["사진첩 칸 먼저", "사진은 줄여서 올림", "단체복 폼은 다음 주"] },
      lines: [
        ["2", "사진첩이 먼저였으면 좋겠어요. 지난 모임 사진이 많아서요."],
        ["1", "좋아요. 사진은 올릴 때 크기를 줄여야 빨라질 거예요."],
        ["3", "단체복 치수 받는 폼도 필요해요."],
        ["1", "그건 다음 주에 붙일게요. 우선 사진첩부터."],
      ],
      points: ["사진첩 칸이 먼저", "사진은 줄여서 올리기"],
      decisions: ["단체복 치수 폼은 다음 주"],
      todos: [{ text: "사진 크기 줄이기 붙이기", due: 1 }, { text: "단체복 치수 폼 만들기", due: 7 }],
      project: "crew",
    },
    {
      device: GLASSES_DEVICE,
      title: "엄마랑 저녁",
      summary: "김장을 다음 주말에 하기로. 누나도 오기로 했고, 배추는 엄마가 주문.",
      kind: "family",
      scene: "본가 · 저녁",
      record: { where: "본가", what: "저녁, 김장 이야기", quotes: ["올해는 조금만 하자"] },
      lines: [
        ["2", "다음 주말에 김장할 건데 올 수 있니? 올해는 조금만 하자."],
        ["1", "네, 토요일 오전에 갈게요. 누나도 와요?"],
        ["2", "응, 누나도 온대. 배추는 내가 주문해 둘게."],
        ["1", "고무장갑이랑 통은 제가 사 갈게요."],
      ],
      points: ["김장은 다음 주말", "배추는 엄마가 주문"],
      decisions: ["토요일 오전에 본가"],
      todos: [{ text: "김장용 고무장갑·통 사기", due: 5 }],
      events: [{ text: "본가 김장", date: 9, time: "10:00" }],
      diary: "본가에서 저녁. 올해 김장은 조금만 하자고 하셨다. 다음 주 토요일엔 누나랑 같이 간다.",
    },
  ];

  const insSeg = db.prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker, stream, lang) VALUES (?, ?, ?, ?, ?, ?, 'ko')");
  const insConv = db.prepare(
    "INSERT INTO listen_conversations (device_id, started_at, ended_at, status, closed_at, segments, chars, decision, decided_by, decision_rule, decided_at) VALUES (?, ?, ?, 'closed', ?, ?, ?, 'keep', 'rule', 'v1:long', ?)",
  );
  const insSum = db.prepare(
    "INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, attempts, created_at, updated_at, insights, insights_attempts, project_id) VALUES (?, ?, ?, ?, ?, 'preview', 1, ?, ?, ?, 1, ?)",
  );
  const talkGroups: { id: number; talk: Talk; endMs: number }[] = [];
  /** 대화 하나를 그 시각에 넣는다(지금보다 뒤면 넣지 않음) */
  const putTalk = (t: Talk, startMs: number) => {
    const durPer = 14_000;
    const endMs = startMs + t.lines.length * durPer;
    if (endMs > base - 15 * 60_000) return null;
    const chars = t.lines.reduce((a, [, s]) => a + s.length, 0);
    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();
    const conv = Number(insConv.run(t.device, startIso, endIso, new Date(endMs + 60_000).toISOString(), t.lines.length, chars, new Date(endMs + 120_000).toISOString()).lastInsertRowid);
    const segIds: number[] = [];
    t.lines.forEach(([sp, text], i) => {
      const s = startMs + i * durPer;
      segIds.push(Number(insSeg.run(conv, new Date(s).toISOString(), new Date(s + durPer - 2000).toISOString(), text, sp, 1).lastInsertRowid));
    });
    const ref = (i: number) => [segIds[Math.min(i, segIds.length - 1)]!];
    const ins = {
      v: 2,
      points: t.points.map((text, i) => ({ text, refs: ref(i) })),
      decisions: t.decisions.map((text, i) => ({ text, refs: ref(i + 2) })),
      todos: t.todos.map((x, i) => ({ text: x.text, refs: ref(i + 1), who: "me", due: x.due !== undefined ? day(x.due) : null })),
      questions: [],
      truncated: false,
      kind: t.kind,
      title: t.title,
      record: t.record,
      events: (t.events ?? []).map((e, i) => ({ text: e.text, refs: ref(i + 3), date: day(e.date), time: e.time, estimated: false })),
      theirs: (t.theirs ?? []).map((x, i) => ({ text: x.text, who: x.who, refs: ref(i) })),
      nanalog: [],
      ...(t.diary ? { diary: t.diary } : {}),
      scene: t.scene,
    };
    const doneIso = new Date(endMs + 5 * 60_000).toISOString();
    insSum.run(conv, conv, startIso, endIso, t.summary, doneIso, doneIso, JSON.stringify(ins), t.project ? (P[t.project] ?? null) : null);
    talkGroups.push({ id: conv, talk: t, endMs });
    return conv;
  };
  // 오늘(지난 시각만): 리뷰 11:00, 통화, 점심 12:30, 치과 15:00, 회의 17:00 — 남은 것은 어제·그제로
  const todaySlots: [number, string][] = [
    [0, "11:02"],
    [1, "11:40"],
    [2, "12:35"],
    [3, "15:05"],
    [4, "17:10"],
  ];
  // 아직 안 온 시각이면: 리뷰(회의록·OTTO 새 화면·후보 2)·통화·점심 셋은 오늘 지금보다 앞(1시간 40분 전부터 50분 간격)으로 당긴다 —
  // 오전에 seed 해도 들은 것 「오늘」에 대화 줄 셋이 보이게. 그래도 자리가 없으면(새벽) 어제로.
  let pulled = 0;
  for (const [i, t] of todaySlots) {
    if (putTalk(talks[i]!, atMs(0, t))) continue;
    if (i < 3) {
      const early = base - (100 + pulled * 50) * 60_000;
      if (early >= atMs(0, "00:30") && putTalk(talks[i]!, early)) {
        pulled++;
        continue;
      }
    }
    putTalk(talks[i]!, atMs(-1, t));
  }
  putTalk(talks[5]!, atMs(-2, "19:10"));
  // 지금 조금 전(오늘이고 아침 6시 뒤일 때만) — 아침에 열어도 오늘 들은 것이 비지 않게
  const recentStart = base - 55 * 60_000;
  if (recentStart > atMs(0, "06:00"))
    putTalk(
      {
        device: GLASSES_DEVICE,
        title: "출근길 통화 — 서진",
        summary: "오늘 디자인 리뷰 순서를 바꾸기로. 기록 화면 먼저, 들은 것 와이어는 짧게.",
        kind: "call",
        scene: "출근길 · 통화",
        record: { with: "서진", about: "디자인 리뷰 순서", decided: ["기록 화면 먼저", "들은 것은 와이어만"] },
        lines: [
          ["2", "오늘 리뷰 순서 바꿔도 될까요? 기록 화면 먼저 보고 싶어요."],
          ["1", "좋아요. 들은 것은 와이어만 짧게 보여 드릴게요."],
          ["2", "숫자 요약 칸 문구도 그때 같이 봐요."],
          ["1", "네, 리뷰 전에 시안 하나 골라 둘게요."],
          ["2", "고마워요. 이따 봬요."],
        ],
        points: ["리뷰는 기록 화면 먼저", "숫자 요약 칸 문구 같이 보기"],
        decisions: ["들은 것은 와이어만"],
        todos: [{ text: "리뷰 전에 시안 하나 고르기", due: 0 }],
        project: "otto",
      },
      recentStart,
    );
  // 지난 2주: 짧은 대화들(요약 있음)
  const shortTalks: [string, string, Line[]][] = [
    ["카페 주문", "아메리카노 두 잔과 케이크 하나 주문.", [["2", "주문 도와드릴게요."], ["1", "아메리카노 두 잔이랑 당근 케이크 하나요."], ["2", "드시고 가세요? 포장이세요?"], ["1", "네, 먹고 갈게요. 창가 자리 있나요?"], ["2", "네, 창가 쪽 비어 있어요. 진동벨 드릴게요."]]],
    ["팀 스탠드업", "어제 한 일과 오늘 할 일을 나눔. 막힌 것은 없음.", [["1", "어제는 보고판 카드 모양을 정리했어요."], ["2", "저는 알림 문구 다듬었고요. 아침 브리핑 첫 줄을 짧게 바꿨어요."], ["1", "오늘은 기록 화면 시안 이어서 할게요."], ["3", "막힌 거 있으면 바로 말해 주세요. 오후엔 제가 리뷰할 수 있어요."]]],
    ["누나와 통화", "주말에 조카 생일 선물 이야기. 레고로 정함.", [["2", "주말에 조카 생일인 거 알지? 일요일 점심에 모이자."], ["1", "응, 뭐 갖고 싶대?"], ["2", "레고 우주선 노래를 불러. 큰 거 말고 작은 걸로."], ["1", "그럼 그걸로 할게. 케이크는 누나가 사?"], ["2", "응, 케이크는 내가 살게."]]],
    ["러닝 크루 몸풀기", "오늘 코스는 반포에서 잠수교 왕복 8km.", [["2", "오늘은 잠수교 왕복 8km 갑니다. 몸 충분히 푸세요."], ["3", "페이스는 5분 40초로 맞춰요."], ["1", "후반 2km는 조금 올려도 되죠?"], ["2", "네, 마지막 2km만요. 끝나고 스트레칭 같이 해요."]]],
  ];
  for (let n = -14; n <= -1; n++) {
    const k = R.int(1, 3);
    for (let i = 0; i < k; i++) {
      const [title, summary, lines] = R.pick(shortTalks);
      putTalk(
        {
          device: R.chance(0.7) ? GLASSES_DEVICE : PHONE_DEVICE,
          title,
          summary,
          kind: title.includes("통화") ? "call" : title.includes("스탠드업") ? "work" : "other",
          scene: title,
          record: {},
          lines,
          points: [summary],
          decisions: [],
          todos: [],
        },
        atMs(n, hm(9 + i * 4 + R.int(0, 2), R.int(0, 50))),
      );
    }
  }
  // 회의 모드 기록(프로젝트 회의록)
  const meetingTalk = talkGroups.find((g) => g.talk.kind === "meeting");
  if (meetingTalk) {
    db.prepare(
      "INSERT INTO listen_meetings (group_id, device_id, started_at, speakers, suggested_at, accepted_at, turned_on, ended_at, project_id) VALUES (?, ?, ?, 3, ?, ?, 1, ?, ?)",
    ).run(meetingTalk.id, GLASSES_DEVICE, new Date(meetingTalk.endMs - 100_000).toISOString(), new Date(meetingTalk.endMs - 90_000).toISOString(), new Date(meetingTalk.endMs - 80_000).toISOString(), new Date(meetingTalk.endMs).toISOString(), P.otto!);
  }
  // 힌트(안경에 띄운 것 — 약속·궁금증·요점)
  const insHint = db.prepare(
    "INSERT INTO listen_suggestions (scene, device_id, conversation_id, segment_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, lag_ms, shown, shown_at, accepted_at, score, scored_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const g of talkGroups.slice(0, 12)) {
    const t = g.talk;
    const said = new Date(g.endMs - 20_000).toISOString();
    const made = new Date(g.endMs - 18_500).toISOString();
    const first = t.todos[0];
    if (first) {
      const acc = R.chance(0.6);
      const sc = R.pick(["good", "good", "ok", null] as const);
      insHint.run("commitment", t.device, g.id, "task", first.text, first.due !== undefined ? day(first.due) : null, null, 0.86, t.lines[t.lines.length - 2]?.[1] ?? "", "v1:deadline+promise", said, made, 1500, t.device === GLASSES_DEVICE ? "glasses" : "off", made, acc ? made : null, sc, sc ? made : null);
    }
    if (t.points[0] && t.lines.length > 4) {
      insHint.run("keypoint", t.device, g.id, "point", t.points[0], null, null, 0.7, t.lines[1]?.[1] ?? "", "v1:keypoint", said, made, 2100, t.device === GLASSES_DEVICE ? "glasses" : "off", made, null, null, null);
    }
  }
  insHint.run("curious", GLASSES_DEVICE, null, "answer", "하프 마라톤 거리: 21.0975km", null, null, 0.9, "하프가 정확히 몇 킬로였지?", "v1:curious", at(-1, "20:10"), at(-1, "20:10"), 1800, "glasses", at(-1, "20:10"), null, "good", at(-1, "21:00"));
  insHint.run("curious", GLASSES_DEVICE, null, "answer", "김장 배추 한 포기 ≈ 2.5~3kg", null, null, 0.8, "배추 한 포기가 몇 킬로쯤 되지?", "v1:curious", at(-2, "19:30"), at(-2, "19:30"), 2400, "glasses", at(-2, "19:30"), null, null, null);

  // 소리(1분 요약) — 오늘·어제 몇 시간
  const insSound = db.prepare("INSERT INTO listen_sounds (device_id, minute_at, windows, main, groups, top) VALUES (?, ?, 60, ?, ?, ?)");
  const soundPlan: [number, number, number, string][] = [
    [-1, 8, 9, "vehicle"],
    [-1, 12, 13, "talk"],
    [-1, 19, 21, "home"],
    [0, 7, 8, "outdoor"],
    [0, 8, 9, "vehicle"],
    [0, 11, 12, "talk"],
    [0, 12, 13, "kitchen"],
    [0, 15, 16, "talk"],
    [0, 16, 18, "music"],
  ];
  const topOf: Record<string, [string, number][]> = {
    vehicle: [["Subway, metro, underground", 34], ["Speech", 12]],
    talk: [["Speech", 48], ["Conversation", 9]],
    home: [["Television", 20], ["Speech", 15]],
    outdoor: [["Wind", 22], ["Run", 18], ["Bird", 6]],
    kitchen: [["Dishes, pots, and pans", 25], ["Speech", 20]],
    music: [["Music", 51], ["Speech", 4]],
  };
  for (const [n, h0, h1, main] of soundPlan) {
    for (let mnt = h0 * 60; mnt < h1 * 60; mnt += 1) {
      const ms = atMs(n, hm(Math.floor(mnt / 60), mnt % 60));
      if (ms > base) break;
      const g: Record<string, number> = { [main]: R.int(35, 55) };
      g.noise = 60 - g[main]!;
      insSound.run(GLASSES_DEVICE, new Date(ms).toISOString(), main, JSON.stringify(g), JSON.stringify(topOf[main]));
    }
  }
  // 노래
  const insSong = db.prepare("INSERT INTO listen_songs (device_id, at, artist, title, album, link) VALUES (?, ?, ?, ?, ?, NULL)");
  ([
    [0, "16:12", "새벽녘 밴드", "한강 위로", "느린 계절"],
    [0, "16:48", "유리온", "파란 신호", "도시의 밤"],
    [-1, "19:40", "모래시계", "우리 집 창문", "작은 방"],
    [-3, "08:20", "새벽녘 밴드", "출근길", "느린 계절"],
  ] as [number, string, string, string, string][]).forEach(([n, t, artist, title, album]) => {
    if (isPast(n, t)) insSong.run(GLASSES_DEVICE, at(n, t), artist, title, album);
  });
  // 장소(폰 위치 점 + 이름)
  const places: [string, number, number, string, string][] = [
    ["집", 37.5559, 126.9105, "망원1동", "주거"],
    ["회사", 37.5446, 127.0557, "성수2가3동", "회사"],
    ["반포 한강공원", 37.5112, 126.9959, "반포2동", "공원"],
    ["성수동 국숫집", 37.5442, 127.0566, "성수2가3동", "음식점"],
    ["동네 치과", 37.5551, 126.9119, "망원1동", "병원"],
  ];
  const insLoc = db.prepare("INSERT INTO listen_locations (device_id, at, lat, lon, acc, speed) VALUES (?, ?, ?, ?, 15, ?)");
  const insPlace = db.prepare("INSERT OR REPLACE INTO listen_place_names (key, name, fetched_at) VALUES (?, ?, ?)");
  const CELL = 0.0005;
  const keyOf = (lat: number, lon: number) => `${(Math.round(lat / CELL) * CELL).toFixed(4)},${(Math.round(lon / CELL) * CELL).toFixed(4)}`;
  // name 칸은 JSON(g2/kakao.ts PlaceName)
  for (const [name, lat, lon, region, category] of places)
    insPlace.run(keyOf(lat, lon), JSON.stringify({ region, regionFull: `서울 ${region}`, place: name, category, distance: 12, others: [] }), new Date(base).toISOString());
  const dayRoute: [string, string, string][] = [
    ["00:00", "08:10", "집"],
    ["08:50", "12:20", "회사"],
    ["12:30", "13:30", "성수동 국숫집"],
    ["13:40", "14:40", "회사"],
    ["15:00", "15:40", "동네 치과"],
    ["16:00", "19:10", "회사"],
    ["19:30", "21:00", "반포 한강공원"],
    ["21:30", "23:59", "집"],
  ];
  for (let n = -6; n <= 0; n++) {
    for (const [from, to, name] of dayRoute) {
      const pl = places.find((p) => p[0] === name)!;
      for (let ms = atMs(n, from); ms <= atMs(n, to) && ms <= base; ms += 10 * 60_000) {
        insLoc.run(PHONE_DEVICE, new Date(ms).toISOString(), pl[1] + (R.next() - 0.5) * 0.0002, pl[2] + (R.next() - 0.5) * 0.0002, name === "반포 한강공원" ? 2.8 : 0);
      }
    }
  }
  // 목소리 샘플(이름 붙이기 화면) — 짧은 무음에 가까운 소리 파일
  const voiceDir = path.join(o.dataDir, "voice");
  fs.mkdirSync(path.join(voiceDir, "samples"), { recursive: true });
  const voiceSamples = [
    { id: "v001", group: "g1", groupSize: 412, text: "그럼 타임라인을 기본으로 하고" },
    { id: "v002", group: "g1", groupSize: 412, text: "오늘 저녁에 바로 신청할게" },
    { id: "v003", group: "g2", groupSize: 88, text: "다음 달 하프 마라톤 같이 나갈래" },
    { id: "v004", group: "g3", groupSize: 61, text: "두 시안 다 봤는데요" },
    { id: "v005", group: "g4", groupSize: 37, text: "다음 주말에 김장할 건데 올 수 있니" },
    { id: "v006", group: "etc", groupSize: 0, text: "주문 도와드릴게요" },
  ].map((s, i) => ({ ...s, at: base - (i + 1) * 7 * 3600_000, dur: 2.4 + i * 0.3 }));
  fs.writeFileSync(path.join(voiceDir, "samples.json"), JSON.stringify({ samples: voiceSamples }, null, 2));
  fs.writeFileSync(path.join(voiceDir, "labels.json"), JSON.stringify({ v001: "나", v002: "나", v003: "하람", v004: "서진" }, null, 2));
  for (const s of voiceSamples) fs.writeFileSync(path.join(voiceDir, "samples", `${s.id}.wav`), toneWav(0.6, 180 + Number(s.id.slice(1)) * 25));

  // ── 15. 후보함 ─────────────────────────────
  log("후보함");
  const insCand = db.prepare("INSERT INTO candidates (kind, text, due_date, due_time, talk_ref, project_id, status, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const g of talkGroups.slice(0, 6)) {
    g.talk.todos.forEach((t, i) => {
      // 회의(리뷰)의 후보는 둘 다 기다림 — 오늘 줄 label 「후보 2」
      const pending = i === 0 || g.talk.kind === "meeting" || R.chance(0.5);
      insCand.run(
        g.talk.events?.length && i === 1 ? "promise" : "todo",
        t.text,
        t.due !== undefined ? day(t.due) : null,
        null,
        `talk:${g.id}`,
        g.talk.project ? (P[g.talk.project] ?? null) : null,
        pending ? "pending" : R.pick(["accepted", "dropped"]),
        new Date(g.endMs + 6 * 60_000).toISOString(),
        pending ? null : new Date(g.endMs + 3600_000).toISOString(),
      );
    });
    if (g.talk.diary) insCand.run("record", `일기: ${g.talk.diary}`, null, null, `talk:${g.id}`, null, "pending", new Date(g.endMs + 6 * 60_000).toISOString(), null);
  }
  insCand.run("record", "가계부: 치과 검진 15,000원 (건강)", day(0), null, null, null, "pending", new Date(base - 2 * 3600_000).toISOString(), null);

  // ── 16. 오늘 브리핑·어제 저녁 정리 ─────────────────────────────
  log("브리핑");
  const openToday = todos.listToday({ date: todayStr });
  const goalLine = (k: string, ref: string) => {
    const g = plan.get(goals[k]!);
    if (!g) return null;
    const p = g.progress;
    const count = p.kind === "count";
    return {
      id: g.id,
      ref,
      text: g.text,
      progress: count ? `${p.current ?? 0}/${p.target}` : "체크",
      current: count ? p.current : null,
      target: count ? p.target : null,
      remaining: count && p.direction === "atLeast" && p.current !== null ? Math.max(0, p.target - p.current) : null,
      unit: "",
      sum: false,
      done: count ? p.achieved : g.status === "done",
    };
  };
  const morning = {
    kind: "morning",
    date: todayStr,
    events: [
      { start: "09:30", end: "10:00", title: "팀 주간 회의" },
      { start: "11:00", end: "12:00", title: "디자인 리뷰 — 기록 화면" },
      { start: "12:30", end: "13:30", title: "점심 — 하람이랑" },
      { start: "15:00", end: "15:40", title: "치과 정기 검진" },
      { start: "19:30", end: "21:00", title: "크루 저녁 러닝" },
    ],
    todos: openToday.slice(0, 8).map((t) => ({ id: t.id, title: t.title, overdue: !!t.dueDate && t.dueDate < todayStr, dueTime: t.dueTime, goalId: t.goalId })),
    weekGoals: ["wRun", "wDiary", "wOtto", "wTodo", "wMeal"].map((k, i) => goalLine(k, `g${i + 1}`)).filter((x) => x !== null),
    approvals: [{ projectId: P.otto!, name: "OTTO 새 화면", sessions: ["기록 화면 시안"] }],
  };
  const morningBody = [
    "좋은 아침이에요. 오늘은 **일정 다섯 개**가 있고, 가장 중요한 건 11시 기록 화면 디자인 리뷰예요.",
    "",
    "- 리뷰 전에 코드 세션이 만든 **시안 두 개 중 하나를 골라** 두면 회의가 짧아져요(승인 기다림 1).",
    "- 3시 치과 전에 보험 서류를 챙기세요.",
    "- 저녁 7시 반 크루 러닝 8km 를 뛰면 이번 주 러닝 목표가 거의 채워져요.",
    "",
    "밀린 일이 셋 있어요. 그중 「크루 홈페이지 사진 크기 줄이기」는 15분이면 끝나요.",
  ].join("\n");
  const insBrief = db.prepare(
    "INSERT INTO briefings (kind, date, body_md, suggestions_json, material_json, by, final, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'model', 1, ?, ?)",
  );
  const sKey = (s: string) => `s${(Array.from(s).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7) >>> 0).toString(16).padStart(8, "0").slice(0, 8)}`;
  const suggestion = (title: string, goalKey: string | null) => ({ key: sKey(title), title, goalId: goalKey ? (goals[goalKey] ?? null) : null, todoId: null });
  const mAt = new Date(notAfterNow(atMs(0, "07:30"))).toISOString();
  insBrief.run(
    "morning",
    todayStr,
    morningBody,
    JSON.stringify([suggestion("점심 전 10분 — 기록 화면 시안 고르기", "wOtto"), suggestion("러닝 후 일기 한 줄", "wDiary"), suggestion("도시락 싸 가기(내일)", "wMeal")]),
    JSON.stringify(morning),
    mAt,
    mAt,
  );
  const eAt = at(-1, "22:00");
  insBrief.run(
    "evening",
    day(-1),
    "오늘 할 일 다섯 개 중 넷을 끝냈어요. 그중 둘은 이번 주 목표에 닿았어요.\n\n후보함에 세 개가 남아 있어요. 자기 전에 넣을지 버릴지만 골라 주세요.",
    "[]",
    JSON.stringify({ kind: "evening", date: day(-1), reached: [], notReached: [], left: 1, candidates: { count: 3, items: [] }, gaps: [{ app: "diary", label: "일기" }], deferred: [], review: { slot: false, week: false, month: false, draft: null } }),
    eAt,
    eAt,
  );

  // ── 17. 돌아보기(지난주·지난달 마친 것) ─────────────────────────────
  log("돌아보기");
  const insReview = db.prepare(
    "INSERT INTO plan_reviews (level, period_start, period_end, draft_json, user_note, decisions_json, status, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, ?, '{}', 'done', ?, ?, ?)",
  );
  // 지난주는 일부러 닫지 않는다 — 계획 지면 「지난 주 돌아보기」 인주 점 → 네 걸음 → 「이대로 닫기」가 살아 있게.
  // 줄을 넣지 않으면 core 가 열 때 그 주 목표(러닝 3번 이룸 — 지난주 화·목·토는 늘 뜀, 일기 7편·러닝 40km·스케치 못 이룸, 책 한 권은 그 주에 끝낸 책이 들면 이룸)와 할 일·기록으로 초안을 만든다.
  const pm = plan.get(goals.pmRun!);
  if (pm) {
    const draft = {
      level: "month",
      period: { start: pm.periodStart, end: pm.periodEnd },
      done: { goals: [{ id: pm.id, text: pm.text, progress: "74.2/70km" }], todos: 52, todoTitles: [], records: [{ source: "workout", label: "운동", count: 19 }, { source: "reading", label: "다 읽은 책", count: 1 }] },
      missed: [],
      next: [],
      learnings: [],
      untouched: { flagged: false, todos: 52, records: 40, touched: 31, upperGoals: 5, line: null },
      archive: [],
      body: "러닝 70km 를 넘겼어요(74km). 책은 1권으로 목표에 못 미쳐 이번 달로 이어 갔어요.",
      early: false,
      daysLeft: 0,
    };
    const t = new Date(zonedMs(pm.periodEnd, "21:00", tz)).toISOString();
    insReview.run("month", pm.periodStart, pm.periodEnd, JSON.stringify(draft), "", t, t, t);
  }

  // ── 18. 알림·소식 줄 ─────────────────────────────
  log("알림");
  const insNote = db.prepare(
    "INSERT INTO notifications (kind, title, body, url, tag, ref, live, day, created_at, deliver_at, delivered_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)",
  );
  // 주소·tag 는 core 가 실제로 내는 꼴(「/#/…」, tag 머리 errand-·cc-·todo-) — 알림함(O-32)이 종류 낱말과 누를 곳을 여기서 읽는다
  const note = (n: number, t: string, kind: string, title: string, body: string, url: string, tag?: string) => {
    if (!isPast(n, t)) return;
    const iso = at(n, t);
    insNote.run(kind, title, body, url, tag ?? `${kind}:${day(n)}:${t}`, null, day(n), iso, iso, iso);
  };
  const ses1 = `/#/workshop/session/${PREVIEW_HOST}/0d7e5c1a-6b2f-4c8e-9a11-0000000a0001`;
  note(0, "07:30", "briefing", "아침 브리핑", "일정 다섯 개 · 승인 기다림 1 · 밀린 일 3", "/#/today");
  note(0, "07:31", "question", "OTTO · 아침 질문", "오늘 가장 먼저 끝내고 싶은 일 하나는?", "/#/today", "otto-daily-morning");
  note(0, "10:52", "pre_event", "11:02 디자인 리뷰", "기록 화면 시안 두 개 — 아직 하나를 안 골랐어요", "/#/today", "event-r1");
  note(0, "11:30", "my_turn", "Claude Code 권한 요청", "otto-ui / 기록 화면 시안: Bash rm -rf apps/web/dist && pnpm --filter web build", ses1, "ap-1");
  note(0, "13:10", "my_turn", "심부름 끝 · 주말 캠핑장 빈자리 찾기", "가평 두 곳에 토요일 자리가 있어요. 예약은 하지 않았어요.", "/#/errands", "errand-c1");
  note(0, "14:45", "pre_event", "할 일 · 치과 보험 서류 챙기기", "알림 시각이에요(15:00).", "/#/today", "todo-7");
  note(0, "16:05", "my_turn", "Claude Code 완료 · 러닝 크루 홈페이지", "첫 화면 반응형 손질을 마쳤어요.", ses1, "cc-b1");
  note(0, "17:20", "suggest", "후보 3개가 들어왔어요", "디자인 리뷰·하람이랑 점심에서", "/#/heard");
  note(-1, "08:10", "command", "말로 시킨 일 끝", "「우유 사기」를 할 일에 넣었어요", "/#/heard");
  note(-1, "12:40", "my_turn", "심부름 · 확인 필요", "결제 직전이에요. 카드로 결제할까요?", "/#/errands", "errand-c2");
  note(-1, "21:30", "wrap", "저녁 정리", "할 일 넷 끝 · 후보 3개 남음", "/#/today");
  note(-1, "21:31", "question", "OTTO · 저녁 질문", "오늘 기운이 났던 순간은?", "/#/today", "otto-daily-evening");
  note(-2, "12:00", "midweek", "주 중간 점검", "러닝 1/3 · 일기 2/5", "/#/plan");
  note(-2, "19:40", "my_turn", "새 마이크가 연결을 기다려요", "거실 마이크 — 허용하면 듣기 시작해요", "/#/heard/mics", "g2-pair-m1");
  note(-3, "09:00", "my_turn", "OTTO · Claude 계정 자동 전환", "한도가 가까워 둘째 계정으로 바꿨어요.", "/#/settings", "account-auto");
  note(-3, "21:00", "command", "말로 시킨 일 끝", "「내일 아침 7시에 러닝 알림」을 넣었어요", "/#/today");
  note(-3, "21:30", "review", "지난주 돌아보기", "러닝 3번 채움 · 못 이룬 목표 넷을 고를 차례", `/#/plan/review/week/${plan.get(goals.pwRun!)?.periodStart ?? ""}`);
  for (let n = -4; n >= -12; n--) {
    note(n, "07:30", "briefing", "아침 브리핑", `일정 ${(-n % 4) + 1}개 · 밀린 일 ${-n % 3}`, "/#/today");
    note(n, "21:30", "wrap", "저녁 정리", `할 일 ${(-n % 5) + 1}개 끝`, "/#/today");
  }

  // ── 19. OTTO 와의 지난 대화 ─────────────────────────────
  log("OTTO 대화");
  const thread = repo.createThread("OTTO");
  repo.setKv("momo.thread", thread.id);
  db.prepare("UPDATE threads SET created_at = ?, updated_at = ? WHERE id = ?").run(at(-9, "08:00"), new Date(base - 30 * 60_000).toISOString(), thread.id);
  const insMsg = db.prepare("INSERT INTO messages (id, thread_id, role, content, status, model, meta, created_at) VALUES (?, ?, ?, ?, 'complete', ?, NULL, ?)");
  const chat: [number, string, "user" | "assistant", string][] = [
    [-9, "08:02", "user", "이번 달 러닝 얼마나 뛰었어?"],
    [-9, "08:02", "assistant", "이번 달은 지금까지 **18.4km** 예요. 목표 80km 까지 61.6km 남았고, 남은 날로 나누면 하루 2.9km 쯤이에요. 주말 장거리를 한 번 넣으면 넉넉해요."],
    [-6, "22:41", "user", "내일 아침 7시에 러닝 알림 넣어 줘"],
    [-6, "22:41", "assistant", "넣었어요. 내일 아침 7시에 「러닝」 알림이 와요. 날씨는 맑고 영하 2도라 장갑을 챙기세요."],
    [-4, "13:15", "user", "점심에 하람이랑 얘기한 거 정리해 줘"],
    [-4, "13:16", "assistant", "하람과의 점심에서 나온 것:\n\n- 하프 마라톤을 같이 나가기로 함 — **신청 마감 금요일**\n- 토요일 아침 7시 반 장거리 같이\n\n「하프 마라톤 신청」을 오늘 할 일로 후보함에 넣어 뒀어요."],
    [-2, "20:30", "user", "이번 주 식비 얼마 썼어?"],
    [-2, "20:30", "assistant", "이번 주 식비는 **9만 4,500원** 이에요. 점심 다섯 번, 커피 네 번, 주말 외식 한 번. 이번 달 외식비 목표(35만 원 이하)에는 아직 여유가 있어요."],
    [-1, "21:50", "user", "기록 화면은 타임라인으로 가자. 들은 것 화면도 같은 느낌으로"],
    [-1, "21:51", "assistant", "좋아요. 「OTTO 새 화면」 프로젝트에 정해 둘게요:\n\n1. 기록 — 하루 타임라인 기본, 앱별 모음은 펼침\n2. 들은 것 — 같은 타임라인 위에 대화·장소·노래를 겹쳐 보기\n\n내일 10시 「들은 것 화면 와이어 그리기」를 할 일로 넣었어요."],
    [0, "07:31", "assistant", "좋은 아침이에요. 오늘 일정은 다섯 개, 승인 기다리는 세션 하나(기록 화면 시안 고르기)가 있어요."],
    [0, "09:05", "user", "오늘 점심 어디였지?"],
    [0, "09:05", "assistant", "12시 반, **성수동 국숫집**에서 하람이랑이에요. 회사에서 걸어서 8분이에요."],
  ];
  for (const [n, t, role, content] of chat) {
    if (!isPast(n, t)) continue;
    insMsg.run(randomUUID(), thread.id, role, content, role === "assistant" ? "preview" : null, at(n, t));
  }

  // ── 20. 맡긴 일(Aside 대화)·말로 시킨 일·OTTO 기억·한 줄 기록 ─────────────────────────────
  log("맡긴 일·기억");
  const insChat = db.prepare("INSERT INTO aside_chats (id, aside_id, title, status, error, progress, turn_at, created_at, updated_at, account, source, synced_at, project_id) VALUES (?, NULL, ?, ?, NULL, ?, ?, ?, ?, NULL, 'otto', NULL, ?)");
  const insChatMsg = db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, ?, 'say', ?, ?)");
  const asides: [string, string, string, string, number, string][] = [
    ["이사 업체 세 곳 견적 비교표 만들기", "done", "세 곳 견적을 표로 정리했어요. 가장 싼 곳은 A 업체(128만 원).", "move", 20, "세 곳 견적을 비교해 줘"],
    ["하프 마라톤 대회 일정 찾아보기", "running", "대회 두 곳을 찾았고 코스를 비교하는 중", "crew", 1, "다음 달 하프 마라톤 대회 찾아 줘"],
    ["영상 글 태그 후보 뽑기", "done", "태그 후보 12개를 뽑았어요.", "blog", 30, "지난 글들에서 태그 후보를 뽑아 줘"],
  ];
  const chatIds: Record<string, string> = {};
  for (const [title, status, progress, proj, hoursAgo, ask] of asides) {
    const id = randomUUID();
    chatIds[title] = id;
    const t0 = new Date(base - hoursAgo * 3600_000).toISOString();
    const t1 = new Date(base - hoursAgo * 3600_000 + 20 * 60_000 > base ? base : base - hoursAgo * 3600_000 + 20 * 60_000).toISOString();
    // 하는 중이면 progress 는 Aside 의 지금 한 줄, 끝났으면 답(answer — 심부름 끝남 줄의 결과 한 줄, O-31)
    insChat.run(id, title, status, status === "running" ? progress : null, t1, t0, t1, P[proj] ?? null);
    insChatMsg.run(id, "me", ask, t0);
    if (status !== "running") db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, 'aside', 'answer', ?, ?)").run(id, progress, t1);
  }
  // 심부름(O-31) 확인 필요 둘: Aside 가 물음으로 끝냄(예약 날짜) · 결제 동의를 물음 — 사용자가 답해야 이어 간다
  {
    const asks: [string, string, string, number][] = [
      ["이번 주말 근처 아이랑 갈 만한 곳 찾아 줘", "이번 주말 근처 아이랑 갈 곳", "## 세 곳을 찾았어요\n\n- **서울숲 놀이터** — 집에서 15분, 모래놀이 있음\n- **어린이대공원** — 토요일 오전 동물 먹이 주기\n- **국립과천과학관** — 비 오면 여기\n\n어린이대공원 먹이 주기 체험은 예약이 필요해요. 토요일 10시로 예약할까요?", 2],
      ["기저귀 2단계 두 박스 주문해 줘", "기저귀 주문", "장바구니에 2단계 두 박스(38,900원)를 담았어요. 배송지는 기본 주소예요.\n\n결제할까요?", 1],
    ];
    for (const [say, title, answer, hoursAgo] of asks) {
      const id = randomUUID();
      const t0 = new Date(base - hoursAgo * 3600_000).toISOString();
      const t1 = new Date(base - hoursAgo * 3600_000 + 4 * 60_000).toISOString();
      insChat.run(id, title, "done", null, t0, t0, t1, null);
      insChatMsg.run(id, "me", say, t0);
      db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, 'aside', 'answer', ?, ?)").run(id, answer, t1);
    }
  }
  // 끝난 일 하나에는 마크다운 답(소제목·표·코드)을 더 붙인다 — 답 꼴(명조 소제목·표 머리)을 미리 보기에서 보이게
  const moveId = chatIds["이사 업체 세 곳 견적 비교표 만들기"]!;
  const tMove = new Date(base - 20 * 3600_000 + 25 * 60_000).toISOString();
  db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, 'aside', 'answer', ?, ?)").run(
    moveId,
    [
      "## 요약",
      "",
      "세 곳 모두 **다음 달 둘째 주 토요일**에 올 수 있어요. 사다리차는 두 곳만 포함이에요.",
      "",
      "| 업체 | 견적 | 사다리차 | 방문 견적 |",
      "|---|---|---|---|",
      "| 가람 이사 | 128만 원 | 포함 | 끝남 |",
      "| 누리 익스프레스 | 141만 원 | 포함 | 끝남 |",
      "| 다온 이사 | 135만 원 | 따로 9만 원 | 전화만 |",
      "",
      "### 다음에 할 일",
      "",
      "- 가람 이사에 계약금 10% 를 넣으면 날짜가 잡혀요.",
      "- 누리 익스프레스는 이번 주 안에 답하면 5만 원을 깎아 준대요.",
      "",
      "```js",
      "const rows = [...document.querySelectorAll('.quote-row')].map((r) => r.innerText);",
      "console.log(rows.join('\\n'));",
      "```",
    ].join("\n"),
    tMove,
  );
  // 확인 필요(실패) 하나
  {
    const id = randomUUID();
    const t0 = new Date(base - 3 * 3600_000).toISOString();
    const t1 = new Date(base - 3 * 3600_000 + 6 * 60_000).toISOString();
    db.prepare("INSERT INTO aside_chats (id, aside_id, title, status, error, progress, turn_at, created_at, updated_at, account, source, synced_at, project_id) VALUES (?, NULL, ?, 'failed', ?, NULL, ?, ?, ?, NULL, 'otto', NULL, NULL)").run(
      id,
      "택배 반품 접수하기",
      "로그인이 풀려 있어요. 쇼핑몰에 다시 로그인한 뒤 이어서 말해 주세요.",
      t1,
      t0,
      t1,
    );
    insChatMsg.run(id, "me", "지난주 산 운동화 반품 접수해 줘", t0);
    db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, 'aside', 'error', ?, ?)").run(id, "로그인이 풀려 있어요. 쇼핑몰에 다시 로그인한 뒤 이어서 말해 주세요.", t1);
  }
  // 대본 하나 + 실행 기록 둘
  {
    const t0 = new Date(base - 19 * 3600_000).toISOString();
    const r = db
      .prepare("INSERT INTO aside_scripts (name, code, chat_id, created_at, updated_at, account) VALUES (?, ?, ?, ?, ?, NULL)")
      .run("이사 견적 표 다시 읽기", "const rows = [...document.querySelectorAll('.quote-row')].map((r) => r.innerText);\nconsole.log(rows.join('\\n'));", moveId, t0, t0);
    const sid = Number(r.lastInsertRowid);
    const run = db.prepare("INSERT INTO aside_script_runs (script_id, status, output, error, ms, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const s1 = new Date(base - 18 * 3600_000).toISOString();
    run.run(sid, "ok", "가람 이사 128만 원\n누리 익스프레스 141만 원\n다온 이사 135만 원", null, 4200, s1, new Date(Date.parse(s1) + 4200).toISOString());
    const s2 = new Date(base - 2 * 3600_000).toISOString();
    run.run(sid, "ok", "가람 이사 126만 원\n누리 익스프레스 141만 원\n다온 이사 135만 원", null, 3900, s2, new Date(Date.parse(s2) + 3900).toISOString());
  }
  // 마스터 대화 한 토막(내 말 → 두 곳에 맡김 → 모은 답)
  {
    const insM = db.prepare("INSERT INTO aside_master_messages (role, text, data, created_at) VALUES (?, ?, ?, ?)");
    const m0 = base - 5 * 3600_000;
    const iso = (min: number) => new Date(m0 + min * 60_000).toISOString();
    insM.run("me", "두 계정 메일함에서 이번 달 청구서만 모아 줘", null, iso(0));
    const card = (profile: string, task: string) => JSON.stringify({ card: { kind: "assign", chatId: null, profile, task, ok: true } });
    insM.run("tool", "", card("개인", "개인 메일함에서 이번 달 청구서 찾기"), iso(1));
    insM.run("tool", "", card("일", "일 메일함에서 이번 달 청구서 찾기"), iso(1));
    insM.run("master", "두 곳에서 청구서 다섯 장을 찾았어요. 통신비·전기료·구독료 셋은 개인, 나머지 둘은 일 메일함이에요.", null, iso(14));
  }
  const insCmd = db.prepare(
    "INSERT INTO command_runs (utterance, via, wake, action, kind, summary, notice, args_json, result_json, reversible, status, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, 'null', NULL, ?, 'done', ?)",
  );
  // 알림 글(notice)에는 넣은 것의 이름을 담는다 — 들은 것 「명령」 칸이 「제목 · 종류」로 읽는다(J5-5: 「넣었어요 · 할 일」처럼 무엇을 넣었는지 빠진 줄이 없게).
  // 꼴은 core 가 실제로 남기는 것과 같게: 기록 한 줄은 「가계부(…)에 넣었어요」, 할 일은 「할 일에 「…」 넣었어요」.
  insCmd.run("오토, 내일 아침 7시에 러닝 알림", "glass", "todos.add", "write", "할 일: 러닝 알림 (내일 07:00)", "할 일에 「러닝 알림」 넣었어요", 1, at(-6, "22:41"));
  insCmd.run("오토, 오늘 점심 어디야", "glass", "calendar.today", "read", "오늘 12:30 점심 — 하람이랑 (성수동 국숫집)", "", 0, at(0, "09:05") > new Date(base).toISOString() ? new Date(base).toISOString() : at(0, "09:05"));
  insCmd.run("오토, 커피 5천 원 적어 줘", "phone", "record.line", "write", "가계부: 커피 5,000원 (식비)", "가계부(지출 5,000원 식비 커피)에 넣었어요", 1, at(-1, "09:12"));
  // 오늘 안경으로 시킨 일 둘 — 듣는 중 미리 보기의 명령 칸에 지어낸 회의 명령과 같이 선다(지금보다 뒤면 넣지 않는다)
  if (isPast(0, "08:47")) insCmd.run("오토, 라테 오천오백 원", "glass", "record.line", "write", "가계부: 라테 5,500원 (식비)", "가계부(지출 5,500원 식비 라테)에 넣었어요", 0, at(0, "08:47"));
  // 할 일은 정말 만들어 두고 그 번호를 결과에 남긴다 — 미리 보기에서 「되돌리기」를 누르면 그 할 일이 정말 지워진다
  if (isPast(0, "10:20")) {
    const t = todos.create({ title: "이사 견적 비교표 만들기", projectId: P.move }).todo.id;
    db.prepare(
      "INSERT INTO command_runs (utterance, via, wake, action, kind, summary, notice, args_json, result_json, reversible, status, created_at) VALUES (?, 'glass', 1, 'todos.add', 'write', ?, ?, ?, ?, 1, 'done', ?)",
    ).run(
      "오토, 이사 견적 비교표 만들기 할 일로",
      "할 일: 이사 견적 비교표 만들기",
      "할 일에 「이사 견적 비교표 만들기」 넣었어요",
      JSON.stringify({ title: "이사 견적 비교표 만들기" }),
      JSON.stringify({ text: `할 일을 만들었어요: [${t}] 이사 견적 비교표 만들기`, ref: String(t) }),
      at(0, "10:20"),
    );
  }
  // 대화 안에서 OTTO 가 한 일(영수증 줄 「할 일 넣음 · … — 되돌리기」) — 어제 21:51 답에 붙는다.
  // 실제 등록된 행동(todos.add)과 만든 할 일 번호(result.ref)를 넣어 미리 보기에서 「되돌리기」가 정말 된다(그 할 일을 지움).
  db.prepare(
    "INSERT INTO command_runs (utterance, via, wake, action, kind, summary, notice, args_json, result_json, reversible, status, thread_id, created_at) VALUES (?, 'input', 1, 'todos.add', 'write', ?, '할 일에 「들은 것 화면 와이어 그리기」 넣었어요', ?, ?, 1, 'done', ?, ?)",
  ).run(
    "내일 10시에 들은 것 화면 와이어 그리기 넣어 줘",
    "할 일: 들은 것 화면 와이어 그리기 (내일 10:00)",
    JSON.stringify({ title: "들은 것 화면 와이어 그리기", dueDate: day(1), dueTime: "10:00" }),
    JSON.stringify({ text: `할 일을 만들었어요: [${wireTodo}] 들은 것 화면 와이어 그리기`, ref: String(wireTodo) }),
    thread.id,
    at(-1, "21:51"),
  );
  const insFact = db.prepare(
    "INSERT INTO memory_facts (kind, subject, text, keywords, said_by, source_type, source_id, created_by, created_at, valid_from) VALUES (?, ?, ?, ?, 'me', 'chat', NULL, 'otto', ?, ?)",
  );
  ([
    ["preference", "러닝", "주말 장거리는 토요일 아침 7시 반에 뛴다", "러닝 토요일 장거리"],
    ["preference", "식사", "점심은 국물 있는 메뉴를 좋아한다", "점심 국물"],
    ["person", "하람", "하람은 러닝 크루 친구, 하프 마라톤을 같이 나간다", "하람 크루 하프"],
    ["plan", "이사", "3월 둘째 주에 이사 — 한강 가까운 집 쪽으로 기운다", "이사 3월 한강"],
    ["preference", "알림", "밤 11시 넘어서는 알림을 받지 않는다", "알림 조용한 시간"],
  ] as [string, string, string, string][]).forEach(([kind, subject, text, kw], i) => {
    const t = at(-60 + i * 12, "21:00");
    insFact.run(kind, subject, text, kw, t, t);
  });
  for (const [n, t, text] of [
    [-1, "09:12", "커피 5천 원"],
    [-1, "23:05", "오늘 기분 좋음, 크루 러닝 10km"],
    [0, "08:05", "아침 그릭요거트"],
  ] as [number, string, string][]) {
    if (!isPast(n, t)) continue;
    const line = records.addLine({ text, via: R.chance(0.5) ? "voice" : "text", receivedAt: at(n, t), status: "applied" });
    void line;
  }

  // ── 21. 확인 카드 하나(기다리는 승인) ─────────────────────────────
  db.prepare(
    "INSERT INTO approvals (id, source, thread_id, action, summary, detail, payload, status, decided_by, created_at, expires_at, notified) VALUES (?, 'agent', ?, 'calendar.create', ?, ?, ?, 'pending', NULL, ?, ?, 1)",
  ).run(
    randomUUID(),
    thread.id,
    "일정 넣기: 하람이랑 장거리 러닝 (토 07:30)",
    "하람과의 점심 대화에서 나온 약속이에요. 기록 캘린더에 넣을까요?",
    JSON.stringify({ title: "하람이랑 장거리 러닝", time: "07:30" }),
    new Date(base - 20 * 60_000).toISOString(),
    new Date(base + 7 * DAY_MS).toISOString(),
  );

  // ── 22. 가짜 relay(세션 대화·문서·승인 하나) ─────────────────────────────
  log("가짜 relay");
  fs.writeFileSync(path.join(o.dataDir, "demo-relay.json"), JSON.stringify(demoRelay(base, tz), null, 1));
  // 세션이 올린 자료(시안 그림·견본 페이지) — 자료실·세션 「자료실」 탭
  writePreviewDrafts(o.dataDir, base, { otto1: DEMO_SESS.otto1, otto2: DEMO_SESS.otto2, crew1: DEMO_SESS.crew1 });
  // 가짜 계정 사용량(core demo-accounts.ts) — 5시간·7일 진척과 초기화 시각이 찬 얼굴로. 시각은 「지금부터 몇 분 뒤」
  const demoAccounts: DemoAccountsFixture = {
    active: "acct-a",
    accounts: [
      { id: "acct-a", fiveHour: { pct: 46, resetsInMin: 134 }, sevenDay: { pct: 71, resetsInMin: 60 * 52 + 20 }, spend: { used: 12.4, limit: 50, currency: "USD" } },
      { id: "acct-b", fiveHour: { pct: 8, resetsInMin: 271 }, sevenDay: { pct: 23, resetsInMin: 60 * 101 } },
      { id: "acct-c", sevenDay: { pct: 54, resetsInMin: 60 * 77 + 40 } },
    ],
  };
  fs.writeFileSync(path.join(o.dataDir, DEMO_ACCOUNTS_FILE), JSON.stringify(demoAccounts, null, 1));
  seedUsage(db, base, tz);

  // ── 23. 나와 OTTO: 기억이 찬 모습(D2-9) — 사실 더·닫힌 사실·하루 요약·교대·지금 챙기는 것·핵심 기억 파일 ──
  ([
    ["person", "서윤", "서윤은 회사 디자인 팀장, 금요일 오후엔 회의를 잡지 않는다", "서윤 디자인 금요일", -3],
    ["preference", "커피", "오후 3시 넘어서는 디카페인만 마신다", "커피 디카페인 오후", -2],
    ["project", "otto", "OTTO 새 디자인은 「조용한 잡지」 쪽으로 간다 — 상자 없이 글과 괘선", "otto 디자인 잡지", -1],
    ["place", "성수동 국숫집", "점심 약속은 주로 성수동 국숫집 — 걸어서 10분", "성수 국수 점심", -5],
    ["thing", "러닝화", "러닝화는 600km 쯤 바꾼다, 지금 것은 3월에 샀다", "러닝화 교체 600", -9],
    ["event", "하프 마라톤", "11월 하프 마라톤 기록 1:52:40 — 목표는 1:45", "하프 기록 목표", -18],
    ["person", "엄마", "엄마 생신은 음력이라 해마다 날이 바뀐다 — 1월 초에 확인", "엄마 생신 음력", -25],
    ["preference", "브리핑", "아침 브리핑은 세 줄 넘지 않게, 숫자는 맨 앞에", "브리핑 짧게 숫자", -32],
  ] as [string, string, string, string, number][]).forEach(([kind, subject, text, kw, n]) => {
    const t = at(n, "21:10");
    insFact.run(kind, subject, text, kw, t, t);
  });
  db.prepare(
    "INSERT INTO memory_facts (kind, subject, text, keywords, said_by, source_type, source_id, created_by, created_at, valid_from, valid_to) VALUES ('plan', '이사', '2월 말에 이사 — 강 건너 쪽', '이사 2월', 'me', 'chat', NULL, 'otto', ?, ?, ?)",
  ).run(at(-80, "20:00"), at(-80, "20:00"), at(-60, "21:00"));
  const insDigest = db.prepare("INSERT INTO memory_digests (day, text, updated_at, through_at) VALUES (?, ?, ?, ?)");
  for (const [n, text] of [
    [-1, "디자인 리뷰 준비로 하루를 썼다. 저녁에 크루 러닝 10km, 기분 좋음.\n· 하람과 토요일 장거리 약속\n· 들은 것 화면 와이어를 내일로"],
    [-2, "작업실 세션 셋이 돌았고 둘이 끝났다. 점심은 성수동 국숫집.\n· 이사 업체 견적 비교 맡김"],
    [-3, "비 와서 러닝 건너뜀. 일기 길게 씀.\n· 서윤과 금요일 회의 피하기로"],
  ] as [number, string][]) {
    const day = at(n, "12:00").slice(0, 10);
    insDigest.run(day, text, at(n + 1, "03:30"), at(n, "23:59"));
  }
  const insShift = db.prepare(
    "INSERT INTO momo_shifts (thread_id, sdk_session_id, started_at, ended_at, start_reason, end_reason, seed, seed_chars, prompt_hash, last_tokens, through_at) VALUES (?, ?, ?, ?, ?, ?, '', ?, 'preview', ?, ?)",
  );
  insShift.run(thread.id, randomUUID(), at(-2, "03:30"), at(-1, "03:30"), "daily", "daily", 4200, 61000, at(-2, "03:30"));
  insShift.run(thread.id, randomUUID(), at(-1, "03:30"), at(0, "03:30"), "daily", "daily", 4800, 88000, at(-1, "03:30"));
  insShift.run(thread.id, randomUUID(), at(0, "03:30"), null, "daily", null, 5100, 23000, at(0, "03:30"));
  repo.setKv(
    "momo.working",
    JSON.stringify({
      text: "이번 주는 새 디자인을 끝내는 주. 목요일 11시 디자인 리뷰가 가장 큰 일.\n토요일 아침 하람과 장거리 러닝 — 금요일 밤엔 일찍 재우기.\n이사 업체 견적 셋이 오면 비교표로 정리해 보여 주기.",
      at: at(0, "03:31"),
      through: at(0, "03:30"),
    }),
  );
  const memDir = path.join(o.dataDir, "memory");
  fs.mkdirSync(memDir, { recursive: true });
  fs.writeFileSync(path.join(memDir, "profile.md"), "# 나\n- 서울 성동구에 산다. 아침형, 6시 반에 일어난다.\n- 일은 제품 디자인과 개발을 같이 한다.\n- 러닝 크루에서 주 3~4번 뛴다.\n");
  fs.writeFileSync(path.join(memDir, "style.md"), "# 말투\n- 짧게, 결론 먼저. 숫자는 앞에.\n- 존댓말, 이모지 없음.\n");

  // ── 24. 보관함(지어낸 열쇠·지어낸 항목 — 값도 모두 지어낸 것) ─────────────────────────────
  log("보관함");
  {
    const keyText = formatKey(generateKey());
    fs.writeFileSync(path.join(o.dataDir, PREVIEW_VAULT_KEY_FILE), keyText + "\n", { mode: 0o600 });
    const mem = new MemorySecrets();
    await mem.set("otto-vault-key", keyText);
    const vault = new VaultService({ repo, secrets: mem });
    const items: { title: string; kind: "password" | "pin" | "card" | "bank" | "key"; tags: string[]; value: string; account?: string }[] = [
      { title: "은행 앱", kind: "password", tags: ["은행"], value: "demo-Bank-2026!", account: "demo-user" },
      { title: "집 공유기 home-5g", kind: "password", tags: ["집"], value: "demo-wifi-5g-pass" },
      { title: "현관 도어락", kind: "pin", tags: ["집"], value: "4826" },
      { title: "생활비 카드", kind: "card", tags: ["생활비"], value: "0000 1111 2222 3333" },
      { title: "모임 통장", kind: "bank", tags: ["크루"], value: "000-00-000000 (지어낸 번호)" },
      { title: "크루 홈페이지 관리자", kind: "key", tags: ["크루"], value: "demo-token-not-real" },
    ];
    for (const it of items) await vault.create({ title: it.title, kind: it.kind, tags: it.tags, value: it.value, ...(it.account ? { account: it.account } : {}) }, { actor: "preview" });
  }

  // ── 끝: 표별 행 수 ─────────────────────────────
  clock = base;
  // 가짜 데이터를 넣으며 쌓인 감사 기록은 지운다(설정 화면의 「한 일」에 씨앗 넣기가 수백 줄로 보이지 않게)
  db.exec("DELETE FROM audit_log");
  // 「OTTO 가 한 일」이 비지 않게 몇 줄만 다시(가짜 — 지어낸 일)
  const insAudit = db.prepare("INSERT INTO audit_log (ts, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)");
  for (const [n, t, actor, action, target, detail] of [
    [0, "03:30", "core", "otto.shift", "otto", { summary: "새벽 교대" }],
    [-1, "21:51", "agent", "action.executed", "todo.create", { summary: "할 일: 들은 것 화면 와이어 그리기 (내일 10:00)" }],
    [-1, "09:12", "agent", "action.executed", "record.line", { summary: "가계부: 커피 5,000원 (식비)" }],
    [-2, "18:20", "me", "approval.approved", "calendar.create", { summary: "일정 넣기: 크루 러닝 (목 19:30)" }],
    [-3, "08:02", "me", "settings.rhythm", "rhythm", { summary: "아침 브리핑 07:30" }],
  ] as [number, string, string, string, string, Record<string, string>][]) {
    if (isPast(n, t)) insAudit.run(at(n, t), actor, action, target, JSON.stringify(detail));
  }
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const n = (db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n;
    if (n) counts[t] = n;
  }
  log(`끝: 끝낸 할 일 ${doneCount} · 일기 ${diaryCount} · 러닝 ${ing.created}(실패 ${ing.failed.length}) · 웨이트 ${weightCount}`);
  let untranslated: string[] | undefined;
  if (o.lang === "en") {
    const left = localizePreview(db, o.dataDir);
    untranslated = left.missed;
    log(`영어로 바꿈: 글 ${left.changed}개 · 사전에 없어 한글이 남은 글 ${left.missed.length}개`);
  }
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  return { dbPath, counts, posts: postDates.length, voices: voiceSamples.length, ...(untranslated ? { untranslated } : {}) };
}

/** 짧은 사인파 wav(16kHz mono 16bit) — 목소리 샘플 자리 */
function toneWav(sec: number, hz: number): Buffer {
  const rate = 16_000;
  const n = Math.floor(sec * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / 800, (n - i) / 800);
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 6000 * env), 44 + i * 2);
  }
  return buf;
}

/**
 * 사용량 화면(#/workshop/usage)이 찬 얼굴로 보이게 — Claude Code 토큰 기록(cc_tokens) 30일치와 지금 계정(acct-a) 7일 사용률 표본(cc_limit_samples).
 * 표본의 % 는 이번 창 시작부터 쌓인 견적 무게에 비례해 오르고 마지막이 71%(demo-accounts 의 acct-a 와 같은 값)다.
 * 그제 새벽 한 번은 토큰 없이 2% 가 올라 「기록 없는 사용」 줄이 생긴다. 지난 두 창은 끝 % 63·86, 그 앞 창은 표본이 없다(「% 기록 없음」).
 * 프로젝트 이름은 지어낸 저장소 이름. 다른 칸의 난수가 바뀌지 않게 따로 씨앗을 쓴다.
 */
function seedUsage(db: ReturnType<typeof openDb>, base: number, tz: string) {
  const R = rng(20261209 + 77);
  const WEEK = 7 * DAY_MS;
  const ACCOUNT = "acct-a";
  const reset = base + (52 * 60 + 20) * 60_000;
  const winStart = reset - WEEK;
  // 프로젝트 → 세션들(otto-ui·run-crew 는 가짜 relay 세션이라 이름이 붙는다) · 무게 · 모델
  const projects: { project: string; host: string; sessions: string[]; weight: number; models: string[] }[] = [
    { project: "otto-ui", host: PREVIEW_HOST, sessions: [DEMO_SESS.otto1, DEMO_SESS.otto2, DEMO_SESS.otto3], weight: 1, models: ["claude-opus-5-5", "claude-opus-5-5", "claude-sonnet-5-5"] },
    { project: "run-crew", host: PREVIEW_HOST, sessions: [DEMO_SESS.crew1, DEMO_SESS.crew2], weight: 0.45, models: ["claude-sonnet-5-5", "claude-opus-5-5"] },
    { project: "blog-notes", host: PREVIEW_HOST, sessions: [randomUUID(), randomUUID()], weight: 0.28, models: ["claude-sonnet-5-5"] },
    { project: "moving-plan", host: PREVIEW_HOST, sessions: [randomUUID()], weight: 0.12, models: ["claude-haiku-5-5", "claude-sonnet-5-5"] },
    { project: "OTTO 앱", host: "OTTO", sessions: [randomUUID()], weight: 0.08, models: ["claude-haiku-5-5"] },
  ];
  const ins = db.prepare(
    "INSERT INTO cc_tokens (host, msg_id, session_id, project, model, at, input, cache_write, cache_read, output, sub) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
  );
  const events: { t: number; w: number }[] = [];
  const todayKst = localDay(base, tz);
  /** 오늘에서 n 날, 주인 시간대 h 시 */
  const kstAt = (n: number, h: number) => zonedMs(todayKst, `${String(h).padStart(2, "0")}:00`, tz) + n * DAY_MS;
  // 「기록 없는 사용」 틈: 그제 새벽 01:00–04:00(토큰은 9시부터라 이 틈에 없다)
  const gapStart = kstAt(-2, 1);
  const gapEnd = kstAt(-2, 4);
  let msg = 0;
  for (let n = -29; n <= 0; n++) {
    // 날마다 바쁜 정도가 다르다(주말은 덜)
    const dow = wallClock(kstAt(n, 12), tz).getUTCDay();
    const busy = (dow === 0 || dow === 6 ? 0.45 : 1) * (0.6 + R.next() * 0.9);
    for (let h = 9; h <= 23; h++) {
      const t0 = kstAt(n, h);
      if (t0 + 3600_000 > base) continue;
      for (const p of projects) {
        if (!R.chance(Math.min(0.92, 0.55 * p.weight * busy + 0.08))) continue;
        const sid = R.pick(p.sessions);
        const model = R.pick(p.models);
        const k = p.weight * busy;
        const t = t0 + R.int(0, 59) * 60_000;
        const input = Math.round(R.int(800, 6000) * (0.5 + k));
        const cacheWrite = Math.round(R.int(8000, 42000) * (0.5 + k));
        const cacheRead = Math.round(R.int(180_000, 1_400_000) * (0.4 + k));
        const output = Math.round(R.int(1500, 12_000) * (0.5 + k));
        ins.run(p.host, `preview-${++msg}`, sid, p.project, model, new Date(t).toISOString(), input, cacheWrite, cacheRead, output);
        if (t > winStart) events.push({ t, w: tokenWeight(model, { input, cacheWrite, cacheRead, output }) });
      }
    }
  }
  events.sort((a, b) => a.t - b.t);
  const total = events.reduce((a, e) => a + e.w, 0) || 1;
  const sample = db.prepare("INSERT INTO cc_limit_samples (account, at, percent, resets_at, seen_at, cur) VALUES (?, ?, ?, ?, ?, 1)");
  // 지난 두 창: 창 끝 무렵 표본 하나씩(30일 보기의 주기 줄)
  for (const [k, p] of [
    [2, 63],
    [1, 86],
  ] as [number, number][]) {
    const r = reset - k * WEEK;
    const iso = new Date(r - 5 * 3600_000).toISOString();
    sample.run(ACCOUNT, iso, p, new Date(r).toISOString(), iso);
  }
  // 이번 창: 3시간마다(+ 틈의 양 끝) 그때까지 쌓인 무게 비율 × 69, 틈 뒤로는 + 2
  const times = new Set<number>([gapStart, gapEnd, base - 15 * 60_000]);
  for (let t = winStart + 3 * 3600_000; t < base - 20 * 60_000; t += 3 * 3600_000) times.add(t);
  const resetIso = new Date(reset).toISOString();
  let cum = 0;
  let i = 0;
  let last = -1;
  for (const t of [...times].filter((x) => x > winStart && x < base).sort((a, b) => a - b)) {
    while (i < events.length && events[i]!.t <= t) cum += events[i++]!.w;
    const pct = Math.round(((69 * cum) / total + (t >= gapEnd ? 2 : 0)) * 10) / 10;
    if (pct <= last) continue;
    last = pct;
    const iso = new Date(t).toISOString();
    sample.run(ACCOUNT, iso, pct, resetIso, iso);
  }
}
