// 직접 만드는 앱 모듈(U23): 앱 정의(spec_json)·줄 저장소를 서비스로 내주고 /api/custom-apps 를 붙인다.
// 정의가 DB 에 있어 기록 레지스트리(정적 칸 정의)에는 넣지 않는다 — 기록 탭(U39)은 /api/records/apps 와 /api/custom-apps 를 같이 읽는다.
import { customRoutes } from "../api/custom.ts";
import type { OttoModule } from "../core.ts";
import { CustomStore } from "../records/custom.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 직접 만드는 앱(custom_apps·custom_rows) */
    "custom-apps": CustomStore;
  }
}

export const customAppsModule: OttoModule = {
  name: "custom-apps",
  setup(ctx) {
    ctx.services.provide("custom-apps", new CustomStore(ctx.repo, ctx.bus));
  },
  routes: {
    web(ctx) {
      return customRoutes(ctx.services.get("custom-apps")!);
    },
  },
};
