// 「프로젝트에 시키기」 모듈(U42a): 서비스 "projects.dispatch"·"projects.oneline" 과 API POST /api/projects/:id/dispatch·/api/dispatch·
// GET /api/projects/:id/oneline 을 붙인다. 프로젝트(projects)·코드 세션(cc)·맡긴 일(aside) 서비스를 잇기만 하므로 그 뒤(modules/index.ts 끝).
// - 모델: cc 상황 줄과 같은 light 모델(CcSummarizer.askRoute — 열쇠가 없으면 null). 규칙이 못 가른 글·요약 없는 프로젝트의 한 줄에만 부른다.
// - 보내기: 사용자가 입력칸에서 직접 시킨 것만(actor me) — cc.sendPrompt·startSession(actor me, 감사 로그) / aside.start.
//   비서가 시킬 때(actor agent)는 승인 카드(cc.proposePrompt·proposeStartSession) — 이번 단위는 도구를 등록하지 않는다(서비스만).
// - setup 에서 바깥을 건드리지 않는다(모델·relay 는 요청이 올 때만).
import path from "node:path";
import { askOnce } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { dispatchRoutes, type BriefRouteView, type OneLineView } from "../api/dispatch.ts";
import { CcError } from "../cc/service.ts";
import { ProjectRouter, routeActivity, type RouteSession } from "../cc/route.ts";
import type { OttoModule } from "../core.ts";
import { askDispatchModel, DispatchService, type DispatchProject, type DispatchProjects } from "../projects/dispatch.ts";
import { BriefService } from "../projects/brief.ts";
import { briefMaterial } from "../projects/brief-material.ts";
import { OneLineService } from "../projects/oneline.ts";
import type { ProjectRow, ProjectsService } from "../projects/service.ts";
import { TaskError } from "../tasks/service.ts";
import { hasBrain } from "../brain/router.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 프로젝트에 시키기(U42a) — 웹 시키기 화면(U42b)·뒤에 붙일 비서 도구 */
    "projects.dispatch": DispatchService;
    /** 요약 없는 프로젝트의 OTTO 한 줄(U42a, 캐시) — 프로젝트 방(U42b) */
    "projects.oneline": OneLineService;
    /** 프로젝트 방 「지금 상황」(O-30, 캐시) */
    "projects.brief": BriefService;
  }
}

/** 프로젝트 줄 → 시키기 꼴(별칭 = 저장소 폴더 이름·워크스페이스 이름) */
function toDispatchProject(projects: ProjectsService, p: ProjectRow): DispatchProject {
  const repos = projects.repos(p.id);
  const aliases = [...new Set(repos.flatMap((r) => [path.basename(r.path), r.workspace ?? ""]).filter((a) => a && a.toLowerCase() !== p.name.toLowerCase()))];
  return { id: p.id, name: p.name, archived: !!p.archived_at, aliases, repos: repos.map((r) => ({ host: r.host, path: r.path })), summary: p.summary?.split("\n")[0] ?? null };
}

