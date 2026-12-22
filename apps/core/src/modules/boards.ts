// 대시보드 모듈(O-81) — data/otto-boards 의 정의·모아 보기 차례(kv otto.shelf)·비서 도구 묶음 boards·/api/boards·/api/shelf.
//   DB 표를 더하지 않고 기록 표는 읽기만 한다. 버스 boards.updated 로 열린 화면이 따라온다.
import { localDay } from "@otto/shared/tz";
import path from "node:path";
import { boardsRoutes, type BoardsDeps } from "../api/boards.ts";
import { BOARDS_DIR, BoardStore, ShelfOrder } from "../boards/store.ts";
import { BOARDS_GROUP, BOARDS_GUIDE, boardTools } from "../boards/tools.ts";
import type { OttoModule } from "../core.ts";

export const BOARDS_EVENT = "boards.updated";

declare module "../core.ts" {
  interface ServiceMap {
    boards: BoardsDeps;
  }
}

export const boardsModule: OttoModule = {
  name: "boards",
  setup(ctx) {
    const deps: BoardsDeps = {
      db: ctx.repo.db,
      store: new BoardStore(path.join(ctx.cfg.dataDir, BOARDS_DIR)),
      order: new ShelfOrder(ctx.repo),
      today: () => localDay(Date.now()),
      changed: (id, why) => void ctx.bus.publish(BOARDS_EVENT, { id, why }),
    };
    ctx.services.provide("boards", deps);
    ctx.services.get("agent")?.tools.registerTools(BOARDS_GROUP, boardTools(deps), { guide: BOARDS_GUIDE });
  },
  routes: {
    web(ctx) {
      return boardsRoutes(ctx.services.get("boards")!);
    },
  },
};
