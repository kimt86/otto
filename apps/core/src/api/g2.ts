// G2 플러그인 연결·상태 API (web 리스너 /api/*, Access 뒤). 소리 받기는 machine 리스너의 WebSocket(g2/service.ts).
import { localDay } from "@otto/shared/tz";
import { existsSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { HintScore } from "../db/repo.ts";
import type { LiveEvent } from "../g2/live-feed.ts";
import { LAYOUT_SLOTS, SCREEN_SEC_RANGE, WEB_MIC_PATH, type G2Service } from "../g2/service.ts";
import { OMI_PATH } from "../g2/omi.ts";
import { INTERVAL_RANGE, KEEP_MS, KEEP_SCORED_MS, SHOW_SEC_RANGE } from "../g2/suggestions.ts";
import { t } from "../i18n.ts";

const SCORES = new Set<string>(["good", "ok", "bad"]);
const SCORE_FILTERS = new Set<string>([...SCORES, "none"]);

/** 앱 실시간 보기: 상태를 다시 보내는 간격 · 연결 유지 ping 간격(Cloudflare 유휴 100초) · 줄 비우는 간격 */
export const LIVE_STATE_MS = 5_000;
const LIVE_PING_MS = 25_000;
const LIVE_TICK_MS = 100;

export function g2Routes(g2: G2Service): Hono {
  const app = new Hono();
  /**
   * 웹 앱 「폰 마이크로 듣기」(2026-11-14): 이 기기의 새 토큰과 소리를 보낼 경로(같은 출처의 WebSocket)를 준다.
   * 웹 API 라 Access 가 사용자임을 이미 확인했다 — 연결 번호 없이. 토큰은 이 응답에만 실리고(DB 엔 해시), 웹은 메모리에만 들고 있다.
   */
  app.post("/g2/web-mic", async (c) => {
    // O-25: 브라우저마다 따로 — { deviceId: "web-<임의 글자>", name } (없으면 옛 하나 web-phone-mic)
    const b = (await c.req.json().catch(() => null)) as { deviceId?: unknown; name?: unknown } | null;
    return c.json({ ...g2.webMicToken("me", { deviceId: b?.deviceId, name: b?.name }), path: WEB_MIC_PATH });
  });
  /**
   * Omi 웨어러블(O-56): 새 기기 토큰과 Omi 앱 Custom STT 에 넣을 경로. 토큰은 이 응답에만(DB 엔 해시) — 다시 만들면 옛 토큰은 다음 연결부터 못 쓴다.
   * 주소는 machine 리스너(otto-api) 의 OMI_PATH, 머리 Authorization: Bearer <토큰>.
   */
  app.post("/g2/omi", (c) => c.json({ ...g2.omiToken("me"), path: OMI_PATH }, 201));
  /**
   * 마이크 출처 하나로(O-25): 연결된 마이크 목록(안경·브라우저·바깥 마이크 — 이름·종류·상태·마지막 소리)과 고르기.
   * 고른 마이크만 듣는다(받아쓰기·대화·힌트·기록). pinned null = 자동(소리를 보내는 것 가운데 가장 나중에 켠 것).
   */
  app.get("/g2/mics", (c) => c.json(g2.mics()));
  /** 고르기 { id: 기기 ID | null(자동) } */
  app.post("/g2/mics/select", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    if (!b || (b.id !== null && typeof b.id !== "string")) return c.json({ error: "bad_request" }, 400);
    return g2.select(b.id as string | null, "me") ? c.json(g2.mics()) : c.json({ message: t("coreApi.micNotPaired") }, 404);
  });
  /** 그 기기의 지금 연결 번호 요청 허용(알림의 「허용」 단추 — 번호는 다시 요청할 때마다 바뀐다) */
  app.post("/g2/mics/:id/approve", (c) =>
    g2.approveDevice(c.req.param("id"), "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.micRequestGone") }, 409),
  );
  /** 이름 바꾸기 { name } — 빈 이름이면 기본 이름 */
  app.put("/g2/mics/:id", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (!b) return c.json({ error: "bad_request" }, 400);
    return g2.renameMic(c.req.param("id"), b.name, "me") ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });
  /**
   * 기기·연결 번호·설정 상태(웹 api.g2() 가 부름). 모모는 11-14 wip(fb0f522)에서 이 줄이 실수로 빠져 웹이 404 를 받았다 — OTTO 에서 되살림(U14b).
   */
  app.get("/g2", (c) => c.json(g2.status()));
  /**
   * 앱에서 안경 실시간 보기(2026-11-12, g2/live-feed.ts) — SSE. 처음에 「snapshot」(지금 대화·힌트·말하는 중 자막·요점·상황·곡),
   * 그 뒤로 「live」(자막·번역·힌트 등 새것 하나씩), LIVE_STATE_MS 마다 「state」(마이크·배터리·마지막 소리), 25초마다 ping.
   * 이어 받기 번호는 없다 — 다시 붙으면 새 snapshot 을 받는다. 연결이 닫히면 구독을 푼다(아무도 안 보면 core 는 내보내지 않음).
   */
  app.get("/g2/live", (c) =>
    streamSSE(c, async (stream) => {
      const queue: LiveEvent[] = [];
      // 구독을 먼저 — 스냅숏을 만드는 사이에 온 것도 놓치지 않는다(겹친 것은 웹이 번호로 거른다)
      const unsubscribe = g2.liveFeed.subscribe((e) => queue.push(e));
      let alive = true;
      stream.onAbort(() => {
        alive = false;
        unsubscribe();
      });
      try {
        await stream.writeSSE({ event: "snapshot", data: JSON.stringify(g2.liveSnapshot()) });
        let lastState = Date.now();
        let lastPing = Date.now();
        while (alive) {
          while (queue.length) await stream.writeSSE({ event: "live", data: JSON.stringify(queue.shift()) });
          const now = Date.now();
          if (now - lastState >= LIVE_STATE_MS) {
            await stream.writeSSE({ event: "state", data: JSON.stringify({ at: new Date(now).toISOString(), devices: g2.liveStates() }) });
            lastState = now;
          }
          if (now - lastPing >= LIVE_PING_MS) {
            await stream.writeSSE({ event: "ping", data: "{}" });
            lastPing = now;
          }
          await stream.sleep(LIVE_TICK_MS);
        }
      } finally {
        unsubscribe();
      }
    }),
  );
  /** 글라스·폰에 뜬 4자리 번호를 허용 → 그 기기에 토큰을 내려 준다 */
  app.post("/g2/pairings/:code/approve", (c) =>
    g2.approve(c.req.param("code"), "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.pairCodeGone") }, 409),
  );
  /** 목소리 이름 붙이기(2026-10-30, g2/voices.ts): 샘플 목록·붙인 이름 */
  app.get("/g2/voices", (c) => {
    const v = g2.voices.view();
    return c.json({ ...v, names: [...new Set([...v.names, ...g2.voiceBook.names()])], unknown: g2.voiceBook.unknown() });
  });
  /** 들은 것에서 자주 들린, 이름 없는 목소리(O-63): 소리 · 이름 붙이기 {name: 글 | null}(「모름」이면 다시 묻지 않음) */
  app.get("/g2/voices/heard/:id/audio", (c) => {
    const id = Number(c.req.param("id"));
    const f = Number.isInteger(id) && g2.voiceBook.get(id) ? g2.voiceBook.clipPath(id) : null;
    if (!f || !existsSync(f)) return c.json({ error: "not_found" }, 404);
    const buf = readFileSync(f);
    return new Response(buf, { status: 200, headers: { "content-type": "audio/wav", "content-length": String(buf.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  });
  app.put("/g2/voices/heard/:id", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (!b || (b.name !== null && typeof b.name !== "string")) return c.json({ error: "bad_request" }, 400);
    return g2.voiceBook.setName(Number(c.req.param("id")), (b.name as string | null)?.slice(0, 20) ?? null) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });
  /** 샘플 소리(wav) — data 안 파일만, 번호 모양이 아니거나 없으면 404 */
  app.get("/g2/voices/:id/audio", (c) => {
    const f = g2.voices.audioPath(c.req.param("id"));
    if (!f) return c.json({ error: "not_found" }, 404);
    const buf = readFileSync(f);
    return new Response(buf, { status: 200, headers: { "content-type": "audio/wav", "content-length": String(buf.length), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
  });
  /** 이름 붙이기 {name: 글 | null} — null·빈 글이면 지움 */
  app.put("/g2/voices/:id", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (!b || (b.name !== null && typeof b.name !== "string")) return c.json({ error: "bad_request" }, 400);
    if (!g2.voices.setName(c.req.param("id"), b.name as string | null)) return c.json({ error: "not_found" }, 404);
    void g2.seedVoices();
    return c.json({ ok: true });
  });
  /** 소리 흐름(소리 상황 1단계): ?day=YYYY-MM-DD(한국 날짜, 없으면 오늘) — 1분 요약과 이어진 토막 */
  app.get("/g2/sounds", (c) => {
    const day = c.req.query("day") ?? localDay(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return c.json({ error: "bad_request" }, 400);
    return c.json(g2.soundDay(day));
  });
  /** 머문 곳(소리 상황 2단계 앞부분): ?day=YYYY-MM-DD — 위치 점 수와 머문 곳(이름은 아직 없음) */
  app.get("/g2/places", (c) => {
    const day = c.req.query("day") ?? localDay(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return c.json({ error: "bad_request" }, 400);
    return c.json(g2.placeDay(day));
  });
  /** 영어 자막 번역 켜기·끄기, 회의록 쓰기 켜기·끄기(liveNotes), 위쪽 줄 늘 켜 두기(screenAlways), 한 번 눌렀을 때 화면 보이는 초(screenSec 3~60), 글라스 화면 배치(옛 플러그인) */
  app.post("/g2/settings", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { translate?: unknown; layout?: unknown; screenSec?: unknown; screenAlways?: unknown; liveNotes?: unknown } | null;
    const okNotes = typeof b?.liveNotes === "boolean";
    const okTranslate = typeof b?.translate === "boolean";
    const okLayout = !!b?.layout && typeof b.layout === "object";
    const sec = b?.screenSec;
    const okScreen = typeof sec === "number" && Number.isInteger(sec) && sec >= SCREEN_SEC_RANGE.min && sec <= SCREEN_SEC_RANGE.max;
    const okAlways = typeof b?.screenAlways === "boolean";
    if ((!okTranslate && !okLayout && !okScreen && !okAlways && !okNotes) || (sec !== undefined && !okScreen) || (b?.screenAlways !== undefined && !okAlways) || (b?.liveNotes !== undefined && !okNotes))
      return c.json({ error: "bad_request" }, 400);
    if (okAlways) g2.setScreenAlways(b!.screenAlways as boolean, "me");
    if (okTranslate) g2.setTranslate(b!.translate as boolean, "me");
    if (okNotes) g2.setLiveNotes(b!.liveNotes as boolean, "me");
    if (okScreen) g2.setScreenSec(sec, "me");
    const layout = okLayout ? g2.setLayout(b!.layout, "me") : g2.layout();
    return c.json({ ok: true, layout });
  });
  /** 내 배치 i 에 지금 배치(또는 보낸 배치)를 이름과 함께 저장 */
  app.put("/g2/layout-slots/:i", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown; layout?: unknown } | null;
    const i = Number(c.req.param("i"));
    if (!Number.isInteger(i) || i < 0 || i >= LAYOUT_SLOTS) return c.json({ error: "bad_request" }, 400);
    const v: { name?: string; layout?: unknown } = {};
    if (typeof b?.name === "string") v.name = b.name;
    if (b?.layout && typeof b.layout === "object") v.layout = b.layout;
    return c.json({ ok: true, slots: g2.setLayoutSlot(i, v, "me") });
  });
  app.delete("/g2/layout-slots/:i", (c) => {
    const i = Number(c.req.param("i"));
    if (!Number.isInteger(i) || i < 0 || i >= LAYOUT_SLOTS) return c.json({ error: "bad_request" }, 400);
    return c.json({ ok: true, slots: g2.setLayoutSlot(i, null, "me") });
  });
  /** 상시 청취 대화(③): ?day=YYYY-MM-DD(한국 날짜, 기본 오늘) */
  app.get("/g2/conversations", (c) => {
    const d = c.req.query("day") ?? localDay(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return c.json({ error: "bad_request" }, 400);
    return c.json({ day: d, conversations: g2.listConversations(d) });
  });
  app.get("/g2/conversations/:id", (c) => {
    const r = g2.conversation(Number(c.req.param("id")));
    return r ? c.json(r) : c.json({ message: t("coreApi.talkNotFound") }, 404);
  });
  /** 사용자가 고른 남김/버림 — 모델 판단과 비교해 "남길 걸 버린 수"를 본다 */
  app.post("/g2/conversations/:id/label", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { label?: unknown } | null;
    const label = b?.label === "keep" || b?.label === "discard" ? b.label : b?.label === null ? null : undefined;
    if (label === undefined) return c.json({ error: "bad_request" }, 400);
    return g2.labelConversation(Number(c.req.param("id")), label, "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.talkNotFound") }, 404);
  });
  /**
   * 힌트 기록(실시간 비서 2단계 — docs/hint-tuning.md): 최근 것 먼저 + 설정.
   * ?score=good|ok|bad|none(안 매긴 것) ?scene=commitment|curious ?limit=1~500
   */
  app.get("/g2/hints", (c) => {
    const score = c.req.query("score");
    if (score !== undefined && !SCORE_FILTERS.has(score)) return c.json({ error: "bad_request" }, 400);
    const limit = c.req.query("limit") === undefined ? 300 : Number(c.req.query("limit"));
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) return c.json({ error: "bad_request" }, 400);
    const scene = c.req.query("scene");
    return c.json({
      hints: g2.suggestions.list({ limit, ...(score ? { score: score as HintScore | "none" } : {}), ...(scene ? { scene } : {}) }),
      settings: g2.suggestions.settings(),
      keepDays: { bare: KEEP_MS / 86_400_000, scored: KEEP_SCORED_MS / 86_400_000 },
    });
  });
  /** 여러 개에 한꺼번에 점수: {ids: number[], score: "good"|"ok"|"bad"|null} — null 이면 지움 */
  app.post("/g2/hints/score", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { ids?: unknown; score?: unknown } | null;
    const ids = Array.isArray(b?.ids) ? b.ids : null;
    const score = b?.score === null ? null : typeof b?.score === "string" && SCORES.has(b.score) ? (b.score as HintScore) : undefined;
    if (!ids || !ids.length || ids.length > 500 || !ids.every((x) => Number.isInteger(x)) || score === undefined) return c.json({ error: "bad_request" }, 400);
    return c.json({ ok: true, changed: g2.suggestions.score([...new Set(ids as number[])], score, "me") });
  });
  /** 기간별 잘했다/보통/못했다/안 매김 수: ?by=day|week ?from=YYYY-MM-DD ?to=YYYY-MM-DD ?scene= */
  app.get("/g2/hints/stats", (c) => {
    const by = c.req.query("by") ?? "week";
    const from = c.req.query("from");
    const to = c.req.query("to");
    const day = (d: string | undefined) => d === undefined || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
    if ((by !== "day" && by !== "week") || !day(from) || !day(to) || (from && to && from > to)) return c.json({ error: "bad_request" }, 400);
    // 한 번에 1년(주 53개·날 366개)까지
    if (from && to && Date.parse(to) - Date.parse(from) > 366 * 86_400_000) return c.json({ error: "bad_request" }, 400);
    const scene = c.req.query("scene");
    return c.json(g2.suggestions.stats({ by, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(scene ? { scene } : {}) }));
  });
  /** 점수별 예시(최근 것 먼저): ?per=1~50 ?scene= */
  app.get("/g2/hints/examples", (c) => {
    const per = c.req.query("per") === undefined ? 5 : Number(c.req.query("per"));
    if (!Number.isInteger(per) || per < 1 || per > 50) return c.json({ error: "bad_request" }, 400);
    return c.json(g2.suggestions.examples(per, c.req.query("scene")));
  });
  /** 힌트 설정: {glasses?: boolean, intervalMin?: 0~60, showSec?: 3~60} — 0 은 제한 없음. 장면별 켬/끔은 없앴다(2026-10-27, 띄울 수 있는 건 모두) */
  app.post("/g2/hints/settings", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { glasses?: unknown; intervalMin?: unknown; showSec?: unknown } | null;
    const okGlasses = typeof b?.glasses === "boolean";
    const okInterval = typeof b?.intervalMin === "number" && Number.isInteger(b.intervalMin) && b.intervalMin >= INTERVAL_RANGE.min && b.intervalMin <= INTERVAL_RANGE.max;
    const okShow = typeof b?.showSec === "number" && Number.isInteger(b.showSec) && b.showSec >= SHOW_SEC_RANGE.min && b.showSec <= SHOW_SEC_RANGE.max;
    if (
      (!okGlasses && !okInterval && !okShow) ||
      (b?.glasses !== undefined && !okGlasses) ||
      (b?.intervalMin !== undefined && !okInterval) ||
      (b?.showSec !== undefined && !okShow)
    )
      return c.json({ error: "bad_request" }, 400);
    return c.json({ ok: true, settings: g2.setHintSettings(b, "me") });
  });
  app.delete("/g2/devices/:id", (c) => (g2.revoke(c.req.param("id"), "me") ? c.json({ ok: true }) : c.json({ message: t("coreApi.deviceNotFound") }, 409)));
  return app;
}
