// 프로젝트 모듈(U20): 프로젝트 1급 서비스·API /api/projects·도구.
// - setup: ProjectsService 를 만들고, 지금 세션으로 프로젝트를 한 번 잇고(DB 만), cc.session_updated 를 구독해 세션이 보이면
//   저절로 만든다(버스 구독은 타이머·바깥 호출이 아니라 OTTO_BACKGROUND=off 에서도 돈다).
//   도구: 묶음 "projects"(project_list·project_create)를 등록하고, cc 묶음(claude_code)에 cc_projects 를 붙인다.
// i18n-ignore — 모듈 차례 불변식(로그)
//   cc 모듈 뒤에 와야 한다(cc 서비스·relay·cc 도구 묶음).
// - 상태 문서(요약·진행 한 줄): relay status.doc 으로 읽고, relay 가 못 읽으면(끊김·옛 relay·없는 호스트) core 맥의 같은 폴더를 읽는다.
import type { StatusDocReply } from "../cc/hub.ts";
import { ProjectRouter } from "../cc/route.ts";
import { CC_GROUP } from "../cc/tools.ts";
import type { OttoModule } from "../core.ts";
import { projectsRoutes } from "../api/projects.ts";
import { ProjectsService, readLocalStatusDoc } from "../projects/service.ts";
import { ccProjectsTool, PROJECTS_GROUP, PROJECTS_GUIDE, projectTools } from "../projects/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 프로젝트 1급(U20) — 할 일·맡긴 일·회의록·시키기가 프로젝트를 찾을 때 */
    projects: ProjectsService;
  }
}

export function createProjectsModule(): OttoModule {
  let projects: ProjectsService | null = null;
  let unsubscribe: (() => void) | null = null;
  return {
    name: "projects",
    setup(ctx) {
      const { repo, bus, services, log } = ctx;
      const cc = services.get("cc");
      const hub = services.get("cc.hub");
      const agent = services.get("agent");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!cc || !hub || !agent) throw new Error("projects 모듈은 agent·cc 모듈 뒤에 와야 한다");
      const statusDoc = async (host: string, dir: string): Promise<StatusDocReply> => {
        const r = await hub.statusDoc(host, dir).catch((e: unknown): StatusDocReply => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
        if (r.ok) return r;
        const local = readLocalStatusDoc(dir);
        return local.ok ? local : r;
      };
      projects = new ProjectsService({ repo, bus, sessions: () => cc.sessions(), statusDoc, displayName: (s) => cc.displayName(s) });
      try {
        projects.syncAll();
      } catch (e) {
        log(`프로젝트 첫 잇기 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
      const p = projects;
      unsubscribe = p.attachBus(bus, (h, id) => cc.session(h, id), log);
      agent.tools.registerTools(PROJECTS_GROUP, projectTools(p), { guide: PROJECTS_GUIDE });
      agent.tools.addTools(CC_GROUP, [ccProjectsTool(p)]);
      services.provide("projects", p);
    },
    routes: {
      web(ctx) {
        const cc = ctx.services.get("cc")!;
        const summarizer = ctx.services.get("cc.summarizer");
        return projectsRoutes(projects!, {
          repo: ctx.repo,
          // 프로젝트에 시키기: 상황 줄과 같은 light 모델(CcSummarizer) — 열쇠가 없으면 늘 대신 고르기(최근 세션 3개)
          router: new ProjectRouter({ ask: summarizer ? (system: string, prompt: string) => summarizer.askRoute("project", system, prompt) : null }),
          sessions: () => cc.sessions(),
          displayName: (s) => cc.displayName(s),
        });
      },
    },
    close() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

export const projectsModule = createProjectsModule();
