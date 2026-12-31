// 프로젝트 모듈(U20): 프로젝트 1급 서비스·API /api/projects·도구.
// - setup: ProjectsService 를 만들고, 지금 세션으로 프로젝트를 한 번 잇고(DB 만), cc.session_updated 를 구독해 세션이 보이면
//   저절로 만든다(버스 구독은 타이머·바깥 호출이 아니라 OTTO_BACKGROUND=off 에서도 돈다).
//   도구: 묶음 "projects"(project_list·project_create)를 등록하고, cc 묶음(claude_code)에 cc_projects 를 붙인다.
// i18n-ignore — 모듈 차례 불변식(로그)
//   cc 모듈 뒤에 와야 한다(cc 서비스·relay·cc 도구 묶음).
// - 상태 문서(요약·진행 한 줄): relay status.doc 으로 읽고, 이 맥의 relay 가 못 읽으면(끊김·옛 relay) core 가 그 폴더를 읽는다.
//   다른 기기의 경로는 여기서 읽지 않는다(projects/local-host.ts) — 이 맥에 같은 경로가 있으면 남의 글이 그 프로젝트의 요약이 된다.
import { CAP_REPO_ROOT } from "@otto/shared";
import type { StatusDocReply } from "../cc/hub.ts";
import { ProjectRouter } from "../cc/route.ts";
import { CC_GROUP } from "../cc/tools.ts";
import type { OttoModule } from "../core.ts";
import { projectsRoutes } from "../api/projects.ts";
import { localHostOf } from "../projects/local-host.ts";
import { ProjectsService, readLocalStatusDoc } from "../projects/service.ts";
import { ccProjectsTool, PROJECTS_GROUP, PROJECTS_GUIDE, projectTools } from "../projects/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 프로젝트 1급(U20) — 할 일·맡긴 일·회의록·시키기가 프로젝트를 찾을 때 */
    projects: ProjectsService;
    /** 그 호스트가 core 가 도는 이 맥인가(모르면 false) — 폴더를 여기서 바로 읽어도 되는지 */
    "projects.isLocal": (host: string) => boolean;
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
      // machines 모듈은 맨 뒤에 켜지므로 부를 때마다 찾는다
      const isLocal = localHostOf({
        getKv: (k) => repo.getKv(k),
        setKv: (k, v) => repo.setKv(k, v),
        connected: () => cc.hosts().filter((h) => h.connected).map((h) => h.name),
        machineIdOf: (h) => services.get("machines")?.machineIdOf(h),
      });
      services.provide("projects.isLocal", isLocal);
      const statusDoc = async (host: string, dir: string): Promise<StatusDocReply> => {
        const near = isLocal(host); // 붙어 있을 때 물어 두어야 이 맥의 이름이 남는다(꺼진 뒤에 쓴다)
        const r = await hub.statusDoc(host, dir).catch((e: unknown): StatusDocReply => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
        if (r.ok || !near) return r;
        const local = readLocalStatusDoc(dir);
        return local.ok ? local : r;
      };
      projects = new ProjectsService({ repo, bus, sessions: () => cc.sessions(), statusDoc, displayName: (s) => cc.displayName(s), isLocal, connected: (h) => hub.isConnected(h), tellsRepo: (h) => hub.hasCap(h, CAP_REPO_ROOT) });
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
