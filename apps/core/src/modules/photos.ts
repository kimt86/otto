// 사진 모듈(U24): PhotoStore(<dataDir>/photos + rec_photos)를 서비스 "photos" 로 내주고 /api/photos 를 붙인다.
// 본문 첨부(동영상·녹음·PDF — O-113)도 여기서 /api/attachments 로 내준다(읽기만, 표 없음).
// 기록에 붙이기는 기록 모듈의 레지스트리·저장소로 앱·줄이 있는지 본다 — records 모듈 뒤에 등록한다.
import { Hono } from "hono";
import { attachmentRoutes } from "../api/attachments.ts";
import { photoRoutes } from "../api/photos.ts";
import type { OttoModule } from "../core.ts";
import { PhotoStore, type RecordLookup } from "../photos/store.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 사진(U24) — 가져오기(U47b)·기록 화면(U39)이 쓴다 */
    photos: PhotoStore;
  }
}

export const photosModule: OttoModule = {
  name: "photos",
  setup(ctx) {
    const records = ctx.services.get("records");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!records) throw new Error("photos 모듈은 records 모듈 뒤에 와야 한다");
    const lookup: RecordLookup = (kind, id) => {
      try {
        records.app(kind);
      } catch {
        return "unknown_app";
      }
      return records.get(kind, id) ? "ok" : "not_found";
    };
    ctx.services.provide("photos", new PhotoStore({ repo: ctx.repo, dataDir: ctx.cfg.dataDir, bus: ctx.bus, lookup }));
  },
  routes: {
    web(ctx) {
      return new Hono().route("/", attachmentRoutes(ctx.cfg.dataDir)).route("/", photoRoutes(ctx.services.get("photos")!));
    },
  },
};
