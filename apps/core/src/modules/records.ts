// 기록 모듈(U22): 기록 앱 레지스트리·저장소를 서비스로 내주고 /api/records 경로를 붙인다.
// 뒤 단위는 setup 에서 ctx.services.get("records.registry")!.register(...) 로 앱을 더한다(U23 운동·직접 만드는 앱, U25 영상 글) —
// 그 모듈은 이 모듈 뒤에 등록한다. 계획 셈(U26)·저녁 정리(U31 gaps)·한 줄 갈라 넣기(U28)는 "records" 서비스를 쓴다.
import { recordLineRoutes } from "../api/record-lines.ts";
import { recordRoutes } from "../api/records.ts";
import type { OttoModule } from "../core.ts";
import { RecordRegistry } from "../records/registry.ts";
import { RecordStore } from "../records/store.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 기록 앱 레지스트리(이름·아이콘·칸 정의) */
    "records.registry": RecordRegistry;
    /** 기록 저장소(rec_*·record_lines) */
    records: RecordStore;
  }
}

export const recordsModule: OttoModule = {
  name: "records",
  setup(ctx) {
    const registry = new RecordRegistry();
    ctx.services.provide("records.registry", registry);
    ctx.services.provide("records", new RecordStore(ctx.repo, registry, ctx.bus));
  },
  routes: {
    web(ctx) {
      // 한 줄 갈라 넣기(U28 — record-lines 모듈의 서비스)가 있으면 /records/line* 를 /records/:app 보다 먼저 붙인다
      const lines = ctx.services.get("records.line");
      const store = ctx.services.get("records")!;
      return recordRoutes(store, ctx.services.get("records.registry")!, lines ? recordLineRoutes(lines, store) : undefined);
    },
  },
};
