// 영상 글 모듈(U25): 구독 채널 새 영상 목록·글 만들기·API /api/videos 와 기록 레지스트리의 「영상 글」 앱.
// - setup: VideoBlog 를 만들고 레지스트리에 앱을 더한다(바깥을 건드리지 않음). 기록 모듈(U22) 뒤에 와야 한다.
// - background: 채널 첫 가져오기(init)·15초 틱(채널 일정 확인·글 만들기 차례). OTTO_BACKGROUND=off 면 안 돈다(yt-dlp·모델 호출).
// - 환경: OTTO_VIDEOS=off 면 모듈 끔, OTTO_VIDEO_BLOG_DIR(글 폴더, 기본 ~/video-blog), OTTO_AKADIV_DIR(처음 한 번 채널 가져오기, 읽기만).
//   core 가 모듈에 env 를 주지 않으므로 createVideosModule({env}) 로 시험이 바꾼다(기본 process.env).
// - 상태 파일은 data/videos/ 그대로(channels.json·latest.json·runs.json·jobs.json·thumbs).
import os from "node:os";
import path from "node:path";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { videoRoutes } from "../api/videos.ts";
import type { OttoModule } from "../core.ts";
import type { RecordAppDef } from "../records/registry.ts";
import { sdkVideoModel } from "../videos/claude.ts";
import { VideoBlog } from "../videos/service.ts";
import { transcribeFile } from "../videos/soniox-file.ts";
import { runYtDlp } from "../videos/youtube.ts";
import { t as tr } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 영상 글(U25) — 계획 셈(U26)이 countPosts 로 기간 안 글 수를 센다 */
    videos: VideoBlog;
  }
}

/** 기록 앱 「영상 글」: 저장 표가 없다(글은 글 폴더, 상태는 data/videos) — 레지스트리에만 있다 */
export const VIDEO_APP: RecordAppDef = {
  app: "videos",
  get label() {
    return tr("coreApi.videoAppLabel");
  },
  icon: "video",
  dateField: "created",
  titleField: "title",
  fields: [
    {
      key: "title", col: "title", type: "text",
      get label() {
        return tr("coreApi.videoFieldTitle");
      },
    },
    {
      key: "group", col: "group_name", type: "text",
      get label() {
        return tr("coreApi.videoFieldChannel");
      },
    },
    {
      key: "url", col: "url", type: "url",
      get label() {
        return tr("coreApi.videoFieldUrl");
      },
    },
    {
      key: "published", col: "published", type: "date",
      get label() {
        return tr("coreApi.videoFieldPublished");
      },
    },
    {
      key: "created", col: "created", type: "date",
      get label() {
        return tr("coreApi.videoFieldCreated");
      },
    },
    {
      key: "summary", col: "summary", type: "longtext",
      get label() {
        return tr("coreApi.videoFieldSummary");
      },
    },
  ],
};

export function createVideosModule(env: NodeJS.ProcessEnv = process.env): OttoModule {
  const enabled = env.OTTO_VIDEOS !== "off";
  return {
    name: "videos",
    setup(ctx) {
      if (!enabled) return;
      const registry = ctx.services.get("records.registry");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!registry) throw new Error("videos 모듈은 records 모듈 뒤에 와야 한다");
      registry.register(VIDEO_APP);
      const { cfg } = ctx;
      const dirs = agentDirs(cfg);
      const vb = new VideoBlog({
        dataDir: cfg.dataDir,
        postsDir: env.OTTO_VIDEO_BLOG_DIR ?? path.join(os.homedir(), "video-blog"),
        ...(env.OTTO_AKADIV_DIR ? { akadivDir: env.OTTO_AKADIV_DIR } : {}),
        run: runYtDlp(),
        model: sdkVideoModel(dirs.workDir, () => childEnv(cfg, dirs.configDir)),
        models: { write: cfg.models.heavy, decide: cfg.models.light },
        audit: (actor, action, target, detail) => ctx.repo.audit(actor, action, target, detail),
        notify: (data) => ctx.bus.publish("videos.updated", data),
        // 자막 없는 영상 받아쓰기(O-61): 키는 부를 때마다 읽는다(앱에서 넣은 키도 바로 — owner/app-secrets.ts)
        transcribe: (file, onStep) => transcribeFile(file, { apiKey: () => cfg.listen.sonioxApiKey }, { ...(onStep ? { onStep } : {}) }),
        // 링크로 맡긴 일이 끝나면 푸시(알림 엔진 inputFor: videos.post_ready·videos.post_failed)
        publish: (type, data) => ctx.bus.publish(type, data),
        log: ctx.log,
      });
      ctx.services.provide("videos", vb);
    },
    routes: enabled ? { web: (ctx) => videoRoutes(ctx.services.get("videos")!) } : {},
    background(ctx) {
      const vb = ctx.services.get("videos");
      if (!vb) return;
      const r = vb.init();
      ctx.log(`영상 글: 채널 ${vb.settings().channels.length}개${r.importedChannels !== null ? `(아카디브에서 ${r.importedChannels}개 가져옴)` : ""}, 글 폴더 ${vb.library.root}`);
      const t = setInterval(() => void vb.tick(), 15_000);
      t.unref();
      return () => clearInterval(t);
    },
  };
}

export const videosModule: OttoModule = createVideosModule();
