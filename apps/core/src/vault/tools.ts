// 비밀 보관함 도구(U24): 레지스트리 묶음 "vault"(vault_list·vault_read). 둘 다 read(바로 실행).
// i18n-ignore-file — MCP 도구 설명·결과 글(모델이 읽음, 웹은 도구 결과를 그리지 않음 — 답 언어는 withAnswerLanguage). 오류 글은 VaultError(t())
// 모모도 비서가 보관함을 읽는 것은 막지 않았다(모모 NOTES 21행). 대신 값 읽기는 부를 때마다 감사 로그 vault.read(actor agent, via agent, 대화 id) 한 줄.
// 값을 고치거나 지우는 도구는 두지 않는다 — 보관함 값 지우기는 되돌릴 수 없는 행동(docs/open-items.md 「오토야」 목록)이라 사용자가 앱에서.
import { z } from "zod";
import { fail, ottoTool, text, type OttoTool } from "../agent/registry.ts";
import { VAULT_KIND_LABELS, VaultError, VaultUnavailable, type VaultService } from "./service.ts";

export const VAULT_GROUP = "vault";

export const VAULT_GUIDE = [
  "비밀 보관함(비밀번호·PIN·카드·계좌 등)은 OTTO DB 에 암호화돼 있어요.",
  "vault_list 는 이름·종류만 보여 줘요. vault_read 는 값을 열고 감사 로그에 남아요 — 사용자가 그 값을 달라고 분명히 말했을 때만 부르고, 답에는 필요한 값만 써요.",
].join(" ");

const why = (e: unknown) => (e instanceof VaultUnavailable || e instanceof VaultError ? e.message : e instanceof Error ? e.message : String(e));

export function vaultTools(vault: VaultService): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "vault_list",
      description: "비밀 보관함 목록: id·이름(서비스)·종류·태그. 값은 나오지 않는다(값은 vault_read).",
      input: { query: z.string().max(100).optional().describe("이름·태그에 이 글자가 든 것만") },
      run: async ({ query }) => {
        try {
          await vault.key();
        } catch (e) {
          return fail(why(e));
        }
        const q = query?.trim().toLowerCase();
        const items = vault.list().filter((i) => !q || i.title.toLowerCase().includes(q) || i.tags.some((t) => t.toLowerCase().includes(q)));
        if (!items.length) return text("(보관함에 맞는 항목 없음)");
        return text(items.map((i) => `- ${i.title} (id: ${i.id}) — ${VAULT_KIND_LABELS[i.kind]}${i.tags.length ? `, 태그 ${i.tags.join(", ")}` : ""}`).join("\n"));
      },
    }),
    ottoTool({
      kind: "read",
      name: "vault_read",
      description: "비밀 보관함 항목 하나의 값·계정·메모를 연다. 부를 때마다 감사 로그에 남는다. 사용자가 그 값을 달라고 분명히 말했을 때만 쓴다.",
      input: { id: z.number().int().positive().describe("vault_list 의 id") },
      run: async ({ id }, ctx) => {
        try {
          const it = await vault.reveal(id, { actor: "agent", via: "agent", threadId: ctx.threadId });
          const lines = [`${it.title} (id: ${it.id}, ${VAULT_KIND_LABELS[it.kind]})`, `값: ${it.value}`];
          if (it.account) lines.push(`계정: ${it.account}`);
          if (it.note) lines.push(`메모: ${it.note}`);
          return text(lines.join("\n"));
        } catch (e) {
          return fail(why(e));
        }
      },
    }),
  ];
}
