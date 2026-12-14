// 「오토야」 명령 결과 줄과 되돌리기(U44 — O-14 받는 쪽). core api/commands.ts(U29)를 부르는 곳은 여기 한 곳.
// 들은 것 첫 화면(명령 결과 띠)·대화 시트(입력칸에서 보낸 「오토야 …」 결과)가 같은 줄(CommandRunRow)과 단추 일(commandActions)을 쓴다.
//   POST /api/commands            {text, via:"input", wake:true} → {status, notice, run?, text?}(규칙으로 못 읽으면 status unknown → 대화로)
//   GET  /api/commands?limit=     최근 명령(새 것 먼저)
//   POST /api/commands/:id/undo   되돌리기 → {status:"undone", notice, run}
// 버스 command.run {id, status, action, notice, reversible, via, threadId, createdAt} 는 App 이 core-events.ts 로 알린다.
import { localHm } from "@otto/shared/tz";
import { call } from "../api.ts";
import { Icon } from "../design/icon.tsx";
import { t as tr, useT } from "../i18n.ts";

export type CommandStatus = "done" | "undone" | "asked" | "failed";
export type CommandVia = "glass" | "phone" | "input";

/** 화면이 쓰는 명령 한 줄(core CommandRun 의 일부 — 버스 command.run 과 GET /api/commands 가 같이 주는 칸) */
export interface CommandRunView {
  id: number;
  status: CommandStatus;
  action: string;
  notice: string;
  reversible: boolean;
  via: CommandVia;
  threadId?: string | null;
  createdAt?: string;
}

/** POST /api/commands·undo 의 답(core CommandOutcome) */
export interface CommandOutcome {
  status: CommandStatus | "read" | "unknown" | "agent" | "nothing";
  notice: string;
  run?: CommandRunView;
  text?: string;
}

export const commandsApi = {
  handle: (text: string) => call<CommandOutcome>("/api/commands", { method: "POST", body: JSON.stringify({ text, via: "input", wake: true }) }),
  recent: (limit = 30) => call<{ runs: CommandRunView[] }>(`/api/commands?limit=${limit}`),
  undo: (id: number) => call<CommandOutcome>(`/api/commands/${id}/undo`, { method: "POST", body: "{}" }),
};
export type CommandsApi = typeof commandsApi;

/** 「오토야」로 시작한 글인가(core g2/hint-command.ts WAKE_HEAD 의 한글 꼴 — 「오토야·오토 야·오토아·오토님」, 앞 군말 「어」 하나 허용, 뒤에 한글이 바로 붙으면 아님) */
export const isWakeText = (text: string): boolean => /^\s*(?:어\s*)?(?<![가-힣])오토(?:\s*야|아|\s*님)(?![가-힣])/.test(text);

/** 되돌리기 단추를 보일까: 바로 실행된(done) 되돌릴 수 있는 명령만 */
export const canUndo = (r: Pick<CommandRunView, "status" | "reversible">): boolean => r.status === "done" && r.reversible;

/** 버스 command.run 자료 → 줄(모르는 모양이면 null) */
export function runOfEvent(d: unknown): CommandRunView | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (typeof o.id !== "number" || typeof o.status !== "string" || typeof o.notice !== "string") return null;
  return {
    id: o.id,
    status: o.status as CommandStatus,
    action: typeof o.action === "string" ? o.action : "",
    notice: o.notice,
    reversible: o.reversible === true || o.reversible === 1,
    via: (typeof o.via === "string" ? o.via : "input") as CommandVia,
    threadId: typeof o.threadId === "string" ? o.threadId : null,
    ...(typeof o.createdAt === "string" ? { createdAt: o.createdAt } : typeof o.ts === "string" ? { createdAt: o.ts } : {}),
  };
}

/** 목록에 한 줄 넣거나 바꾸기(번호로) — 새 것 먼저, 상한 max */
export function upsertRun(list: readonly CommandRunView[], r: CommandRunView, max = 20): CommandRunView[] {
  const at = list.findIndex((x) => x.id === r.id);
  if (at >= 0)
    return list.map((x, i) => {
      if (i !== at) return x;
      const createdAt = r.createdAt ?? x.createdAt;
      return { ...x, ...r, ...(createdAt ? { createdAt } : {}) };
    });
  return [r, ...list].sort((a, b) => b.id - a.id).slice(0, max);
}

export interface CommandActions {
  undo(id: number): Promise<void>;
}

/**
 * 되돌리기 단추 일. 같은 번호를 누르는 중이면 다시 부르지 않는다(core 도 done → undone 을 한 번만 받는다 — 겹치면 409).
 * 성공하면 onRun(되돌린 줄), 실패하면 onError.
 */
