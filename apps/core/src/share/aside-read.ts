// 비서 도구 aside_read(O-60 — 사용자 「aside 자동으로 불러도 돼」): 로그인해야 보이는 링크를 Aside(사용자의 로그인된 브라우저)에
// 심부름으로 맡겨 읽게 하고, 끝날 때까지 기다려 Aside 의 답을 돌려준다. 읽기만 시킨다 — 지시문에 로그인·결제·보내기·쓰기 금지.
// 심부름 목록에는 남되(누가 무엇을 열었는지 보이게) 끝 알림은 내지 않는다(quiet — 답은 OTTO 대화가 알린다).
import { z } from "zod";
import { ottoTool, type OttoTool, type ToolResult } from "../agent/registry.ts";
import type { AsideChat, AsideMessage } from "../tasks/service.ts";

export const ASIDE_READ_GUIDE =
  "로그인 벽 읽기(aside_read): WebFetch·reach_read 로 본문을 못 읽었고(로그인 필요·앱 벽) 사용자 계정으로 보면 읽힐 것 같은 링크는 aside_read 로 Aside 에게 읽힌다. 몇 분 걸린다. 읽기만 — 쓰기·보내기·결제는 시키지 않는다.";

/** TaskService 중 이 도구가 쓰는 것 */
export interface AsideReader {
  readonly available: boolean;
  start(text: string): AsideChat;
  chat(id: string): AsideChat | null;
  messages(chatId: string): AsideMessage[];
  quiet(chatId: string): void;
}

const WAIT_MS = 6 * 60_000;
const MAX_TEXT = 12_000;

// i18n-ignore-start — Aside 에게 주는 지시문
export const asideReadTask = (url: string) =>
  [
    `이 링크를 열어 내용을 읽고 정리해 줘: ${url}`,
    "- 읽기만 해. 로그인·결제·글쓰기·좋아요·팔로우·메시지 보내기·설정 바꾸기는 하지 마. 로그인이 풀려 있으면 그렇다고만 말해.",
    "- 답: 무엇인지 한 줄, 그다음 본문 핵심(글이면 요지, 영상이면 보이는 제목·설명·자막, 게시물이면 글과 댓글 분위기). 숫자·이름은 보인 그대로.",
  ].join("\n");
// i18n-ignore-end

export function asideReadTools(reader: () => AsideReader | null, o: { waitMs?: number; pollMs?: number } = {}): OttoTool[] {
  const waitMs = o.waitMs ?? WAIT_MS;
  const pollMs = o.pollMs ?? 3_000;
  const err = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
  return [
    ottoTool({
      kind: "read",
      name: "aside_read",
      description: "링크 하나를 Aside(사용자의 로그인된 브라우저)로 열어 읽게 하고 그 답을 받는다. 로그인 벽이라 WebFetch·reach_read 가 못 읽은 쪽에만. 몇 분 걸림. 읽기만.",
      input: { url: z.string().url().max(2000) },
      run: async ({ url }) => {
        if (!/^https?:\/\//i.test(url)) return err("http(s) 주소만 읽는다.");
        const r = reader();
        if (!r || !r.available) return err("Aside 를 지금 쓸 수 없다.");
        let chat: AsideChat;
        try {
          chat = r.start(asideReadTask(url));
        } catch (e) {
          return err(`Aside 에 맡기지 못함: ${e instanceof Error ? e.message : String(e)}`);
        }
        r.quiet(chat.id);
        const until = Date.now() + waitMs;
        let c: AsideChat | null = chat;
        while (c && c.status === "running" && Date.now() < until) {
          await new Promise((res) => setTimeout(res, pollMs));
          c = r.chat(chat.id);
        }
        if (!c) return err("Aside 대화를 잃었다.");
        if (c.status === "running") return err(`Aside 가 ${Math.round(waitMs / 60_000)}분 안에 끝내지 못했다(심부름에서 계속 하는 중).`);
        if (c.status !== "done") return err(`Aside 실패(${c.status}): ${(c.error ?? "").slice(0, 300)}`);
        const answer = [...r.messages(chat.id)].reverse().find((m) => m.role === "aside" && m.text.trim())?.text ?? "";
        if (!answer) return err("Aside 가 답을 남기지 않았다.");
        const text = answer.length > MAX_TEXT ? `${answer.slice(0, MAX_TEXT)}\n…(잘림)` : answer;
        return { content: [{ type: "text", text: `[Aside 가 읽음]\n${text}` }] };
      },
    }),
  ];
}
