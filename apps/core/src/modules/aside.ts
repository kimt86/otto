// 맡긴 일 모듈(U34): Aside 대화·대본 + 프로젝트 묶기. API /api/aside/*(api/aside.ts).
// 모모 main.ts 의 「맡긴 일」 덩어리를 모듈로 옮겼다.
// - setup: TaskService 를 만든다(바깥을 건드리지 않음). Aside CLI 는 OTTO_ASIDE_BIN 파일이 있고 뒤 작업이 켜졌을 때만 붙인다 —
//   OTTO_BACKGROUND=off(시험·dry-run)면 CLI 를 붙이지 않아 Aside 를 한 번도 부르지 않는다(목록·대본 보기만, 맡기기는 409 와 까닭).
// - background: recover(하는 중이던 대화 다시 따라가기·놓친 대화 가져오기 1분 타이머). OTTO_BACKGROUND=off 면 안 불려 폴링이 안 돈다.
// - 마스터(여러 프로필에 나눠 맡기기)는 O-33 로 뺐다 — aside_master_messages·aside_kv 표와 옛 줄은 그대로 둔다.
// - 감사 로그: 서비스가 exec·resume·steer·stop·repl·project 를 repo.audit 으로 남긴다(말·대본은 길이만).
// i18n-ignore — 모듈 차례 불변식(로그)
// projects 모듈 뒤에 와야 한다(projects 표를 읽어 묶고 권함).
import { existsSync } from "node:fs";
import os from "node:os";
import { asideRoutes } from "../api/aside.ts";
import type { OttoModule } from "../core.ts";
import { RealAsideCli, type AsideCli } from "../tasks/aside-cli.ts";
import { errandNotice } from "../tasks/errand.ts";
import { readRoutines } from "../tasks/routines.ts";
import { TaskService } from "../tasks/service.ts";
import { t } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 맡긴 일(U34) — 프로젝트 방 띠·보고판 「그 밖」 줄·시키기(U42a)가 쓴다 */
    aside: TaskService;
  }
}

export interface AsideModuleOptions {
  /** 시험: 가짜 Aside CLI. 주면 OTTO_ASIDE_BIN 파일 확인을 건너뛴다(뒤 작업 스위치는 그대로 따른다) */
  cli?: AsideCli;
}

export function createAsideModule(o: AsideModuleOptions = {}): OttoModule {
  let tasks: TaskService | null = null;
  return {
    name: "aside",
    setup(ctx) {
      const { cfg, repo, bus, services, log } = ctx;
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!services.get("projects")) throw new Error("aside 모듈은 projects 모듈 뒤에 와야 한다");
      const bin = cfg.aside.bin && existsSync(cfg.aside.bin) ? cfg.aside.bin : null;
      let cli: AsideCli | null = null;
      let unavailable: string | undefined;
      if (!cfg.background) unavailable = t("coreApi.asideBackgroundOff");
      else if (o.cli) cli = o.cli;
      else if (bin) cli = new RealAsideCli({ bin });
      else unavailable = t("coreApi.asideNoCli");
      if (!cli) log(`맡긴 일: Aside 를 쓰지 않음(${unavailable}) — 보기만`);
      const audit = (actor: string, action: string, target: string, detail: unknown) => repo.audit(actor, action, target, detail);
      const publish = (type: string, data: unknown) => bus.publish(type, data);
      tasks = new TaskService({
        db: repo.db,
        cli,
        ...(unavailable ? { unavailable } : {}),
        // 루틴은 실제 CLI 를 쓸 때만 맥의 ~/.aside 에서 읽는다(시험은 안 읽음)
        ...(cli instanceof RealAsideCli ? { readRoutines: (a: string[]) => readRoutines(os.homedir(), a) } : {}),
        publish,
        audit,
        log,
        turnMaxMs: cfg.aside.turnMaxMs,
      });
      // 심부름 알림(O-31): OTTO 에서 맡긴 심부름이 한 차례를 마치면 한 번(확인 필요는 live, 끝남은 조용 시간을 따름). 이 길 말고 Aside 대화를 푸시하는 곳은 없다
      const svc = tasks;
      tasks.onChatFinished((c) => {
        if (svc.isQuiet(c.id)) return;
        const e = svc.errand(c.id);
        const n = e ? errandNotice(e) : null;
        if (n) void ctx.notify.notify(n).catch((err: unknown) => log(`심부름 알림 실패: ${err instanceof Error ? err.message : String(err)}`));
      });
      services.provide("aside", tasks);
    },
    routes: {
      web() {
        return asideRoutes(tasks!);
      },
    },
    background() {
      tasks?.recover();
    },
    close() {
      tasks?.close();
    },
  };
}

export const asideModule = createAsideModule();
