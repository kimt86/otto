// 웹 푸시 알림 (M3 #15). 아이폰 홈 화면 앱(iOS 16.4+)과 데스크톱 브라우저가 받는다.
// VAPID 키는 Keychain(otto-webpush-vapid — config KEYCHAIN_NAMES.webpushVapid). 알림 내용은 기기 키로 암호화되어 푸시 서비스(Apple 등)를 거친다.
// 언제 보내나: 알림 엔진(notify/engine.ts, U30)이 부를 때만. 이 파일의 messageFor 는 바탕 이벤트(승인 요청·안경 끊김·선택 시 세션 완료)를
// 푸시 글로 바꿔 엔진에 넘긴다(버스는 엔진이 받는다 — 모모 PushService.attach 는 없앰).
// 모모 push/service.ts 에서 복사(U03). 나날로그 하루 정리 카드 조용히(muteApproval)는 나날로그를 옮기지 않아(O-15) 일반 훅으로만 남겼다.
import type { SecretStore } from "@otto/connector-google";
import { sessionDisplayName } from "@otto/shared";
import { KEYCHAIN_NAMES } from "../config.ts";
import webpush from "web-push";
import type { Approval, Repo, StoredEvent } from "../db/repo.ts";
import { t } from "../i18n.ts";

const SECRET_VAPID = KEYCHAIN_NAMES.webpushVapid;
const KV_SESSION_DONE = "push.session_done";

export interface PushMessage {
  title: string;
  body: string;
  /** 알림을 누르면 열 주소(웹앱 안 경로) */
  url: string;
  /** 같은 tag 의 알림은 새 것으로 바뀐다 */
  tag: string;
  /** 동작 단추(U29 「되돌리기」). 서비스 워커 notificationclick 이 action 으로 가린다(받는 쪽은 U44) */
  actions?: PushAction[];
}

/** 푸시 동작 단추 하나. post 가 있으면 그 동작을 누를 때 그 API 를 POST 로 부른다(예: /api/commands/12/undo) */
export interface PushAction {
  action: string;
  title: string;
  post?: string;
}

export type Sender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, opts: webpush.RequestOptions) => Promise<unknown>;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

const sessionUrl = (host: string, sessionId: string) => `/#/workshop/session/${encodeURIComponent(host)}/${encodeURIComponent(sessionId)}`;

export class PushService {
  private readonly repo: Repo;
  private readonly secrets: SecretStore;
  private readonly subject: string;
  private readonly send: Sender;
  private keys: Promise<{ publicKey: string; privateKey: string }> | undefined;
  /** 세션의 herdr 워크스페이스 이름(CcService.workspaceOf — 메모리에만 있음). 없으면 폴더 이름으로 */
  private workspaceOf: (host: string, sessionId: string) => string | null;
  /** 이 승인 카드는 알리지 않는다(부른 쪽이 정함 — 기본은 모두 알림) */
  private readonly muteApproval: (a: Approval) => boolean;

  constructor(deps: {
    repo: Repo;
    secrets: SecretStore;
    subject: string;
    send?: Sender;
    workspaceOf?: (host: string, sessionId: string) => string | null;
    muteApproval?: (a: Approval) => boolean;
  }) {
    this.repo = deps.repo;
    this.muteApproval = deps.muteApproval ?? (() => false);
    this.workspaceOf = deps.workspaceOf ?? (() => null);
    this.secrets = deps.secrets;
    // VAPID subject 는 푸시 서비스 운영자가 연락할 곳. 이메일 대신 웹앱 주소를 쓴다.
    this.subject = deps.subject;
    this.send = deps.send ?? ((sub, payload, opts) => webpush.sendNotification(sub, payload, opts));
  }

  /** 워크스페이스 이름 찾기를 나중에 붙인다 — 푸시는 바탕(U03)이 먼저 만들고 cc 모듈(U09)이 setup 에서 CcService.workspaceOf 를 넣는다 */
  setWorkspaceOf(f: (host: string, sessionId: string) => string | null): void {
    this.workspaceOf = f;
  }

  /** 처음 부를 때 키가 없으면 만들어 Keychain 에 둔다 */
  vapid(): Promise<{ publicKey: string; privateKey: string }> {
    this.keys ??= (async () => {
      const raw = await this.secrets.get(SECRET_VAPID);
      if (raw) return JSON.parse(raw) as { publicKey: string; privateKey: string };
      const k = webpush.generateVAPIDKeys();
      await this.secrets.set(SECRET_VAPID, JSON.stringify(k));
      return k;
    })();
    this.keys.catch(() => (this.keys = undefined));
    return this.keys;
  }

  async publicKey(): Promise<string> {
    return (await this.vapid()).publicKey;
  }

  get sessionDone(): boolean {
    return this.repo.getKv(KV_SESSION_DONE) === "1";
  }

  set sessionDone(on: boolean) {
    this.repo.setKv(KV_SESSION_DONE, on ? "1" : "0");
  }