export function createDispatchModule(): OttoModule {
  let dispatch: DispatchService | null = null;
  let oneline: OneLineService | null = null;
  let brief: BriefService | null = null;
  return {
    name: "dispatch",
    setup(ctx) {
      const { cfg, repo, bus, services, log } = ctx;
      const projects = services.get("projects");
      const cc = services.get("cc");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!projects || !cc) throw new Error("dispatch 모듈은 projects·cc 모듈 뒤에 와야 한다");
      const aside = services.get("aside") ?? null;
      const summarizer = services.get("cc.summarizer");
      const ask = (target: string) => (summarizer ? (system: string, prompt: string) => summarizer.askRoute(target, system, prompt) : null);

      const all = () => (repo.db.prepare("SELECT * FROM projects ORDER BY archived_at IS NOT NULL, last_active_at DESC").all() as unknown as ProjectRow[]).map((p) => toDispatchProject(projects, p));
      const port: DispatchProjects = {
        find(key) {
          const p = projects.find(key);
          if (p) return toDispatchProject(projects, p);
          // 이름이 아니면 저장소 폴더 이름·워크스페이스 이름 — 하나로 정해질 때만(보관 안 한 것 먼저)
          const k = key.trim().toLowerCase();
          const hit = all().filter((x) => x.aliases.some((a) => a.toLowerCase() === k));
          const live = hit.filter((x) => !x.archived);
          const pick = live.length ? live : hit;
          return pick.length === 1 ? pick[0]! : null;
        },
        all,
        sessions(projectId) {
          // api/projects.ts 「route」 와 같은 길: 지금 세션을 잇고 그 프로젝트 것만(호스트 연결 포함)
          projects.syncAll();
          return cc
            .sessions()
            .filter((s) => projects.projectOf(s) === projectId)
            .map((s): RouteSession => ({ ...s, name: cc.displayName(s) }));
        },
      };
      const routeAsk = ask("project");
      dispatch = new DispatchService({
        projects: port,
        connected: (h) => cc.hosts().some((x) => x.name === h && x.connected),
        router: new ProjectRouter({ ask: routeAsk }),
        model: summarizer ? askDispatchModel(ask("dispatch")!) : null,
        cc: {
          async sendPrompt(host, sessionId, text, actor) {
            const r = await cc.sendPrompt(host, sessionId, text, actor);
            // 사용자가 시킨 것 → 끝남·막힘은 OTTO 가 보고(api/otto.ts send-to-session 과 같음)
            if (r.ok) bus.publish("cc.managed", { host, sessionId, why: "direct" });
            return r.ok ? { ok: true } : { ok: false, error: r.error };
          },
          async startSession(host, cwd, o, actor) {
            const r = await cc.startSession(host, cwd, o, actor);
            if (!r.ok) return { ok: false, error: r.error };
            if (r.sessionId) bus.publish("cc.managed", { host, sessionId: r.sessionId, why: "direct" });
            return { ok: true, sessionId: r.sessionId, pane: r.pane, ...(r.note ? { note: r.note } : {}) };
          },
          proposePrompt: (threadId, host, sessionId, text) => cc.proposePrompt(threadId, host, sessionId, text),
          proposeStartSession: (threadId, host, cwd, name, prompt) => cc.proposeStartSession(threadId, host, cwd, name, prompt),
        },
        aside: aside ? { start: (text, account, opts) => aside.start(text, account, opts ?? {}) } : null,
        audit: (actor, action, target, detail) => repo.audit(actor, action, target, detail),
        log,
      });
      oneline = new OneLineService({ getKv: (k) => repo.getKv(k), setKv: (k, v) => repo.setKv(k, v), ask: ask("oneline") });
      services.provide("projects.dispatch", dispatch);
      services.provide("projects.oneline", oneline);
      // 「지금 상황」: chat 등급 모델 한 번(열쇠가 없으면 규칙 문장만). 시험(OTTO_TEST_MODE)·뒤 작업 끔이어도 요청이 올 때만 부른다
      const dirs = agentDirs(cfg);
      const askBrief = hasBrain(cfg, "light")
        ? (system: string, prompt: string) => askOnce({ model: modelFor(cfg, "brief"), cwd: dirs.workDir, env: childEnv(cfg, dirs.configDir), timeoutMs: 90_000 }, system, prompt)
        : null;
      brief = new BriefService({ getKv: (k) => repo.getKv(k), setKv: (k, v) => repo.setKv(k, v), ask: askBrief, ownerName: cfg.ownerName, log });
      projects.setBriefPeek((id) => brief!.peekFirst(id));
      services.provide("projects.brief", brief);
    },
    routes: {
      web(ctx) {
        const projects = ctx.services.get("projects")!;
        const aside = ctx.services.get("aside");
        const one = oneline!;
        const oneLine = async (key: string): Promise<OneLineView | null> => {
          const room = await projects.room(key);
          if (!room) return null;
          if (room.summary?.lines.length) return { projectId: room.id, summary: room.summary.lines, oneLine: null, from: "doc" };
          const prompts = [...projects.sessionsOf(room.id)]
            .sort((a, b) => routeActivity(b) - routeActivity(a))
            .map((s) => s.lastPrompt?.trim() || s.name || "")
            .filter(Boolean);
          const tasks = aside ? aside.byProject(room.id, 5).map((c) => c.title) : [];
          const line = await one.line(room.id, { name: room.name, repos: room.repos.map((r) => path.basename(r.path)), prompts, tasks });
          return { projectId: room.id, summary: null, oneLine: line, from: line ? "otto" : null };
        };
        const meetings = ctx.services.get("meetings");
        const cc = ctx.services.get("cc");
        const briefOf = async (key: string, force: boolean): Promise<BriefRouteView | null> => {
          const p = projects.find(key);
          if (!p) return null;
          const repos = projects.repos(p.id);
          let doc: BriefRouteView["doc"] = null;
          const view = await brief!.view(
            p.id,
            async () => {
              const m = await briefMaterial({
                name: p.name,
                repos,
                isLocal: ctx.services.get("projects.isLocal") ?? (() => false),
                sessions: projects.sessionsOf(p.id),
                displayName: (s) => (cc ? cc.displayName(s) : s.name ?? s.sessionId.slice(0, 8)),
                doc: () => projects.statusDocText(p.id),
                tasks: aside ? () => aside.byProject(p.id, 5) : undefined,
                notes: meetings ? () => meetings.projectNotes(p.id, 5) : undefined,
              });
              doc = m.doc;
              return m;
            },
            { force },
          );
          return { projectId: p.id, ...view, doc };
        };
        return dispatchRoutes({
          dispatch: dispatch!,
          brief: briefOf,
          oneLine,
          mapError: (e) => (e instanceof TaskError ? { status: e.status, message: e.message } : e instanceof CcError ? { status: 409, message: e.message } : null),
        });
      },
    },
  };
}

export const dispatchModule = createDispatchModule();
