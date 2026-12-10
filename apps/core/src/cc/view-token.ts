// HTML 미리보기 보기 열쇠(O-24, 명세 5.2): 43자 무작위 값. 15분 안 쓰면 끝(쓸 때마다 연장), 만든 뒤 8시간이면 무조건 끝.
// 세션당 8개·전체 2,000개까지(넘으면 오래된 것부터 버린다). 열쇠는 세션 하나에 묶이고, 받는 길(POST …/view-token)은 Access 뒤다.
// 쓰는 길(/v/)은 machine 리스너(Access 없음)라 쓰는 사람을 알 수 없다 — 열쇠 자체가 자격이다(NOTES 「파일 탭 열쇠 보기를 machine 으로」).
// 없거나·틀리거나·지났으면 모두 똑같이 null(404 — 있는지 여부를 알려 주지 않는다).
// 열쇠 값은 로그에 남기지 않는다. 메모리에만 둔다(core 를 다시 켜면 모두 끝나고, 화면은 404 를 받으면 한 번 새로 받는다).
import { randomBytes } from "node:crypto";
import { VIEW_TOKEN_ABS_MS, VIEW_TOKEN_IDLE_MS, VIEW_TOKEN_PER_SESSION, VIEW_TOKEN_RE, VIEW_TOKEN_TOTAL } from "@otto/shared";

export interface ViewGrant {
  /** host/sessionId */
  session: string;
  host: string;
  sessionId: string;
  /** 받은 사용자(감사용 — 쓸 때 맞춰 보지 않는다) */
  who: string;
  /** 받은 화면의 출처 — 칸의 frame-ancestors·편집 칸의 부모 출처·CORS 에 쓴다 */
  webOrigin: string;
  createdAt: number;
  usedAt: number;
}

export class ViewTokens {
  private readonly m = new Map<string, ViewGrant>();
  private readonly o: { idleMs?: number; absMs?: number; perSession?: number; total?: number };
  constructor(o: { idleMs?: number; absMs?: number; perSession?: number; total?: number } = {}) {
    this.o = o;
  }

  private alive(g: ViewGrant, now: number): boolean {
    return now - g.usedAt < (this.o.idleMs ?? VIEW_TOKEN_IDLE_MS) && now - g.createdAt < (this.o.absMs ?? VIEW_TOKEN_ABS_MS);
  }

  private sweep(now: number): void {
    for (const [k, g] of this.m) if (!this.alive(g, now)) this.m.delete(k);
  }

  issue(host: string, sessionId: string, who: string, webOrigin: string, now = Date.now()): { token: string; expiresAt: number } {
    this.sweep(now);
    const session = `${host}/${sessionId}`;
    const mine = [...this.m].filter(([, g]) => g.session === session);
    // 세션당 상한: 가장 오래 안 쓴 것부터
    mine.sort((a, b) => a[1].usedAt - b[1].usedAt);
    while (mine.length >= (this.o.perSession ?? VIEW_TOKEN_PER_SESSION)) this.m.delete(mine.shift()![0]);
    while (this.m.size >= (this.o.total ?? VIEW_TOKEN_TOTAL)) this.m.delete(this.m.keys().next().value!);
    const token = randomBytes(32).toString("base64url");
    this.m.set(token, { session, host, sessionId, who, webOrigin, createdAt: now, usedAt: now });
    return { token, expiresAt: this.expiresAt(this.m.get(token)!) };
  }

  expiresAt(g: ViewGrant): number {
    return Math.min(g.usedAt + (this.o.idleMs ?? VIEW_TOKEN_IDLE_MS), g.createdAt + (this.o.absMs ?? VIEW_TOKEN_ABS_MS));
  }

  /** 열쇠 확인 + 연장 */
  use(token: string, now = Date.now()): ViewGrant | null {
    if (!VIEW_TOKEN_RE.test(token)) return null;
    const g = this.m.get(token);
    if (!g) return null;
    if (!this.alive(g, now)) {
      this.m.delete(token);
      return null;
    }
    g.usedAt = now;
    return g;
  }

  get size(): number {
    return this.m.size;
  }
}
