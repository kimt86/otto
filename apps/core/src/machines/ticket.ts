// 셸 표 내기 — 「기기」와 「원격 접속」이 함께 쓴다. run 은 core 가 만든 것만 받는다(브라우저가 보낸 글을 넣지 않는다).
import { ShellId } from "@otto/shared";
import { SHELL_WS_PATH } from "@otto/shared/shell-wire";
import type { ShellService } from "../cc/shell.ts";

/** want 가 relay 에 살아 있는 셸이면 다시 붙고 run 은 치지 않는다 — 죽은 ID 로 열면 relay 가 이 맥의 새 셸을 띄우기 때문이다 */
export async function shellTicket(shells: ShellService, host: string, run: string | null, want: unknown): Promise<{ token: string; path: string; host: string; reattach: boolean }> {
  const id = ShellId.safeParse(want);
  const list = id.success ? await shells.list(host) : null;
  const alive = id.success && list?.ok === true && list.shells.some((s) => s.shellId === id.data);
  const token = shells.issueTicket({ host, shellId: alive ? id.data! : null, ...(!alive && run ? { run } : {}) });
  // host: 셸을 끝낼 때(DELETE /api/cc/shells/:host/:id) 쓴다. 기기 이름과 relay 이름은 다르다
  return { token, path: SHELL_WS_PATH, host, reattach: alive };
}
