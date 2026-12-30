// 이벤트 버스: 발행 → events 테이블 기록 → 구독자(SSE 연결들)에게 전달.
// 기록된 이벤트만 Last-Event-ID 재전송 대상이다. 토큰 단위 스트리밍 같은 휘발성 데이터는 여기로 보내지 않는다.
import type { Repo, StoredEvent } from "../db/repo.ts";

type Listener = (e: StoredEvent) => void;
type PassingListener = (type: string, data: object) => void;

export class EventBus {
  private readonly listeners = new Set<Listener>();
  private readonly passing = new Set<PassingListener>();

  private readonly repo: Repo;

  constructor(repo: Repo) {
    this.repo = repo;
  }

  publish(type: string, data: unknown): StoredEvent {
    const e = this.repo.appendEvent(type, data);
    for (const l of this.listeners) l(e);
    return e;
  }

  /** 지나가는 소식: 기록하지 않고 지금 붙어 있는 화면에만. 끊긴 사이의 것은 다시 오지 않는다(진행 화면·터미널 목록) */
  pass(type: string, data: object): void {
    for (const l of this.passing) l(type, data);
  }

  onPassing(l: PassingListener): () => void {
    this.passing.add(l);
    return () => this.passing.delete(l);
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