  /** 모든 기기에 보낸다. 없어진 구독(404·410)은 지운다. */
  async notify(m: PushMessage): Promise<{ sent: number; failed: number }> {
    const subs = this.repo.listPushSubscriptions();
    if (!subs.length) return { sent: 0, failed: 0 };
    const k = await this.vapid();
    const payload = JSON.stringify(m);
    let sent = 0;
    let failed = 0;
    await Promise.all(
      subs.map(async (s) => {
        try {
          await this.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            vapidDetails: { subject: this.subject, publicKey: k.publicKey, privateKey: k.privateKey },
            TTL: 3600,
            urgency: "high",
            timeout: 15_000,
          });
          this.repo.markPush(s.endpoint, true);
          sent++;
        } catch (e) {
          failed++;
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            this.repo.deletePushSubscription(s.endpoint);
            this.repo.audit("core", "push.subscription_removed", s.label || "기기", { status }); // i18n-ignore — 감사 로그
          } else {
            this.repo.markPush(s.endpoint, false);
            console.warn(`[otto-core] 푸시 실패 (${s.label}): ${status ?? ""} ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }),
    );
    return { sent, failed };
  }

  messageFor(e: StoredEvent): PushMessage | null {
    const d = (e.data ?? {}) as Record<string, unknown>;
    if (e.type === "approval.created" && d.status === "pending" && typeof d.approvalId === "string") {
      const a = this.repo.getApproval(d.approvalId);
      if (!a || this.muteApproval(a)) return null;
      if (a.source === "cc" && a.action === "claude_code.trust") {
        // 새 세션 폴더 신뢰 질문(cc/service.ts ACTION_TRUST): 사용자만 답한다 — 세션 목록 맨 위의 카드로
        const p = a.payload as { cwd?: string; risky?: boolean };
        return { title: `${p.risky ? "⚠ " : ""}${t("coreNotify.pushTrustTitle")}`, body: cut(t("coreNotify.pushTrustBody", { cwd: p.cwd ?? "" }), 180), url: `/#/workshop/sessions?card=${encodeURIComponent(a.id)}`, tag: a.id };
      }
      if (a.source === "cc") {
        const p = a.payload as { danger?: boolean; questions?: unknown[]; host?: string; sessionId?: string };
        // 권한 요청·질문 모두 그 세션 화면에서 바로 답하게(세션을 모르면 세션 목록 맨 위의 카드로). summary 머리(「Claude Code 질문 · 」)는 cc 쪽이 붙인 글이라 그대로 떼어 낸다
        const url = p.host && p.sessionId ? sessionUrl(p.host, p.sessionId) : `/#/workshop/sessions?card=${encodeURIComponent(a.id)}`;
        // i18n-ignore — summary 머리 떼기(cc 쪽 글과 맞춤)
        if (p.questions) return { title: t("coreNotify.pushCcQuestion"), body: cut(a.summary.replace(/^Claude Code 질문 · /, ""), 180), url, tag: a.id };
        // i18n-ignore — summary 머리 떼기(cc 쪽 글과 맞춤)
        return { title: `${p.danger ? "⚠ " : ""}${t("coreNotify.pushCcPermission")}`, body: cut(a.summary.replace(/^Claude Code 권한 · /, ""), 180), url, tag: a.id };
      }
      return { title: t("coreNotify.pushApproval"), body: cut(a.summary, 180), url: a.threadId ? `/#/today?thread=${encodeURIComponent(a.threadId)}` : "/#/otto", tag: a.id };
    }
    // OTTO 보고(otto.report)는 여기서 다루지 않는다 — 알림 엔진(notify/engine.ts inputFor)이 정책(조용 시간)대로 받는다(U30)
    if (e.type === "g2.stream_lost") {
      // OTTO 연결은 살아 있는데 글라스 소리만 안 오는 경우(글라스↔폰이 끊김 등)와 OTTO 연결 자체가 끊긴 경우를 나눠 안내
      const body =
        d.reason !== "silent"
          ? t("coreNotify.pushG2Lost")
          : d.glasses === "disconnected" || d.glasses === "connectionFailed"
            ? t("coreNotify.pushG2GlassesOff")
            : t("coreNotify.pushG2Silent");
      return { title: t("coreNotify.pushG2Title"), body, url: "/#/heard/mics", tag: "g2-lost" };
    }
    if (e.type === "g2.pair_requested" && typeof d.deviceId === "string") {
      // 새 마이크(안경·브라우저·바깥 마이크)의 연결 번호 요청(O-25) — 「허용」 단추는 그 기기의 지금 요청을 허용(번호는 다시 요청할 때마다 바뀐다)
      const name = typeof d.name === "string" ? d.name : t("coreNotify.pushMicNew");
      const code = typeof d.code === "string" ? t("coreNotify.pushMicCode", { code: d.code }) : "";
      return {
        title: t("coreNotify.pushMicTitle"),
        body: cut(t("coreNotify.pushMicBody", { name, code }), 180),
        url: "/#/heard/mics",
        tag: `g2-pair-${d.deviceId}`,
        actions: [{ action: "approve", title: t("coreNotify.pushMicAllow"), post: `/api/g2/mics/${encodeURIComponent(d.deviceId)}/approve` }],
      };
    }
    if (e.type === "cc.session_updated" && d.state === "done" && d.prevState !== "done" && this.sessionDone) {
      const s = this.repo.getCcSession(String(d.host), String(d.sessionId));
      if (!s) return null;
      return {
        title: t("coreNotify.pushCcDone", { name: sessionDisplayName({ ...s, workspace: this.workspaceOf(s.host, s.sessionId) }) }),
        body: cut((s.lastMessage ?? "").replace(/\s+/g, " "), 180) || t("coreNotify.pushCcDoneBody"),
        url: sessionUrl(s.host, s.sessionId),
        tag: `cc-${s.sessionId}`,
      };
    }
    return null;
  }
}
