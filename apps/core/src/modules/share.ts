// 폰 공유 모듈(O-60·O-71): machine POST /ingest/share(iPhone 알림 입구 토큰) → 하나의 OTTO 대화에 사용자 말 + OTTO 보고 턴(답 끝나면 푸시 → 그 대화).
// 비서 도구 묶음 reach(agent-reach read — 맥에 깔려 있을 때만)·asideread(Aside 로 로그인 벽 읽기)를 등록한다(aside 는 부를 때 찾음). phone-notify 모듈 뒤(토큰을 쓴다), agent 뒤(도구·런타임).
import path from "node:path";
import type { OttoModule } from "../core.ts";
import { UPLOADS_DIR } from "./agent.ts";
import { ASIDE_READ_GUIDE, asideReadTools } from "../share/aside-read.ts";
import { REACH_GROUP, REACH_GUIDE, reachBin, reachTools } from "../share/reach.ts";
import { shareIngestRoutes, type VideoRequester } from "../share/routes.ts";
import { ShareMedia } from "../share/media.ts";
import { ShareService } from "../share/service.ts";
import { transcribeFile } from "../videos/soniox-file.ts";

declare module "../core.ts" {
  interface ServiceMap {
    share: ShareService;
  }
}

export const shareModule: OttoModule = {
  name: "share",
  setup(ctx) {
    const agent = ctx.services.get("agent");
    const media = new ShareMedia({
      dir: path.join(ctx.cfg.dataDir, "share-media"),
      transcribe: (file) => transcribeFile(file, { apiKey: () => ctx.cfg.listen.sonioxApiKey }),
      log: (m) => ctx.log(m),
    });
    // 런타임은 처음 공유가 올 때 만든다(setup 에서 agent.core() 를 부르지 않는다 — NOTES 함정)
    // 하나의 OTTO 대화(O-69·O-71): 공유는 새 대화가 아니라 그 대화로. 대화 id 는 처음 공유가 올 때 묻는다
    ctx.services.provide(
      "share",
      new ShareService(ctx.repo, ctx.bus, () => (agent ? agent.core().runtime : null), {
        uploadsDir: path.join(ctx.cfg.dataDir, UPLOADS_DIR),
        media,
        mainThread: () => (agent ? agent.core().line.threadId : null),
      }),
    );
    const bin = reachBin();
    if (agent && bin) agent.tools.registerTools(REACH_GROUP, reachTools(bin), { guide: REACH_GUIDE });
    else ctx.log("[otto-core] agent-reach 없음 — 비서 도구 reach_read 를 붙이지 않음(WebFetch 만)");
    // 로그인 벽 읽기(Aside): aside 모듈은 이 뒤에 붙으므로 부를 때 찾는다(없거나 꺼져 있으면 도구가 「지금 쓸 수 없다」)
    if (agent) agent.tools.registerTools("asideread", asideReadTools(() => ctx.services.get("aside") ?? null), { guide: ASIDE_READ_GUIDE });
  },
  async background(ctx) {
    const n = (await ctx.services.get("share")?.resume()) ?? 0;
    if (n) ctx.log(`[otto-core] 공유 영상·소리 ${n}개를 이어서 처리`);
  },
  routes: {
    machine(ctx) {
      return shareIngestRoutes(ctx.services.get("share")!, ctx.services.get("phone_notify.token")!, (m) => ctx.log(m), () => (ctx.services.get("videos") as unknown as VideoRequester | undefined) ?? null);
    },
  },
};
