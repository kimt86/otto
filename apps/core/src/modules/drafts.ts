// 아티팩트(시안 게시판) 모듈(U40): 같은 맥의 Claude 세션이 scripts/draft.mjs 로 data/drafts/ 에 쓰고, core 는 읽기만 한다.
// - setup: DraftStore(data/drafts)·DraftPreviews(data/draft-previews — 원본 폴더 밖) 를 만든다. 바깥을 건드리지 않음.
// - routes: web /api/drafts·/api/drafts/:id·/api/drafts/:id/v/:n/:name(읽기만, 경로 모양이 틀리면 400).
// - background: 켤 때 미리보기 살피기(ffmpeg) + 5초마다 폴더 도장(stamp)이 바뀌면 버스 drafts.updated 와 미리보기 다시 살피기.
//   OTTO_BACKGROUND=off 면 안 돈다(ffmpeg 하위 프로세스·타이머).
// - 환경: OTTO_DRAFTS=off 면 모듈 끔, OTTO_FFMPEG·OTTO_FFPROBE(기본 /opt/homebrew/bin/…). core 가 모듈에 env 를 주지 않으므로
//   createDraftsModule(env) 로 시험이 바꾼다(기본 process.env).
import path from "node:path";
import { draftRoutes } from "../api/drafts.ts";
import type { OttoModule } from "../core.ts";
import { DraftPreviews, previewsDirOf } from "../draft-previews.ts";
import { DraftStore } from "../drafts.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 아티팩트 저장소(U40) — data/drafts 읽기만 */
    drafts: DraftStore;
    /** 아티팩트 미리보기판(U40) — data/draft-previews */
    "drafts.previews": DraftPreviews;
  }
}

/** 아티팩트 폴더: data/drafts(scripts/draft.mjs 가 쓰는 곳과 같음 — OTTO_DATA_DIR 기준) */
export const draftsDirOf = (dataDir: string) => path.join(dataDir, "drafts");

export function createDraftsModule(env: NodeJS.ProcessEnv = process.env): OttoModule {
  const enabled = env.OTTO_DRAFTS !== "off";
  return {
    name: "drafts",
    setup(ctx) {
      if (!enabled) return;
      const store = new DraftStore(draftsDirOf(ctx.cfg.dataDir));
      const previews = new DraftPreviews({
        store,
        dir: previewsDirOf(ctx.cfg.dataDir),
        ffmpeg: env.OTTO_FFMPEG ?? "/opt/homebrew/bin/ffmpeg",
        ffprobe: env.OTTO_FFPROBE ?? "/opt/homebrew/bin/ffprobe",
        log: ctx.log,
      });
      ctx.services.provide("drafts", store);
      ctx.services.provide("drafts.previews", previews);
    },
    routes: enabled ? { web: (ctx) => draftRoutes(ctx.services.get("drafts")!, ctx.services.get("drafts.previews")) } : {},
    background(ctx) {
      const store = ctx.services.get("drafts");
      const previews = ctx.services.get("drafts.previews");
      if (!store || !previews) return;
      const scan = () => {
        try {
          previews.scan();
        } catch (e) {
          ctx.log(`아티팩트 미리보기 살피기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      };
      scan();
      let stamp = store.stamp();
      const t = setInterval(() => {
        try {
          const s = store.stamp();
          if (s !== stamp) {
            stamp = s;
            ctx.bus.publish("drafts.updated", {});
            scan();
          }
        } catch (e) {
          ctx.log(`아티팩트 폴더 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      }, 5_000);
      t.unref();
      return () => clearInterval(t);
    },
  };
}

export const draftsModule: OttoModule = createDraftsModule();
