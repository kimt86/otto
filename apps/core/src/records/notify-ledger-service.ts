// iPhone 알림 → 가계부(O-57 N6·N7·N8). 버스 「phone_notify.received」(새 알림)와 켤 때 따라잡기(result 가 빈 옛 알림)가 handle 을 부른다.
// 길(N8 확인 길):
//  - 규칙이 확신(read) → 바로 넣고 푸시 「가계부에 … 넣었어요」 + 「되돌리기」(O-14 와 같은 푸시 동작 단추 — POST /api/notify-ledger/:id/undo).
//    command_runs 에는 넣지 않는다: 들은 것 지면의 말 명령 단신에 결제 줄이 섞이지 않게(결정 O-57).
//  - 규칙이 확신 못 함(unsure) → light 모델 한 번 → 결제이고 확신이면 같은 길, 아니면 후보함(kind record) 한 줄. 모델이 없으면 바로 후보함.
//  - 입금은 바로 넣지 않고 후보함(남이 보낸 돈인지 내 통장끼리 옮긴 것인지 글만으로 모름).
//  - 따라잡기(quiet)는 푸시하지 않는다 — 저녁 정리 「오늘 알림으로 넣은 지출 N건」에만 센다.
// 겹침 맞추기(N7): 같은 결제가 카드사 알림·승인 문자·간편결제·PG 메일로 넷까지 온다. 같은 금액·같은 날·받은 때 3분 안(메일이 끼면 15분)이고
//  다른 앱이면 한 줄 — 순위가 같은 원천끼리는 가맹점도 비슷해야 한다. 기준 줄은 순위가 높은 원천(카드사·은행 4 > 문자 3 > 간편결제 2 > 메일 1):
//  높은 원천이 늦게 오면 그 줄의 결제 수단·내용을 높은 원천 값으로 바꾼다. 손·말로 적은 같은 지출이 있으면 빈 칸만 채운다(findManualLedgerTwin).
// 취소: 알림이 만든 같은 금액·비슷한 가맹점 줄(30일 안, 가장 최근)을 지운다(감사 로그·되돌리기 — 지운 줄은 kv 에 두었다가 되돌리면 다시 만든다).
// 결과는 phone_notifications.result 에(따라잡기를 두 번 돌려도 한 번 — result 가 있으면 건너뜀, 줄은 ext_id notify:<해시>로 하나).
import { localDay } from "@otto/shared/tz";
import type { CandidateStore } from "../candidates/store.ts";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { NotifyInput } from "../notify/engine.ts";
import type { PhoneNotification, PhoneNotifyStore } from "../phone-notify/store.ts";
import { ledgerCategoryOf } from "./line-parse.ts";
import { sanitizeMoneyAnswer, type MoneyModel } from "./notify-ledger-model.ts";
import {
  findManualLedgerTwin,
  ledgerFields,
  OVERLAP_MAIL_MS,
  OVERLAP_MS,
  readNotification,
  similarMerchant,
  SOURCE_RANK,
  type MoneyRead,
  type MoneySource,
  type ReadOutcome,
} from "./notify-ledger.ts";
import { RecordError, type RecordStore } from "./store.ts";

export const NOTIFY_LEDGER_URL = "/#/records/ledger";
const ACTOR = "phone_notify";
const CANCEL_KV = (id: number) => `notify_ledger.cancel.${id}`;
/** 취소가 찾는 승인 줄의 기간 */
const CANCEL_LOOKBACK_MS = 30 * 86_400_000;

export interface NotifyLedgerDeps {
  repo: Repo;
  records: RecordStore;
  phone: PhoneNotifyStore;
  candidates?: () => CandidateStore | undefined;
  model?: MoneyModel | null;
  /** 알림 엔진(ctx.notify.notify) — 없으면 푸시 없음 */
  notify?: (i: NotifyInput) => Promise<unknown>;
  bus?: EventBus;
  now?: () => number;
  log?: (m: string) => void;
}

