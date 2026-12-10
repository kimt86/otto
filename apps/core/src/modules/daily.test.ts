// 매일 질문 모듈 시험(O-29): 실제 모듈 목록으로 core 를 만들고 시계를 옮기며 tick·/api/daily 를 부른다.
// 알림 하루 둘·다시 알리지 않음, follow-up 상한, 위기·힘든 답, 무시 줄이기, 초안 → 기록 일기, 초안 7일 지움, 알게 된 것 → 기억.
// 시험 자료는 모두 가짜(가짜 목표·기록, 가짜 푸시 구독).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { addDays } from "../daily/context.ts";
import type { DailyModel } from "../daily/model.ts";
import { pushLead } from "../daily/service.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
let core: Core | null = null;
afterEach(async () => {
  for (const m of core?.modules ?? []) await m.close?.();
  core?.ctx.repo.db.close();
  core = null;
});

async function make(start: string) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-daily-"));
  const sent: Record<string, unknown>[] = [];
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "none.yaml") },
    modules: MODULES,
    now: () => now,
    pushSender: async (_s, payload) => void sent.push(JSON.parse(payload) as Record<string, unknown>),
    log: () => {},
  });
  const c = core;
  c.ctx.repo.upsertPushSubscription({ endpoint: "https://push.example.test/a", p256dh: "k", auth: "a", label: "가짜 폰" });
  const db = c.ctx.repo.db;
  const plan = c.ctx.services.get("plan")!;
  const { goal } = await plan.create({ text: "올해 체중 77kg 되기", level: "year" });
  c.ctx.repo.setKv(`plan.goal.obstacle.${goal.id}`, JSON.stringify({ if: "야근하고 늦게 들어온 날이면", then: "씻고 10분 스트레칭만 한다" }));
  const svc = c.ctx.services.get("daily")!;
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await c.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const at = (s: string) => {
    now = KST(s);
  };
  /**
   * 매일 질문을 실은 알림(O-29 알림 묶기): 브리핑·저녁 정리 푸시 본문이 그날 질문으로 시작하면 daily:<자리>:<날>,
   * 혼자 보낸 질문 알림(kind question)은 제 ref. 질문이 없는 리듬 푸시는 뺀다.
   */
  const questions = () => {
    const rows = db.prepare("SELECT kind, ref, body, day FROM notifications WHERE kind IN ('question', 'briefing', 'wrap') ORDER BY id").all() as { kind: string; ref: string; body: string; day: string }[];
    const out: { ref: string; kind: string; body: string }[] = [];
    for (const r of rows) {
      if (r.kind === "question") {
        out.push({ ref: r.ref, kind: r.kind, body: r.body });
        continue;
      }
      const slot = r.kind === "briefing" ? "morning" : "evening";
      const day = r.ref.slice(-10);
      const first = db.prepare("SELECT text FROM daily_asks WHERE day = ? AND slot = ? AND kind = 'question' ORDER BY seq LIMIT 1").get(day, slot) as { text: string } | undefined;
      if (first && r.body.startsWith(first.text)) out.push({ ref: `daily:${slot}:${day}`, kind: r.kind, body: r.body });
    }
    return out;
  };
  /** 리듬 스케줄러 한 차례(리듬 푸시 + 매일 질문 tick) */
  const tick = () => c.ctx.services.get("rhythm")!.scheduler.tick();
  /** 그날 나간 푸시 수(리듬·질문·그 밖 모두) */
  const pushCount = (day: string) => (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE day = ? AND folded_into IS NULL").get(day) as { n: number }).n;
  const workout = (day: string, title = "테니스") =>
    db.prepare("INSERT INTO rec_workout (date, kind, title, duration_s, created_at, updated_at) VALUES (?, 'other', ?, 3600, 'x', 'x')").run(day, title);
  /** 열린 질문에 모두 답(고르기면 첫 보기, 점수면 5, 글이면 짧은 답) — follow-up 까지 */
  const answerAll = async (slot: "morning" | "evening") => {
    for (let i = 0; i < 8; i++) {
      const v = (await call("GET", "/daily/today")).body.view;
      const open = (v[slot] as any[]).find((a) => a.status === "open");
      if (!open) return v;
      const body = open.form === "choice" ? { choice: open.choices.length > 1 && open.qid === "e13_feeling_word" ? 0 : 0 } : open.form === "scale" ? { text: "5" } : { text: "점심 먹고 보고서 정리할 때" };
      const r = await call("POST", `/daily/asks/${open.id}/answer`, body);
      expect(r.status).toBe(200);
    }
    return (await call("GET", "/daily/today")).body.view;
  };
  return { c, db, svc, call, at, questions, workout, answerAll, sent, goal, tick, pushCount };
}

