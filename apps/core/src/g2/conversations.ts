// 상시 청취 ③ "대화" 나누기(Omi 참고: conversation_timeout 120초). 확정 문장을 기기별로 쌓다가
// 새 문장 없이 GAP_MS 가 지나면 대화를 닫는다(녹음 시각 기준). 닫힌 대화는 ④ 폐기 판단·⑤ 정리가 집어 간다(g2.conversation_closed).
//   - 문장 사이가 GAP_MS 넘게 벌어지면(늦게 온 문장이라도) 앞 대화를 닫고 새 대화.
//   - 지금 시각으로 닫을 땐 GRACE_MS 를 더 기다린다 — 확정 문장은 말이 끝나고 몇 초 뒤 온다.
//   - DB 에 있어 core 를 다시 켜도, 글라스가 다시 붙어도 120초 안이면 같은 대화에 이어진다.
// 회의 중 2분 침묵으로 쪼개진 이웃 대화는 ④에서 간격·위치로 함께 본다(Omi 방식).
import type { ListenConversation, ListenSegment, Repo } from "../db/repo.ts";
import type { Caption } from "./captions.ts";

export const GAP_MS = 120_000;
const GRACE_MS = 10_000;

export class ConversationTracker {
  private readonly repo: Repo;
  private readonly onClosed: (c: ListenConversation) => void;

  constructor(repo: Repo, onClosed: (c: ListenConversation) => void) {
    this.repo = repo;
    this.onClosed = onClosed;
  }

  /** 확정 자막 하나(빈 글은 무시) */
  add(deviceId: string, c: Caption): ListenSegment | null {
    const text = c.text.trim();
    if (!c.final || !text) return null;
    const startAt = c.at;
    const endAt = c.endAt && c.endAt > startAt ? c.endAt : startAt;
    let conv = this.repo.openConversation(deviceId);
    if (conv && Date.parse(startAt) - Date.parse(conv.endedAt) > GAP_MS) {
      this.close(conv, conv.endedAt);
      conv = null;
    }
    conv ??= this.repo.createConversation(deviceId, startAt);
    return this.repo.addSegment(conv.id, {
      startAt,
      endAt,
      text,
      speaker: c.speaker ?? null,
      stream: c.stream ?? null,
      lang: c.lang ?? null,
    });
  }

  /** 새 문장 없이 GAP_MS(+여유) 지난 대화를 닫는다 */
  tick(now: number): void {
    for (const conv of this.repo.openConversations()) {
      if (now - Date.parse(conv.endedAt) > GAP_MS + GRACE_MS) this.close(conv, new Date(now).toISOString());
    }
  }

  private close(conv: ListenConversation, at: string): void {
    if (!this.repo.closeConversation(conv.id, at)) return;
    this.onClosed({ ...conv, status: "closed", closedAt: at });
  }
}