export class NotifyLedgerError extends Error {
  readonly code: "not_found" | "conflict";
  constructor(code: NotifyLedgerError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** 결과 칸 읽기 */
export function parseResult(r: string | null): { what: string; lineId: number | null; filled: string[] } | null {
  if (!r) return null;
  const m = /^ledger:([a-z-]+)(?::(\d+))?(?::([\w,]*))?$/.exec(r);
  if (!m) return { what: r.split(":")[0]!, lineId: null, filled: [] };
  return { what: m[1]!, lineId: m[2] ? Number(m[2]) : null, filled: m[3] ? m[3].split(",").filter(Boolean) : [] };
}

/** 규칙·모델을 거친 판정(unsure 없음) */
type Settled = Exclude<ReadOutcome, { status: "unsure" }> | { status: "candidate"; read?: MoneyRead };

const won = (n: number | null) => (n === null ? "" : t("coreWork.recordsLineWon", { n: n.toLocaleString("en-US") }));
const whatOf = (r: { merchant: string; amount: number | null }) => [r.merchant, won(r.amount)].filter(Boolean).join(" ");

export class NotifyLedgerService {
  private readonly d: NotifyLedgerDeps;
  private readonly now: () => number;
  private readonly busy = new Set<number>();

  constructor(d: NotifyLedgerDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  setModel(m: MoneyModel | null): void {
    this.d.model = m;
  }

  private get db() {
    return this.d.repo.db;
  }

  /** 알림 하나 처리. 이미 처리했거나 처리 중이면 null, 아니면 적은 결과 */
  async handle(id: number, o: { quiet?: boolean } = {}): Promise<string | null> {
    if (this.busy.has(id)) return null;
    const n = this.d.phone.get(id);
    if (!n || n.result !== null) return null;
    this.busy.add(id);
    try {
      const first = readNotification(n);
      const out: Settled = first.status === "unsure" ? await this.askModel(n) : first;
      let result: string;
      if (out.status === "ignore") result = `ignored:${out.why}`;
      else if (out.status === "hint") result = this.applyHint(n, out.read);
      else if (out.status === "candidate") result = this.toCandidate(n, out.read);
      else if (out.read.op === "income") result = this.toCandidate(n, out.read);
      else if (out.read.op === "cancel") result = await this.applyCancel(n, out.read, !!o.quiet);
      else result = await this.applyPay(n, out.read, !!o.quiet);
      this.d.phone.setResult(id, result);
      this.d.bus?.publish("notify_ledger.handled", { id, result: result.split(":").slice(0, 2).join(":") });
      return result;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.d.log?.(`[otto-core] 알림 가계부 읽기 실패(#${id}): ${msg.slice(0, 200)}`);
      this.d.phone.setResult(id, "failed");
      return "failed";
    } finally {
      this.busy.delete(id);
    }
  }

  /** 켤 때 따라잡기: 아직 처리 안 한 알림을 받은 차례로(푸시 없음). 몇 번을 돌려도 같다 */
  async backfill(): Promise<{ processed: number; results: Record<string, number> }> {
    const results: Record<string, number> = {};
    let processed = 0;
    for (const n of this.d.phone.unprocessed()) {
      const r = await this.handle(n.id, { quiet: true });
      if (r === null) continue;
      processed++;
      const k = r.split(":").slice(0, 2).join(":");
      results[k] = (results[k] ?? 0) + 1;
    }
    if (processed) this.d.repo.audit(ACTOR, "notify_ledger.backfill", "notify_ledger", { processed, results });
    return { processed, results };
  }

  private async askModel(n: PhoneNotification): Promise<Settled> {
    const model = this.d.model;
    if (!model) return { status: "candidate" };
    let ans;
    try {
      ans = sanitizeMoneyAnswer(await model.read({ app: n.app, title: n.title, subtitle: n.subtitle, body: n.body, today: localDay(Date.parse(n.receivedAt)) }));
    } catch (e) {
      this.d.log?.(`[otto-core] 알림 가계부 모델 실패: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      return { status: "candidate" };
    }
    if (!ans) return { status: "candidate" };
    if (!ans.payment) return { status: "ignore", why: "model" };
    const source: MoneySource = /메일|mail/i.test(n.app) ? "mail" : /메시지|문자|message/i.test(n.app) ? "sms" : "pay";
    const read: MoneyRead = { op: ans.op, amount: ans.amount, merchant: ans.merchant, method: ans.method, date: localDay(Date.parse(n.receivedAt)), time: null, source, rule: "model" };
    if (ans.op === "transfer") read.to = "";
    if (!ans.confident || ans.amount === null || ans.op === "transfer") return { status: "candidate", read };
    return { status: "read", read };
  }

  // ── 후보함 ─────────────────────────────

  /** 후보 글: 한 줄 갈라 넣기가 읽을 수 있는 꼴(「가계부에 어제 지출 12,000원 가나다식당」). 금액을 모르면 알림 글 그대로 */
  private toCandidate(n: PhoneNotification, read?: MoneyRead): string {
    const store = this.d.candidates?.();
    if (!store) return "ignored:no-candidates";
    let text: string;
    if (read && read.amount !== null) {
      const today = localDay(this.now());
      const gap = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${read.date}T00:00:00Z`)) / 86_400_000);
      const day = gap === 1 ? "어제 " : gap === 2 ? "그제 " : ""; // i18n-ignore — 한 줄 갈라 넣기가 읽는 한국어 날짜 말
      const word = read.op === "income" ? "입금" : read.op === "cancel" ? "취소" : "지출"; // i18n-ignore — 한 줄 갈라 넣기가 읽는 말
      text = `가계부에 ${day}${word} ${read.amount.toLocaleString("en-US")}원 ${read.merchant}`.trim(); // i18n-ignore — 한 줄 갈라 넣기가 읽는 꼴
    } else text = `가계부에 ${n.app} 알림: ${[n.title, n.body].filter(Boolean).join(" ")}`; // i18n-ignore — 한 줄 갈라 넣기가 읽는 꼴
    const { candidate } = store.add({ kind: "record", text, talkRef: `notify:${n.id}` }, ACTOR);
    return `candidate:${candidate.id}`;
  }

  // ── 넣기 ─────────────────────────────

  private extIdOf(n: PhoneNotification): string {
    return `notify:${n.hash}`;
  }

  /** 이 줄을 만든·맞춘 알림들 중 가장 높은 원천 순위 */
  private lineRank(lineId: number): number {
    const rows = this.db.prepare("SELECT id FROM phone_notifications WHERE result LIKE 'ledger:%' AND (result LIKE ? OR result LIKE ?)").all(`ledger:%:${lineId}`, `ledger:%:${lineId}:%`) as { id: number }[];
    let best = 0;
    for (const r of rows) {
      const n = this.d.phone.get(r.id);
      const got = n ? readNotification(n) : null;
      if (got && (got.status === "read" || got.status === "hint")) best = Math.max(best, SOURCE_RANK[got.read.source]);
      else best = Math.max(best, SOURCE_RANK.pay); // 모델이 읽은 줄
    }
    return best;
  }

  /** 겹침(N7): 다른 앱이 이미 넣은 같은 결제 줄 */
  private findOverlap(n: PhoneNotification, read: MoneyRead): number | null {
    const at = Date.parse(n.receivedAt);
    const from = new Date(at - OVERLAP_MAIL_MS).toISOString();
    const to = new Date(at + OVERLAP_MAIL_MS).toISOString();
    const kind = read.op === "transfer" ? "transfer" : "expense";
    let best: { id: number; gap: number } | null = null;
    for (const o of this.d.phone.between(from, to, "ledger:")) {
      if (o.id === n.id || o.app === n.app) continue;
      const res = parseResult(o.result);
      // 줄을 처음 만든(맞춘) 알림과만 견준다 — 겹침으로 붙은 늦은 메일이 창을 늘리지 않게
      if (!res?.lineId || !["created", "merged"].includes(res.what)) continue;
      const line = this.db.prepare("SELECT id, amount, date, kind, memo FROM rec_ledger WHERE id = ?").get(res.lineId) as { id: number; amount: number; date: string; kind: string; memo: string } | undefined;
      if (!line || line.amount !== read.amount || line.date !== read.date || line.kind !== kind) continue;
      const other = readNotification(o);
      const oSource: MoneySource = other.status === "read" || other.status === "hint" ? other.read.source : "pay";
      const oMerchant = other.status === "read" || other.status === "hint" ? other.read.merchant : line.memo;
      const gap = Math.abs(Date.parse(o.receivedAt) - at);
      const win = read.source === "mail" || oSource === "mail" ? OVERLAP_MAIL_MS : OVERLAP_MS;
      if (gap > win) continue;
      if (SOURCE_RANK[oSource] === SOURCE_RANK[read.source] && !similarMerchant(oMerchant, read.merchant)) continue;
      if (!best || gap < best.gap) best = { id: line.id, gap };
    }
    return best?.id ?? null;
  }

  private async applyPay(n: PhoneNotification, read: MoneyRead, quiet: boolean): Promise<string> {
    const fields = ledgerFields(read);
    // 1) 겹침 — 같은 결제를 다른 원천이 이미 넣음
    const overlap = this.findOverlap(n, read);
    if (overlap !== null) {
      if (SOURCE_RANK[read.source] > this.lineRank(overlap)) {
        const patch: Record<string, unknown> = {};
        if (read.method) patch.method = read.method;
        if (read.merchant) patch.memo = read.merchant;
        if (Object.keys(patch).length) this.d.records.update("ledger", overlap, patch, { actor: ACTOR });
        const cat = read.op === "spend" ? ledgerCategoryOf(read.merchant) : undefined;
        if (cat) this.d.records.fillEmpty("ledger", overlap, { category: cat }, { actor: ACTOR });
      } else this.d.records.fillEmpty("ledger", overlap, fields, { actor: ACTOR });
      return `ledger:overlap:${overlap}`;
    }
    const extId = this.extIdOf(n);
    const had = this.d.records.getByExtId("ledger", extId);
    if (had) return `ledger:created:${had.id}`; // 줄은 만들고 결과를 못 적은 채 꺼졌던 것
    // 2) 손·말로 적은 같은 지출
    if (fields.kind === "expense" && read.amount !== null) {
      const twin = findManualLedgerTwin(this.db, { date: read.date, amount: read.amount, merchant: read.merchant });
      if (twin !== null) {
        const { memo, ...rest } = fields;
        const got = this.d.records.fillEmpty("ledger", twin, { ...rest, memo, note: read.merchant }, { actor: ACTOR, extId })!;
        const result = `ledger:merged:${twin}:${got.filled.join(",")}`;
        if (!quiet) await this.push(n.id, t("coreWork.notifyLedgerMerged", { what: whatOf(read) }));
        return result;
      }
    }
    // 3) 새 줄
    let row;
    try {
      row = this.d.records.create("ledger", fields, { actor: ACTOR, extId });
    } catch (e) {
      if (e instanceof RecordError) return `ignored:invalid`;
      throw e;
    }
    if (!quiet) await this.push(n.id, t("coreWork.notifyLedgerAdded", { what: whatOf(read) }));
    return `ledger:created:${row.id}`;
  }

  /** 금액 없는 결제 메일: 같은 때(15분 안) 알림 줄이 딱 하나면 그 줄 비고(note)에 가맹점을 채운다. 아니면 버림 */
  private applyHint(n: PhoneNotification, read: MoneyRead): string {
    const at = Date.parse(n.receivedAt);
    const near = this.d.phone
      .between(new Date(at - OVERLAP_MAIL_MS).toISOString(), new Date(at + OVERLAP_MAIL_MS).toISOString(), "ledger:")
      .map((o) => parseResult(o.result))
      .filter((r) => r?.lineId && ["created", "merged", "overlap"].includes(r.what))
      .map((r) => r!.lineId!);
    const lines = [...new Set(near)].filter((id) => this.d.records.get("ledger", id));
    if (lines.length !== 1 || !read.merchant) return "ignored:hint";
    this.d.records.fillEmpty("ledger", lines[0]!, { note: read.merchant }, { actor: ACTOR });
    return `ledger:hint:${lines[0]}`;
  }

  private async applyCancel(n: PhoneNotification, read: MoneyRead, quiet: boolean): Promise<string> {
    const at = Date.parse(n.receivedAt);
    const made = this.d.phone.between(new Date(at - CANCEL_LOOKBACK_MS).toISOString(), n.receivedAt, "ledger:created:").reverse();
    for (const o of made) {
      const lineId = parseResult(o.result)?.lineId;
      if (!lineId) continue;
      const line = this.d.records.get("ledger", lineId);
      if (!line || line.amount !== read.amount || line.kind !== "expense") continue;
      const other = readNotification(o);
      const merchant = other.status === "read" ? other.read.merchant : String(line.memo ?? "");
      if (!similarMerchant(merchant, read.merchant) && !similarMerchant(String(line.memo ?? ""), read.merchant)) continue;
      const keep = Object.fromEntries(["date", "kind", "amount", "currency", "category", "method", "memo", "note"].map((k) => [k, line[k]]));
      this.d.repo.setKv(CANCEL_KV(n.id), JSON.stringify({ fields: keep, extId: line.extId }));
      this.d.records.delete("ledger", lineId, { actor: ACTOR });
      this.d.repo.audit(ACTOR, "notify_ledger.cancel", `ledger:${lineId}`, { notification: n.id, approval: o.id, amount: read.amount });
      if (!quiet) await this.push(n.id, t("coreWork.notifyLedgerCancelled", { what: whatOf(read) }));
      return `ledger:cancel:${lineId}`;
    }
    return "ledger:cancel-none";
  }

  // ── 되돌리기 ─────────────────────────────

  /** 푸시 「되돌리기」(POST /api/notify-ledger/:id/undo). 넣은 줄을 지우고, 맞춘 줄은 채운 칸만 비우고, 취소로 지운 줄은 다시 만든다 */
  async undo(id: number, actor = "me"): Promise<{ notice: string }> {
    const n = this.d.phone.get(id);
    if (!n) throw new NotifyLedgerError("not_found", t("coreWork.notifyLedgerErrNone", { id }));
    const r = parseResult(n.result);
    if (!r || !r.lineId || !["created", "merged", "cancel"].includes(r.what)) throw new NotifyLedgerError("conflict", t("coreWork.notifyLedgerErrNoUndo"));
    if (r.what === "created") this.d.records.delete("ledger", r.lineId, { actor });
    else if (r.what === "merged") {
      if (this.d.records.get("ledger", r.lineId)) {
        if (r.filled.length) this.d.records.update("ledger", r.lineId, Object.fromEntries(r.filled.map((k) => [k, null])), { actor });
        this.db.prepare("UPDATE rec_ledger SET ext_id = NULL WHERE id = ? AND ext_id = ?").run(r.lineId, this.extIdOf(n));
      }
    } else {
      const raw = this.d.repo.getKv(CANCEL_KV(id));
      if (raw) {
        const kept = JSON.parse(raw) as { fields: Record<string, unknown>; extId: string | null };
        const fields = Object.fromEntries(Object.entries(kept.fields).filter(([, v]) => v !== null && v !== ""));
        if (!kept.extId || !this.d.records.getByExtId("ledger", kept.extId)) this.d.records.create("ledger", fields, { actor, extId: kept.extId });
        this.db.prepare("DELETE FROM kv WHERE key = ?").run(CANCEL_KV(id));
      }
    }
    this.d.phone.setResult(id, `undone:${r.what}:${r.lineId}`);
    this.d.repo.audit(actor, "notify_ledger.undone", `phone_notify:${id}`, { what: r.what, lineId: r.lineId });
    const notice = t("coreAgent.undone", { what: t("coreWork.notifyLedgerWhat") });
    await this.tell({ kind: "command", title: notice, url: NOTIFY_LEDGER_URL, tag: `otto-notify-ledger-${id}`, ref: `notify-ledger:${id}:undone` });
    return { notice };
  }

  /** 그날 알림으로 넣은(또는 맞춘) 지출 수·합 — 저녁 정리 한 줄 */
  spentOn(day: string): { count: number; total: number } {
    const r = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM rec_ledger WHERE date = ? AND kind = 'expense' AND ext_id LIKE 'notify:%'").get(day) as { n: number; s: number };
    return { count: r.n, total: r.s };
  }

  private async push(id: number, title: string): Promise<void> {
    await this.tell({
      kind: "command",
      title,
      url: NOTIFY_LEDGER_URL,
      tag: `otto-notify-ledger-${id}`,
      ref: `notify-ledger:${id}`,
      actions: [{ action: "undo", title: t("coreAgent.undo"), post: `/api/notify-ledger/${id}/undo` }],
    });
  }

  private async tell(i: NotifyInput): Promise<void> {
    try {
      await this.d.notify?.(i);
    } catch (e) {
      this.d.log?.(`[otto-core] 알림 가계부 푸시 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
