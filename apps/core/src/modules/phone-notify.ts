// iPhone 알림 입구 모듈(O-57 N5): machine POST /ingest/notify(Bearer 토큰, 해시는 kv) + web /api/phone-notify(상태·토큰).
// 받은 알림은 phone_notifications(v43)에 30일, bus 「phone_notify.received」 로 알린다(가계부 읽기 N6 가 듣는다).
import type { OttoModule } from "../core.ts";
import { phoneNotifyIngestRoutes, phoneNotifyRoutes } from "../phone-notify/routes.ts";
import { NotifyToken, PhoneNotifyStore } from "../phone-notify/store.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** iPhone 알림 원문 저장소 */
    "phone_notify": PhoneNotifyStore;
    "phone_notify.token": NotifyToken;
  }
}

export const phoneNotifyModule: OttoModule = {
  name: "phone-notify",
  setup(ctx) {
    ctx.services.provide("phone_notify", new PhoneNotifyStore(ctx.repo, ctx.bus));
    ctx.services.provide("phone_notify.token", new NotifyToken(ctx.repo));
  },
  routes: {
    web(ctx) {
      return phoneNotifyRoutes(ctx.services.get("phone_notify")!, ctx.services.get("phone_notify.token")!);
    },
    machine(ctx) {
      return phoneNotifyIngestRoutes(ctx.services.get("phone_notify")!, ctx.services.get("phone_notify.token")!, (m) => ctx.log(m));
    },
  },
};
