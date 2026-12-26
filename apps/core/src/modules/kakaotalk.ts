// 카카오톡 모듈(O-76): 도구 묶음 "kakaotalk"(kakao_list_chats·kakao_read_messages·kakao_send_message)을 agent 레지스트리에 등록하고,
// 보내기 행동(kakaotalk.send)을 승인 서비스에 등록한다(정책 기본 ask). 카카오톡 서버(~/Projects/kakaotalk)는 OTTO_KAKAOTALK_URL
// (기본 http://127.0.0.1:8821, off 면 끔)로 부른다. 도구를 부를 때만 닿고 setup·background 에서는 부르지 않는다.
import { Hono } from "hono";
import type { OttoModule } from "../core.ts";
import { KakaoClient, kakaoActions, kakaoTools, KAKAOTALK_GROUP, KAKAOTALK_GUIDE, MEDIA_KEY } from "../kakaotalk/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 카카오톡 서버 클라이언트(O-116 자동화가 쓴다). OTTO_KAKAOTALK_URL=off 면 없다 */
    kakaotalk: KakaoClient;
  }
}

export function createKakaotalkModule(o: { fetch?: typeof fetch } = {}): OttoModule {
  let client: KakaoClient | null = null;
  return {
    name: "kakaotalk",
    setup(ctx) {
      const agent = ctx.services.get("agent");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!agent) throw new Error("kakaotalk 모듈은 agent 모듈 뒤에 와야 한다");
      const url = process.env.OTTO_KAKAOTALK_URL ?? "http://127.0.0.1:8821";
      if (url === "off") return;
      client = new KakaoClient({ url, ...(o.fetch ? { fetch: o.fetch } : {}) });
      ctx.services.provide("kakaotalk", client);
      for (const a of kakaoActions(client)) ctx.approvals.register(a);
      agent.tools.registerTools(KAKAOTALK_GROUP, kakaoTools(client), { guide: KAKAOTALK_GUIDE });
    },
    routes: {
      // GET /api/kakaotalk/media/<key> — 비서 답에 넣은 사진. 화면 CSP 가 img-src 'self' 라 OTTO 가 중계한다(찍어 둔 사진만, 새로 찍지 않는다)
      web() {
        const r = new Hono();
        r.get("/kakaotalk/media/:key", async (c) => {
          const key = c.req.param("key");
          if (!client || !MEDIA_KEY.test(key)) return c.json({ error: "not_found" }, 404);
          try {
            const { jpeg } = await client.picture(`/media/${key}`);
            return c.body(new Uint8Array(jpeg), 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
          } catch {
            return c.json({ error: "not_found" }, 404);
          }
        });
        return r;
      },
    },
  };
}

export const kakaotalkModule = createKakaotalkModule();