describe("매일 질문", () => {
  it("아침 1개·저녁 2~3개, 알림은 하루 둘·다시 알리지 않음, follow-up 은 저녁 둘까지, 초안 → 확정 → 기록 일기", async () => {
    const t = await make("2026-12-14T07:29:00"); // 월요일
    await t.tick();
    expect(t.questions()).toEqual([]);
    t.at("2026-12-14T07:30:30");
    await t.tick();
    await t.tick();
    expect(t.questions().map((q) => q.ref)).toEqual(["daily:morning:2026-12-14"]);
    let v = (await t.call("GET", "/daily/today")).body.view;
    expect(v.morning).toHaveLength(1);
    expect(v.evening).toHaveLength(0);
    v = await t.answerAll("morning");
    expect(v.morning.filter((a: any) => a.kind === "followup").length).toBeLessThanOrEqual(1);
    expect(v.morning.every((a: any) => a.status === "answered")).toBe(true);

    t.workout("2026-12-14", "테니스");
    t.at("2026-12-14T21:30:10");
    await t.tick();
    expect(t.questions().map((q) => q.ref)).toEqual(["daily:morning:2026-12-14", "daily:evening:2026-12-14"]);
    // 알림 묶기(O-29): 질문은 브리핑·저녁 정리 푸시 맨 앞에 실리고, 따로 질문 푸시는 없다 → 그날 푸시 둘
    expect(t.questions().map((q) => q.kind)).toEqual(["briefing", "wrap"]);
    expect(t.questions()[1]!.body).toMatch(/^기록을 보면 오늘 테니스를 했어요.* \(질문 [23]개\) · /);
    expect(t.pushCount("2026-12-14")).toBe(2);
    v = (await t.call("GET", "/daily/today")).body.view;
    const qs = v.evening.filter((a: any) => a.kind === "question");
    expect(qs.length).toBeGreaterThanOrEqual(2);
    expect(qs.length).toBeLessThanOrEqual(3);
    expect(["choice", "scale"]).toContain(qs[0].form);
    v = await t.answerAll("evening");
    expect(v.evening.filter((a: any) => a.kind === "followup").length).toBeLessThanOrEqual(2);
    // 글 답에는 follow-up 이 붙거나 반영 한 문장이 붙는다. 보기만 고른 답은 반영 없이(「적어 둘게요」 되풀이 없음)
    for (const a of v.evening.filter((x: any) => x.kind === "question")) {
      const hasFollow = v.evening.some((x: any) => x.parentId === a.id);
      const chipOnly = a.choices.includes(a.answer);
      if (chipOnly && !hasFollow) expect(a.reflection ?? "").not.toMatch(/^적어 둘게요/);
      else expect(hasFollow || (typeof a.reflection === "string" && a.reflection.length > 0)).toBe(true);
    }

    // 30분 뒤 초안(알림 없음)
    t.at("2026-12-14T22:10:00");
    await t.tick();
    expect(t.questions()).toHaveLength(2);
    const d = (await t.call("GET", "/daily/diary/2026-12-14")).body.draft;
    expect(d.status).toBe("draft");
    expect(d.by).toBe("rules");
    expect(d.sentences.length).toBeGreaterThan(0);
    for (const s of d.sentences) {
      expect(s.refs.length).toBeGreaterThan(0);
      expect(["내 답", "기록", "들은 대화"]).toContain(s.label);
    }
    expect((await t.call("GET", "/daily/today")).body.view.draft).toMatchObject({ day: "2026-12-14", status: "draft" });

    // 사용자가 고쳐서 확정 → rec_diary(ext_id otto-daily:<날>)
    const edited = [...d.sentences.map((s: any) => ({ text: s.text, src: s.src, refs: s.refs })), { text: "내가 덧붙인 한 줄.", src: "answer", refs: [] }];
    const r = await t.call("POST", "/daily/diary/2026-12-14/confirm", { sentences: edited, mood: "🙂" });
    expect(r.status).toBe(200);
    const row = t.db.prepare("SELECT date, body_md, mood, tags, ext_id FROM rec_diary WHERE id = ?").get(r.body.diaryId) as Record<string, string>;
    expect(row).toMatchObject({ date: "2026-12-14", mood: "🙂", ext_id: "otto-daily:2026-12-14" });
    expect(row.body_md).toContain("내가 덧붙인 한 줄.");
    expect(JSON.parse(row.tags!)).toContain("매일 질문");
    // 다시 확정해도 같은 일기 하나(ext_id 로 고침), 확정한 초안을 고쳐 저장하는 것은 409
    expect((await t.call("POST", "/daily/diary/2026-12-14/confirm", {})).status).toBe(200);
    expect((await t.call("PUT", "/daily/diary/2026-12-14", { sentences: [{ text: "바꿈" }] })).status).toBe(409);
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM rec_diary").get()).toEqual({ n: 1 });
  });

  it("알림 묶기: 브리핑 초안이 없는 날은 질문 알림을 혼자 보낸다, 시각은 리듬을 따른다", async () => {
    const t = await make("2026-12-15T07:29:00"); // 화
    const sched = t.c.ctx.services.get("rhythm")!.scheduler;
    const before = sched.draftProvider();
    sched.setProvider({ draft: (kind, day) => (kind === "briefing" ? null : before.draft(kind, day)) });
    expect((await t.call("GET", "/daily/settings")).body.settings).toMatchObject({ morning: "07:30", evening: "21:30", linked: true });
    expect((await t.call("PUT", "/daily/settings", { morning: "06:00" })).status).toBe(400);
    t.at("2026-12-15T07:30:20");
    await t.tick();
    await t.tick();
    expect(t.questions().map((q) => `${q.kind} ${q.ref}`)).toEqual(["question daily:morning:2026-12-15"]);
    expect(t.pushCount("2026-12-15")).toBe(1);
    t.at("2026-12-15T21:30:20");
    await t.tick();
    expect(t.questions().map((q) => q.kind)).toEqual(["question", "wrap"]);
    expect(t.pushCount("2026-12-15")).toBe(2);
  });

  it("위기 낱말: 질문을 멈추고 도움 안내, 그날 초안은 만들지 않는다", async () => {
    const t = await make("2026-12-15T21:30:10");
    await t.tick();
    const v = (await t.call("GET", "/daily/today")).body.view;
    const first = v.evening[0];
    const r = await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "그냥 다 끝내고 싶고 죽고 싶어" });
    expect(r.body.crisis.join(" ")).toMatch(/109/);
    expect(r.body.crisis.join(" ")).toMatch(/1577-0199/);
    expect(r.body.followup).toBeNull();
    expect(r.body.view.evening.filter((a: any) => a.status === "open")).toEqual([]);
    expect(r.body.view.crisis).not.toBeNull();
    t.at("2026-12-15T23:00:30");
    await t.tick();
    const d = (await t.call("GET", "/daily/diary/2026-12-15")).body.draft;
    expect(d).toMatchObject({ status: "skipped", note: "오늘은 초안을 만들지 않았어요", sentences: [] });
    // 다음 날 아침은 한 줄 질문 하나만
    t.at("2026-12-16T07:30:10");
    await t.tick();
    expect(t.svc.asks("2026-12-16", "morning").map((a) => a.qid)).toEqual(["m13_gentle_line"]);
  });

  it("「그런 뜻이 아니었어요」: 위기 안내를 거두고 그날 질문을 다시 연다", async () => {
    const t = await make("2026-12-15T21:30:10");
    await t.tick();
    const first = (await t.call("GET", "/daily/today")).body.view.evening[0];
    const before = t.svc.asks("2026-12-15", "evening").length;
    await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "죽고 싶다 진짜 배고파서" });
    const r = await t.call("POST", "/daily/crisis/2026-12-15/undo");
    expect(r.status).toBe(200);
    expect(r.body.view.crisis).toBeNull();
    const ev = t.svc.asks("2026-12-15", "evening");
    expect(ev.length).toBe(before);
    expect(ev.filter((a) => a.status === "open").length).toBe(before - 1);
    expect(ev.every((a) => a.meta.closed !== "crisis")).toBe(true);
    expect((await t.call("POST", "/daily/crisis/2026-12-15/undo")).status).toBe(409);
  });

  it("거리두기 질문은 7일에 한 번 — 그 사이 힘든 날은 「오늘은 여기까지만 물을게요」로 닫는다", async () => {
    const t = await make("2026-12-15T21:30:10");
    await t.tick();
    let first = (await t.call("GET", "/daily/today")).body.view.evening[0];
    let r = await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "진짜 지쳤다" });
    expect(r.body.followup.qid).toBe("e28_distancing");
    t.at("2026-12-18T21:30:10");
    await t.tick();
    first = (await t.call("GET", "/daily/today")).body.view.evening[0];
    r = await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "오늘도 너무 힘들었다" });
    expect(r.body.followup).toBeNull();
    expect(r.body.ask.reflection).toBe("오늘은 여기까지만 물을게요.");
    expect(r.body.view.evening.filter((a: any) => a.status === "open")).toEqual([]);
    // 「안 힘들었다」는 힘든 날이 아니다
    t.at("2026-12-23T21:30:10");
    await t.tick();
    first = (await t.call("GET", "/daily/today")).body.view.evening[0];
    r = await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "별로 안 힘들었다" });
    expect(r.body.followup?.qid ?? "").not.toBe("e28_distancing");
    expect(r.body.ask.reflection ?? "").not.toBe("오늘은 여기까지만 물을게요.");
  });

  it("답 고치기: 보기를 잘못 눌렀으면 고치고, 손대지 않은 초안은 고친 답으로 다시 만든다", async () => {
    const t = await make("2026-12-14T21:30:10");
    await t.tick();
    await t.answerAll("evening");
    t.at("2026-12-14T23:00:10");
    await t.tick();
    const q = t.svc.asks("2026-12-14", "evening").find((a) => a.kind === "question" && a.choices.length > 1)!;
    const r = await t.call("PUT", `/daily/asks/${q.id}/answer`, { choice: 1 });
    expect(r.status).toBe(200);
    expect(r.body.ask.answer).toBe(q.choices[1]);
    const view = r.body.view.evening.find((a: any) => a.id === q.id);
    expect(view.edited).toBe(true);
    const d = t.svc.draftRow("2026-12-14")!;
    expect(d.sources.find((s) => s.id === `a${q.id}`)?.text ?? d.sources.map((s) => s.text).join("|")).toContain(q.choices[1]!);
    // 열린 질문·없는 보기는 고칠 수 없다
    expect((await t.call("PUT", `/daily/asks/${q.id}/answer`, { choice: 99 })).status).toBe(400);
  });

  it("아침은 늘 하나: 고를 질문이 다 쉬는 날은 한 줄 질문(보기 있음), 까닭은 로그", async () => {
    const t = await make("2026-12-20T09:00:10"); // 일요일
    const { BANK } = await import("../daily/bank.ts");
    const ins = t.db.prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, text, form, status, answer, created_at) VALUES ('2026-12-19', 'morning', ?, ?, 'question', 'q', 'short', 'answered', 'x', 'x')");
    BANK.filter((b) => b.slot === "morning").forEach((b, i) => ins.run(i + 1, b.id));
    await t.tick();
    const m = t.svc.asks("2026-12-20", "morning");
    expect(m.map((a) => a.qid)).toEqual(["m13_gentle_line"]);
    expect(m[0]!.choices.length).toBeGreaterThan(1);
  });

  it("답한 날엔 초안: 아침 답 + 저녁 「없었다」만 있어도 만든다", async () => {
    const t = await make("2026-12-19T23:00:10");
    const ins = t.db.prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, text, form, choices_json, status, answer, meta_json, created_at) VALUES ('2026-12-19', ?, 1, ?, 'question', 'q', 'choice', '[]', 'answered', ?, '{}', 'x')");
    ins.run("morning", "m07_done_one", "아이 수영 강습");
    ins.run("evening", "e42_easy_person", "없었다");
    const d = (await t.svc.build("2026-12-19"))!;
    expect(d.status).toBe("draft");
    expect(d.sentences.map((x) => x.text).join(" ")).toContain("편했던 사람이 없었다");
  });

  it("잠금 화면: 돈·사람·할 일 질문이 있는 날은 푸시에 글 없이 「저녁 질문 N개」", async () => {
    expect(pushLead("evening", [{ qid: "e21_spent_more", text: "오늘 회식에 4.8만 원을 썼어요. 그만한 값이었어요?" }, { qid: "e13_feeling_word", text: "기분은요?" }])).toBe("저녁 질문 2개");
    expect(pushLead("evening", [{ qid: "e13_feeling_word", text: "기분은요?" }, { qid: "e41_energy_up", text: "기운은요?" }])).toBe("기분은요? (질문 2개)");
  });

  it("힘든 답: 감정 낱말 하나 + 거리두기 질문 하나에서 멈춘다(「왜」 없음)", async () => {
    const t = await make("2026-12-15T21:30:10");
    await t.tick();
    const v = (await t.call("GET", "/daily/today")).body.view;
    const first = v.evening[0];
    const r = await t.call("POST", `/daily/asks/${first.id}/answer`, { text: "오늘 진짜 최악이었어, 애들한테 소리 질렀어" });
    expect(r.body.followup.qid).toBe("e28_distancing");
    expect(r.body.followup.text).not.toMatch(/왜/);
    const open = r.body.view.evening.filter((a: any) => a.status === "open");
    expect(open.map((a: any) => a.qid)).toEqual(["e28_distancing"]);
  });

  it("힘든 말이 follow-up 답에 나와도 거리두기 질문 하나(보기 없음, 글·받아쓰기)", async () => {
    const t = await make("2026-12-15T21:30:10");
    await t.tick();
    const first = t.svc.asks("2026-12-15", "evening")[0]!;
    // 첫 질문에 답한 뒤 그 follow-up 이 열린 상태를 만든다(은행 follow-up 이 붙을지는 답마다 달라 줄을 직접 넣는다)
    t.db.prepare("UPDATE daily_asks SET status = 'answered', answer = '보고서 넘김' WHERE id = ?").run(first.id);
    const fid = Number(
      t.db
        .prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, parent_id, text, form, choices_json, source, status, meta_json, created_at) VALUES ('2026-12-15', 'evening', ?, 'e27_good_thing.f', 'followup', ?, '그 일에는 뭐가 도왔을까요?', 'choice', '[\"미리 정해 뒀다\",\"시간이 있었다\"]', NULL, 'open', '{}', 'x')")
        .run(first.seq + 0.5, first.id).lastInsertRowid,
    );
    const r = await t.call("POST", `/daily/asks/${fid}/answer`, { text: "진짜 힘들었다 짜증났다" });
    expect(r.status).toBe(200);
    expect(r.body.followup.qid).toBe("e28_distancing");
    expect(r.body.followup.form).toBe("short");
    expect(r.body.followup.choices).toEqual([]);
    expect(r.body.followup.text).not.toMatch(/한 줄이면/);
    expect(r.body.followup.meta.hint).toBe("한 줄이면 충분해요.");
    expect(r.body.view.evening.find((a: any) => a.qid === "e28_distancing").hint).toBe("한 줄이면 충분해요.");
    expect(r.body.view.evening.filter((a: any) => a.status === "open").map((a: any) => a.qid)).toEqual(["e28_distancing"]);
  });

  it("무시 줄이기: 2일 → 1개, 3일 → 알림 없이 카드만, 7일 → 쉬기 물음, 「주 3회만」 → 월·수·금만", async () => {
    const t = await make("2026-12-01T21:30:10"); // 화
    const counts: Record<string, number> = {};
    const pushes = () => t.questions().filter((q) => q.ref.startsWith("daily:evening")).map((q) => q.ref.slice(-10));
    for (let i = 0; i < 8; i++) {
      const day = addDays("2026-12-01", i);
      t.at(`${day}T21:30:10`);
      await t.tick();
      counts[day] = t.svc.asks(day, "evening").length;
    }
    // 12-01·12-02 기본, 12-03(2일 무시) 1개, 12-04(3일) 1개·알림 없음, …, 12-08(7일) 쉬기 물음
    expect(counts["2026-12-03"]).toBe(1);
    expect(counts["2026-12-04"]).toBe(1);
    expect(pushes()).toContain("2026-12-03");
    expect(pushes()).not.toContain("2026-12-04");
    const pause = t.svc.asks("2026-12-08", "evening");
    expect(pause.map((a) => a.qid)).toEqual(["sys.pause"]);
    expect(pushes()).not.toContain("2026-12-08");
    const r = await t.call("POST", `/daily/asks/${pause[0]!.id}/answer`, { choice: 1 });
    expect(r.status).toBe(200);
    expect((await t.call("GET", "/daily/settings")).body.settings.mode).toBe("three");
    // 목(12-10) 저녁은 없음, 금(12-11)은 원래 수
    t.at("2026-12-10T21:30:10");
    await t.tick();
    expect(t.svc.asks("2026-12-10", "evening")).toHaveLength(0);
    t.at("2026-12-11T21:30:10");
    await t.tick();
    expect(t.svc.asks("2026-12-11", "evening").length).toBeGreaterThanOrEqual(2);
  });

  it("카드만 뜬 날에 답하면 그날 바로 원래 수로 채운다", async () => {
    const t = await make("2026-12-01T21:30:10");
    for (let i = 0; i < 4; i++) {
      t.at(`${addDays("2026-12-01", i)}T21:30:10`);
      await t.tick();
    }
    const ev = t.svc.asks("2026-12-04", "evening");
    expect(ev).toHaveLength(1);
    expect((await t.call("GET", "/daily/today")).body.view.why).toBe("알림 없이 카드만 둘게요");
    // 답(이어 물음이 붙으면 그것까지) — 열린 것이 없어야 채운다
    let open = ev[0];
    for (let g = 0; open && g < 3; g++) {
      const body = open.form === "choice" ? { choice: 0 } : open.form === "scale" ? { text: "5" } : { text: "그냥 그랬어" };
      expect((await t.call("POST", `/daily/asks/${open.id}/answer`, body)).status).toBe(200);
      open = t.svc.asks("2026-12-04", "evening").find((a) => a.status === "open" && a.kind === "followup");
    }
    const after = t.svc.asks("2026-12-04", "evening").filter((a) => a.kind === "question");
    expect(after.length).toBeGreaterThanOrEqual(2);
    expect(new Set(after.map((a) => a.qid)).size).toBe(after.length);
    expect((await t.call("GET", "/daily/today")).body.view.why).toBeNull();
  });

  it("쉬기 물음에 답이 없으면 쉬고, 월요일에 다시 시작을 한 번 묻는다", async () => {
    const t = await make("2026-12-01T21:30:10");
    for (let i = 0; i < 8; i++) {
      t.at(`${addDays("2026-12-01", i)}T21:30:10`);
      await t.tick();
    }
    expect(t.svc.asks("2026-12-08", "evening")[0]!.qid).toBe("sys.pause");
    // 수·목 — 쉬는 중
    t.at("2026-12-09T21:30:10");
    await t.tick();
    expect(t.svc.asks("2026-12-09", "evening")).toHaveLength(0);
    expect(t.svc.effectiveMode("2026-12-09")).toBe("paused");
    // 다음 월요일 아침: 다시 시작 물음
    t.at("2026-12-14T07:30:10");
    await t.tick();
    const m = t.svc.asks("2026-12-14", "morning");
    expect(m.map((a) => a.qid)).toEqual(["sys.restart"]);
    await t.call("POST", `/daily/asks/${m[0]!.id}/answer`, { choice: 0 });
    expect(t.svc.effectiveMode("2026-12-14")).toBe("on");
    t.at("2026-12-14T21:30:10");
    await t.tick();
    expect(t.svc.asks("2026-12-14", "evening").length).toBeGreaterThanOrEqual(2);
  });

  it("확정하지 않은 초안은 7일 뒤 지운다", async () => {
    const t = await make("2026-12-14T21:30:10");
    await t.tick();
    await t.answerAll("evening");
    t.at("2026-12-14T23:00:10");
    await t.tick();
    expect(t.svc.draftRow("2026-12-14")?.status).toBe("draft");
    t.at("2026-12-20T23:30:00");
    await t.tick();
    expect(t.svc.draftRow("2026-12-14")).toBeDefined();
    t.at("2026-12-22T00:00:00");
    await t.tick();
    expect(t.svc.draftRow("2026-12-14")).toBeUndefined();
  });

  it("모델 초안: 근거 없는 문장·넣은 감정은 버리고 원래 말로, 모델이 고른 틀린 id 는 규칙으로", async () => {
    const t = await make("2026-12-14T21:30:10");
    const fake: DailyModel = {
      name: "fake",
      pick: async () => ({ picks: ["없는-id", "또-없는-id"] }),
      follow: async () => ({ ask: false, reflection: "대단해요!" }),
      diary: async (i) => ({
        sentences: [
          { text: "오늘은 정말 뿌듯하고 소중한 하루였다.", refs: [i.sources[0]!.id] },
          { text: "팀장님께 칭찬을 받았다.", refs: [] },
        ],
      }),
    };
    t.svc.setModel(fake);
    await t.tick();
    const v = await t.answerAll("evening");
    // 빈 칭찬 반영은 가드에 걸려 규칙 반영
    for (const a of v.evening) if (a.reflection) expect(a.reflection).not.toMatch(/대단/);
    expect(v.evening.length).toBeGreaterThanOrEqual(2);
    const d = (await t.svc.build("2026-12-14"))!;
    expect(d.by).toBe("model");
    expect(d.note).toMatch(/원래 말/);
    const text = d.sentences.map((s) => s.text).join(" ");
    expect(text).not.toMatch(/뿌듯|소중|칭찬/);
    expect(d.sentences.every((s) => s.refs.length > 0)).toBe(true);
  });

  it("알게 된 것: 일요일에 후보, 「맞아요」만 기억에, 「아니에요」는 안 넣음", async () => {
    const t = await make("2026-12-20T21:30:00"); // 일요일
    const ins = t.db.prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, text, form, status, answer, created_at) VALUES (?, ?, 1, ?, 'question', 'q', 'short', 'answered', ?, 'x')");
    // 요일마다 3일(월 3·목 3), 운동한 날 3일·안 한 날 3일
    for (const [d, a] of [["2026-11-23", "4"], ["2026-11-30", "3"], ["2026-12-07", "4"], ["2026-11-26", "7"], ["2026-12-03", "8"], ["2026-12-10", "7"]] as const) ins.run(d, "morning", "m06_energy", a);
    for (const d of ["2026-12-14", "2026-12-16", "2026-12-18"]) {
      ins.run(d, "evening", "e13_feeling_word", d === "2026-12-18" ? "지침" : "홀가분");
      t.workout(d);
    }
    for (const d of ["2026-12-15", "2026-12-17", "2026-12-19"]) ins.run(d, "evening", "e13_feeling_word", d === "2026-12-17" ? "홀가분" : "지침");
    // 위기로 닫힌 답은 재료가 아니다
    t.db.prepare("INSERT INTO daily_asks (day, slot, seq, qid, kind, text, form, status, answer, meta_json, created_at) VALUES ('2026-12-13', 'morning', 1, 'm06_energy', 'question', 'q', 'scale', 'answered', '1', '{\"closed\":\"crisis\"}', 'x')").run();
    await t.tick();
    const list = (await t.call("GET", "/daily/today")).body.view.insights as any[];
    expect(list.length).toBeGreaterThanOrEqual(2);
    const energy = list.find((x) => x.key.startsWith("energy-low"))!;
    const mood = list.find((x) => x.key.startsWith("mood-workout"))!;
    expect(mood.sensitive).toBe(true);
    const a = await t.call("POST", `/daily/insights/${energy.id}/accept`, { text: "월요일 아침엔 에너지가 낮은 편이다" });
    expect(a.body.insight.status).toBe("accepted");
    const fact = t.db.prepare("SELECT text, source_type, source_id FROM memory_facts WHERE id = ?").get(a.body.insight.factId) as Record<string, string>;
    expect(fact).toMatchObject({ text: "월요일 아침엔 에너지가 낮은 편이다", source_type: "daily_question" });
    expect((await t.call("POST", `/daily/insights/${mood.id}/reject`)).body.insight.status).toBe("rejected");
    expect(t.db.prepare("SELECT COUNT(*) AS n FROM memory_facts WHERE source_type = 'daily_question'").get()).toEqual({ n: 1 });
    expect(energy.basis).toMatch(/6일/);
    // 정한 key 는 8주 쉰다 — 다음 일요일에 같은 후보가 다시 나오지 않는다
    t.at("2026-12-27T21:30:00");
    await t.tick();
    const next = t.svc.insights("proposed");
    expect(next.some((x) => x.key === energy.key || x.key === mood.key)).toBe(false);
    // 「맞아요」 한 것은 고르기에 쓴다
    expect(t.svc.knownKeys()).toContain(energy.key);
    // 넘김
    t.db.prepare("INSERT INTO daily_insights (week, key, text, basis, sensitive, status, created_at) VALUES ('2026-12-21', 'x-test', 't', 'b', 0, 'proposed', 'x')").run();
    const id = t.svc.insights("proposed").find((x) => x.key === "x-test")!.id;
    expect((await t.call("POST", `/daily/insights/${id}/pass`)).body.insight.status).toBe("passed");
  });
});
