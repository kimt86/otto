// 카카오톡 모듈(O-76): 도구 묶음 "kakaotalk"(kakao_list_chats·kakao_read_messages·kakao_send_message)을 agent 레지스트리에 등록하고,
// 보내기 행동(kakaotalk.send)을 승인 서비스에 등록한다(정책 기본 ask). 카카오톡 서버(~/Projects/kakaotalk)는 OTTO_KAKAOTALK_URL
// (기본 http://127.0.0.1:8821, off 면 끔)로 부른다. 도구를 부를 때만 닿고 setup·background 에서는 부르지 않는다.
import type { OttoModule } from "../core.ts";
import { KakaoClient, kakaoActions, kakaoTools, KAKAOTALK_GROUP, KAKAOTALK_GUIDE } from "../kakaotalk/tools.ts";

export function createKakaotalkModule(o: { fetch?: typeof fetch } = {}): OttoModule {
  return {
    name: "kakaotalk",
    setup(ctx) {
      const agent = ctx.services.get("agent");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!agent) throw new Error("kakaotalk 모듈은 agent 모듈 뒤에 와야 한다");
      const url = process.env.OTTO_KAKAOTALK_URL ?? "http://127.0.0.1:8821";
      if (url === "off") return;
      const client = new KakaoClient({ url, ...(o.fetch ? { fetch: o.fetch } : {}) });
      for (const a of kakaoActions(client)) ctx.approvals.register(a);
      agent.tools.registerTools(KAKAOTALK_GROUP, kakaoTools(client), { guide: KAKAOTALK_GUIDE });
    },
  };
}

export const kakaotalkModule = createKakaotalkModule();
