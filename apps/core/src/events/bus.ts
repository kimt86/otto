// 이벤트 버스: 발행 → events 테이블 기록 → 구독자(SSE 연결들)에게 전달.
// 기록된 이벤트만 Last-Event-ID 재전송 대상이다. 토큰 단위 스트리밍 같은 휘발성 데이터는 여기로 보내지 않는다.
import type { Repo, StoredEvent } from "../db/repo.ts";

type Listener = (e: StoredEvent) => void;

export class EventBus {
  private readonly listeners = new Set<Listener>();

  private readonly repo: Repo;

  constructor(repo: Repo) {
    this.repo = repo;
  }

  publish(type: string, data: unknown): StoredEvent {
    const e = this.repo.appendEvent(type, data);
    for (const l of this.listeners) l(e);
    return e;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** 지금 마지막 이벤트 번호 */
  lastId(): number {
    return this.repo.lastEventId();
  }

  replayAfter(id: number): StoredEvent[] {
    return this.repo.eventsAfter(id);
  }
}