export function commandActions(
  a: Pick<CommandsApi, "undo">,
  o: { onRun: (r: CommandRunView, notice: string) => void; onError: (e: unknown) => void; busy?: (id: number | null) => void },
): CommandActions {
  const inflight = new Set<number>();
  return {
    undo: async (id) => {
      if (inflight.has(id)) return;
      inflight.add(id);
      o.busy?.(id);
      try {
        const r = await a.undo(id);
        if (r.run) o.onRun(r.run, r.notice);
      } catch (e) {
        o.onError(e);
      } finally {
        inflight.delete(id);
        o.busy?.(null);
      }
    },
  };
}

// 읽을 때마다 지금 언어(getter)
const VIA_KO: Record<CommandVia, string> = {
  get glass() { return tr("heard.viaGlass"); },
  get phone() { return tr("heard.viaPhone"); },
  get input() { return tr("heard.viaInput"); },
};
const hhmm = (iso: string | undefined): string => {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : localHm(t);
};

/** 줄 메타(쉼표): 「14:05, 안경」·「되돌림」 */
export function runMeta(r: CommandRunView): string {
  const parts = [hhmm(r.createdAt), VIA_KO[r.via] ?? ""];
  if (r.status === "undone") parts.push(tr("heard.runUndone"));
  else if (r.status === "asked") parts.push(tr("heard.runAsked"));
  else if (r.status === "failed") parts.push(tr("heard.runFailed"));
  return parts.filter(Boolean).join(", ");
}

// ── 영수증 글(J1-6) ─────────────────────────────
// core 알림 글(「가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요」)을 그대로 놓지 않고
// 렌즈 낱말로 영수증 꼴 「김치찌개 12,000 · 돈·먹은 것」을 만든다(docs/design.md §3 Receipt — 「넣은 것 · 어디에」).

type Lens = "money" | "food" | "body" | "writing" | "reading" | "places" | "schedule" | "todo" | "record";
/** 렌즈 낱말(docs/design.md §2.1 삶의 결) — 지금 언어 */
const LENS_WORD: Record<Lens, () => string> = {
  money: () => tr("heard.lensMoney"),
  food: () => tr("heard.lensFood"),
  body: () => tr("heard.lensBody"),
  writing: () => tr("heard.lensWriting"),
  reading: () => tr("heard.lensReading"),
  places: () => tr("heard.lensPlaces"),
  schedule: () => tr("heard.lensSchedule"),
  todo: () => tr("heard.lensTodo"),
  record: () => tr("heard.lensRecord"),
};
/** core 기록 종류 이름(core 알림 글 속 한국어 낱말 — 가르기용이라 한국어 그대로) → 렌즈 */
const LENS_OF: Record<string, Lens> = {
  가계부: "money", // i18n-ignore
  식사: "food", // i18n-ignore
  운동: "body", // i18n-ignore
  몸: "body", // i18n-ignore
  건강: "body", // i18n-ignore
  일기: "writing", // i18n-ignore
  메모: "writing", // i18n-ignore
  독서: "reading", // i18n-ignore
  여행: "places", // i18n-ignore
  사진: "places", // i18n-ignore
  캘린더: "schedule", // i18n-ignore
  일정: "schedule", // i18n-ignore
  "할 일": "todo", // i18n-ignore
};
/** 알림 글의 종류 이름 → 렌즈 낱말(모르는 이름이면 그대로) */
const lensName = (label: string): string => {
  const l = LENS_OF[label];
  return l ? LENS_WORD[l]() : label;
};
/** 행동 id → 자리 낱말(알림 글에서 종류를 못 읽을 때) */
const LENS_OF_ACTION: [RegExp, Lens][] = [
  [/^todos?\./, "todo"],
  [/^calendar\./, "schedule"],
  [/^record/, "record"],
  [/^memo/, "writing"],
];
const DONE_TAIL = /\s*(?:을|를|에|은|는)?\s*(?:넣었어요|적었어요|만들었어요|바꿨어요|했어요|지웠어요)[.!]?\s*$/;
const KIND_WORDS = new Set(["지출", "수입", "이체"]); // i18n-ignore — core 알림 글 가르기 낱말
const SLOT_WORDS = new Set(["아침", "점심", "저녁", "간식"]); // i18n-ignore — core 알림 글 가르기 낱말

