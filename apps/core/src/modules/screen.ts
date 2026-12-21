// 화면 모듈(O-76 「하나의 OTTO」) — 위쪽 탭(kv otto.tabs)·대화 안 문서(data/otto-docs)·비서 도구 묶음 screen·/api/tabs·/api/docs.
//   - DB 표를 더하지 않는다. 버스 tabs.updated(탭이 바뀜)·docs.updated(문서가 바뀜)로 열린 화면이 바로 따라온다.
//   - background: 켠 뒤 AUTO_FIRST_MS, 그다음 AUTO_EVERY_MS 마다 가장 활발한 프로젝트 하나를 탭으로(모델 없이 — screen/tabs.ts auto).
//   projects·pages 서비스로 탭 이름을 풀므로 그 뒤. 두 서비스가 없으면 그 종류의 탭만 못 연다.
import path from "node:path";
import { screenRoutes } from "../api/screen.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { t } from "../i18n.ts";
import { DOCS_DIR, DocStore } from "../screen/docs.ts";
import { TabStore } from "../screen/tabs.ts";
import { SCREEN_GROUP, SCREEN_GUIDE, screenTools } from "../screen/tools.ts";

export const AUTO_FIRST_MS = 20_000;
export const AUTO_EVERY_MS = 2 * 60_000;
export const DOCS_EVENT = "docs.updated";

export interface ScreenService {
  tabs: TabStore;
  docs: DocStore;
  changed(id: string, why: string): void;
}

declare module "../core.ts" {
  interface ServiceMap {
    screen: ScreenService;
  }
}

/** 한 차례: 프로젝트를 보고 활발한 하나를 올린다 */
export async function autoTab(ctx: Pick<CoreCtx, "services">, tabs: TabStore): Promise<string | null> {
  const projects = ctx.services.get("projects");
  if (!projects) return null;
  const b = await projects.list();
  const cands = [...b.projects, ...b.quietOver30d].map((p) => ({ id: p.id, lastAt: p.lastAt, busy: p.counts.working + p.counts.needsYou + p.counts.waiting }));
  return tabs.auto(cands, t("coreAgent.tabAutoWhy"));
}

export const screenModule: OttoModule = {
  name: "screen",
  setup(ctx) {
    const docs = new DocStore(path.join(ctx.cfg.dataDir, DOCS_DIR));
    const tabs = new TabStore({
      repo: ctx.repo,
      bus: ctx.bus,
      names: {
        project: (id) => {
          const p = ctx.services.get("projects")?.get(id);
          return p && !p.archived_at ? p.name : undefined;
        },
        page: (id) => (/^\d{1,9}$/.test(id) ? ctx.services.get("pages")?.pages.resolve(Number(id))?.title : undefined),
        doc: (id) => docs.get(id)?.title,
      },
    });
    const changed = (id: string, why: string) => void ctx.bus.publish(DOCS_EVENT, { id, why });
    ctx.services.provide("screen", { tabs, docs, changed });
    const lastUser = ctx.repo.db.prepare("SELECT created_at AS at FROM messages WHERE thread_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 1");
    ctx.services
      .get("agent")
      ?.tools.registerTools(SCREEN_GROUP, screenTools({ tabs, docs, changed, lastUserAt: (id) => (lastUser.get(id) as { at: string } | undefined)?.at ?? null }), { guide: SCREEN_GUIDE });
  },
  routes: {
    web(ctx) {
      return screenRoutes(ctx.services.get("screen")!);
    },
  },
  background(ctx) {
    const { tabs } = ctx.services.get("screen")!;
    const tick = () => void autoTab(ctx, tabs).catch((e: unknown) => ctx.log(`[screen] 저절로 탭 실패: ${e instanceof Error ? e.message : String(e)}`));
    const first = setTimeout(tick, AUTO_FIRST_MS);
    const every = setInterval(tick, AUTO_EVERY_MS);
    first.unref();
    every.unref();
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  },
};