/** 괄호 밖의 「 · 」로만 가른다 */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && s.startsWith(" · ", i)) {
      out.push(cur);
      cur = "";
      i += 2;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** 「12,000원」 → 「12,000」(원·만 원 글을 숫자 자리로) */
const amountOf = (body: string): string | null => /([\d,]+(?:\.\d+)?)\s*원/.exec(body)?.[1] ?? null;

/**
 * 명령 한 줄 → 영수증 글 { what: 넣은 것, where: 어디에 }. 순수 — 시험이 본다.
 *   「가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요」 → { what: "김치찌개 12,000", where: "돈·먹은 것" }
 *   기록 꼴이 아니면 알림 글 끝의 「~을 넣었어요」를 떼고, 어디는 행동 id 로(「할 일」「일정」).
 */
export function receiptText(r: Pick<CommandRunView, "notice" | "action" | "status">): { what: string; where: string } {
  const notice = r.notice.trim().replace(DONE_TAIL, "").trim();
  const parts = splitTop(notice).map((p) => {
    const m = /^([^()]+?)\s*\((.*)\)$/.exec(p);
    return m ? { label: m[1]!.trim(), body: m[2]!.trim() } : { label: p, body: "" };
  });
  const known = parts.length > 0 && parts.every((p) => p.body && LENS_OF[p.label] !== undefined);
  const undone = r.status === "undone" ? tr("heard.undoneTail") : "";
  if (!known) {
    const raw = r.notice.trim();
    // 「목요일 15:00 시안 맞춰 보기를 일정에 넣었어요」 → 시안 맞춰 보기 · 일정
    const into = /^(.+?)(?:을|를)\s+([^\s()]+)에\s+(?:넣었어요|적었어요|만들었어요)[.!]?$/.exec(raw);
    // 「할 일에 「회의실 잡기」」 → 회의실 잡기 · 할 일
    const quoted = /^(.+?)에\s+「(.+)」/.exec(raw);
    if (into) return { what: into[1]!.trim(), where: `${lensName(into[2]!)}${undone}` };
    if (quoted) return { what: quoted[2]!.trim(), where: `${lensName(quoted[1]!.trim())}${undone}` };
    const lens = LENS_OF_ACTION.find(([re]) => re.test(r.action))?.[1];
    const where = lens ? LENS_WORD[lens]() : "";
    return { what: notice || r.notice, where: `${where}${where ? undone : undone.replace(/^ · /, "")}` };
  }
  const names: string[] = [];
  /** 내용 없는 가계부 줄의 범주(「식비」) — 다른 이름이 없을 때만 */
  const fallback: string[] = [];
  let amount: string | null = null;
  for (const p of parts) {
    const words = p.body.split(/\s+/).filter(Boolean);
    if (p.label === "가계부") { // i18n-ignore — core 알림 글 가르기 낱말
      amount ??= amountOf(p.body);
      // 지출 12,000원 식비 김치찌개 → 범주(첫 낱말) 뒤가 내용. 내용이 없으면 범주
      const rest = words.filter((w) => !KIND_WORDS.has(w) && !/원$/.test(w));
      const memo = rest.slice(1).join(" ");
      if (memo) names.push(memo);
      else if (rest[0]) fallback.push(rest[0]);
    } else if (p.label === "식사") { // i18n-ignore — core 알림 글 가르기 낱말
      const food = words.filter((w) => !SLOT_WORDS.has(w)).join(" ");
      if (food) names.push(food);
    } else names.push(p.body);
  }
  const uniq = [...new Set(names)];
  // 돈과 먹은 것이 같은 것(김치찌개)이면 한 번만 — 다르면 앞 것만(영수증은 한 줄)
  const what = [uniq[0] ?? fallback[0] ?? "", amount ?? ""].filter(Boolean).join(" ");
  const where = [...new Set(parts.map((p) => lensName(p.label)))].join("·");
  return { what, where: `${where}${undone}` };
}

/** 명령 결과 한 줄 — 영수증 꼴(docs/design.md §3 Receipt): 「김치찌개 12,000 · 돈·먹은 것 — 되돌리기」(바로 실행된 되돌릴 수 있는 것만 되돌리기) */
export function CommandRunRow({ run, busy = null, onUndo }: { run: CommandRunView; busy?: number | null; onUndo: (id: number) => void }) {
  useT();
  return (
    <li className={`d-receipt cmdrun cmdrun--${run.status}${run.status === "failed" ? " d-receipt--fail" : ""}`} data-run={run.id}>
      <span className="d-receipt__what cmdrun__main">
        {run.status === "failed" && <span className="t-label t-seal d-receipt__fail">{tr("heard.needsCheck")}</span>}
        <span className="t-ui cmdrun__text">{receiptText(run).what}</span>
        <span className="t-caption d-receipt__where cmdrun__meta"> · {[receiptText(run).where, hhmm(run.createdAt)].filter(Boolean).join(" · ")}</span>
      </span>
      {canUndo(run) && (
        <span className="d-receipt__acts">
          <button type="button" className="d-receipt__act" disabled={busy !== null} aria-busy={busy === run.id || undefined} data-undo={run.id} onClick={() => onUndo(run.id)}>
            <Icon name="undo" size={16} />
            {tr("heard.undo")}
          </button>
        </span>
      )}
    </li>
  );
}

export function CommandRunList({ runs, busy = null, onUndo }: { runs: readonly CommandRunView[]; busy?: number | null; onUndo: (id: number) => void }) {
  if (!runs.length) return null;
  return (
    <ul className="cmdruns" data-block="command-runs">
      {runs.map((r) => (
        <CommandRunRow key={r.id} run={r} busy={busy} onUndo={onUndo} />
      ))}
    </ul>
  );
}
