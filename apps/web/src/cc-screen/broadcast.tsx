// 「여러 세션에 보내기」 시트 — docs/design.md §3 Sheet · §5.4 작업실(J2-2 에서 새로 짬).
// 서버 일괄 API 없이 api.ccPrompt 를 세션마다 차례로 부른다(broadcast). 결과는 그 세션 줄 안에 낱말 하나(「보냄」 / 「확인 필요」).
// 모양:
//   머리 = 눈썹 글 「여러 세션에 보내기」 + 표제(명조) + 낱말 「닫기」 하나(Sheet 부품). × 아이콘·「닫기」 단추를 따로 두지 않는다.
//   맨 위 낱말 줄 「승인 기다림만 · 모두 · 모두 풀기」 + 오른쪽 caption 「5곳 중 2곳」.
//   프로젝트(워크스페이스)마다 label 머리, 그 아래 세션 줄. 줄 앞 빈 고리 ◦ → 고르면 인주 점 ●. 줄 전체가 누름 칸(높이 52 이상).
//   이름은 자르지 않는다(좁으면 두 줄로 떨어진다).
//   시트 아래 붙는 자리(늘 보임)에 지시 밑줄형 입력(Field 꼴) + 받아쓰기, 그 아래 주 단추. 주 단추는 글만 「세션 3곳에 보내기」 — 고른 수가 바로 바뀐다.
import { useEffect, useRef, useState } from "react";
import { api, AuthError, type CcSession } from "../api.ts";
import { sessionDisplayName, workspaceName } from "@otto/shared/workspace";
import { Button, Sheet, WordLinks } from "../design/index.ts";
import { toast } from "../ui/toast.tsx";
import { Dictate } from "../dictate-button.tsx";
import { displayState } from "./list-model.ts";
import { sessionOwnTitle, STATE_WORD } from "./session-header.tsx";
import { t, useT } from "../i18n.ts";
import { AskMark, askHl, useAsking } from "../asking.tsx";
import "./broadcast.css";

export type Result = { key: string; name: string; ok: boolean; error?: string };

/** 차례로 보내고 세션별 결과 */
export async function broadcast(targets: CcSession[], text: string, send = api.ccPrompt): Promise<Result[]> {
  const out: Result[] = [];
  for (const s of targets) {
    const key = keyOf(s);
    try {
      await send(s.host, s.sessionId, text);
      out.push({ key, name: sessionDisplayName(s), ok: true });
    } catch (e) {
      if (e instanceof AuthError) throw e;
      out.push({ key, name: sessionDisplayName(s), ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

export const keyOf = (s: Pick<CcSession, "host" | "sessionId">) => `${s.host}/${s.sessionId}`;

/** 「승인 기다림」 = 승인·질문 카드를 기다리는 세션(세션 머리의 상태 낱말과 같은 뜻 — needs_attention) */
export const isAsking = (s: Pick<CcSession, "state">) => s.state === "needs_attention";

export interface ProjectBunch {
  key: string;
  /** 프로젝트(워크스페이스) 이름. 없으면 「그 밖」 */
  label: string;
  sessions: CcSession[];
}

/** 프로젝트별 묶음: 승인 기다림이 있는 묶음 먼저, 그다음 이름 차례. 묶음 안은 승인 기다림 먼저, 그다음 받은 차례 그대로 */
export function bunchByProject(list: CcSession[], asking: (s: CcSession) => boolean = isAsking): ProjectBunch[] {
  const by = new Map<string, ProjectBunch>();
  for (const s of list) {
    const ws = workspaceName(s);
    const key = ws.toLowerCase();
    const b = by.get(key) ?? by.set(key, { key, label: ws || t("session.broadcastOther"), sessions: [] }).get(key)!;
    b.sessions.push(s);
  }
  const bunches = [...by.values()];
  for (const b of bunches) b.sessions = [...b.sessions.filter(asking), ...b.sessions.filter((s) => !asking(s))];
  const mine = (b: ProjectBunch) => (b.sessions.some(asking) ? 0 : 1);
  return bunches.sort((a, b) => mine(a) - mine(b) || (a.key ? 0 : 1) - (b.key ? 0 : 1) || a.label.localeCompare(b.label, "ko"));
}

/** 주 단추 글: 고른 수가 그대로 */
export const sendLabel = (n: number) => (n === 0 ? t("session.broadcastPick") : t("session.broadcastSendTo", { count: n }));

/** 줄 아래 caption: 상태 낱말(승인 기다림은 인주) · 호스트(여럿일 때) · 마지막 지시 */
function lineNote(s: CcSession, now: number, showHost: boolean): { state: string; mine: boolean; rest: string } {
  const st = displayState(s, now);
  const last = (s.lastPrompt ?? "").replace(/\s+/g, " ").trim();
  return { state: STATE_WORD[st], mine: isAsking(s), rest: [showHost ? s.host : "", last].filter(Boolean).join(" · ") };
}

/** 시트 몸(포털 없이 그려 시험한다) */
export function BroadcastBody({
  pool,
  picked,
  fixed,
  results,
  busy,
  showHost,
  now,
  onToggle,
  onPreset,
}: {
  pool: CcSession[];
  picked: Set<string>;
  /** 고르기 없이 정해진 세션(targets 로 받음) */
  fixed: boolean;
  results: Result[] | null;
  busy: boolean;
  showHost: boolean;
  now: number;
  onToggle: (key: string) => void;
  onPreset: (p: "mine" | "all" | "none") => void;
}) {
  const t = useT();
  // 질문·승인 카드를 기다리는 세션(O-68): 묶음·줄 맨 위 + 줄 강조 + 상태 낱말 자리에 낱말 표
  const asks = useAsking();
  const bunches = bunchByProject(pool, (s) => !!asks.of(s));
  const anyMine = pool.some(isAsking);
  const resultOf = (k: string) => results?.find((r) => r.key === k);
  return (
    <div className="bcast">
      {!fixed && (
        <div className="bcast-presets">
          <WordLinks
            className="bcast-presets__words"
            items={[
              { label: t("session.broadcastPresetMine"), onClick: () => onPreset("mine"), disabled: busy || !anyMine },
              { label: t("session.broadcastPresetAll"), onClick: () => onPreset("all"), disabled: busy || picked.size === pool.length },
              { label: t("session.broadcastPresetNone"), onClick: () => onPreset("none"), disabled: busy || picked.size === 0 },
            ]}
          />
          <p className="t-caption bcast-presets__count" aria-live="polite">
            <span className="bcast-num">{pool.length}</span>
            {t("session.broadcastCountOf")}
            <span className={picked.size ? "bcast-num bcast-num--on" : "bcast-num"}>{picked.size}</span>
            {t("session.broadcastCountPicked")}
          </p>
        </div>
      )}
      <div className="bcast-bunches">
        {bunches.map((b) => (
          <section key={b.key} className="bcast-bunch" aria-label={b.label}>
            <h3 className="bcast-bunch__head">
              <span className="bcast-bunch__name">{b.label}</span>
              <span className="t-caption bcast-bunch__count">{t("session.broadcastBunchCount", { n: b.sessions.length })}</span>
            </h3>
            <ul className="bcast-lines">
              {b.sessions.map((s) => {
                const k = keyOf(s);
                const on = fixed || picked.has(k);
                const note = lineNote(s, now, showHost);
                const r = resultOf(k);
                const asking = asks.of(s);
                const body = (
                  <>
                    <span className={`bcast-mark${on ? " bcast-mark--on" : ""}`} aria-hidden="true" />
                    <span className="bcast-row__text">
                      <span className="bcast-row__title">{sessionOwnTitle(s)}</span>
                      <span className="t-caption bcast-row__note">
                        {r ? (
                          r.ok ? (
                            <span className="bcast-row__sent">{t("session.broadcastSent")}</span>
                          ) : (
                            <>
                              <span className="bcast-row__fail">{t("session.broadcastCheck")}</span>
                              {r.error ? ` · ${r.error}` : ""}
                            </>
                          )
                        ) : (
                          <>
                            {asking ? <AskMark kind={asking} /> : <span className={note.mine ? "bcast-row__mine" : "bcast-row__state"}>{note.state}</span>}
                            {note.rest ? ` · ${note.rest}` : ""}
                          </>
                        )}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={k} className={askHl(asking).trim() || undefined}>
                    {fixed ? (
                      <div className={`bcast-row bcast-row--on bcast-row--fixed`}>{body}</div>
                    ) : (
                      <button type="button" className={`bcast-row${on ? " bcast-row--on" : ""}`} aria-pressed={on} disabled={busy} onClick={() => onToggle(k)}>
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** 시트 아래 붙는 자리: 지시(밑줄형 입력 + 받아쓰기) + 주 단추. 늘 보인다 */
export function BroadcastFoot({
  text,
  count,
  busy,
  onText,
  onSend,
  inputRef,
}: {
  text: string;
  count: number;
  busy: boolean;
  onText: (v: string) => void;
  onSend: () => void;
  inputRef?: React.Ref<HTMLTextAreaElement>;
}) {
  const t = useT();
  return (
    <div className="bcast-foot">
      <div className="bcast-say">
        <label className="t-label bcast-say__label" htmlFor="bcast-say">
          {t("session.broadcastSay")}
        </label>
        <Dictate className="bcast-say__wrap">
          <textarea
            id="bcast-say"
            ref={inputRef}
            className="t-body bcast-say__input"
            rows={2}
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder={t("session.broadcastPlaceholder")}
            disabled={busy}
          />
        </Dictate>
      </div>
      <Button wide busy={busy} disabled={count === 0} onClick={onSend}>
        {sendLabel(count)}
      </Button>
    </div>
  );
}

export function BroadcastSheet({
  open,
  targets: given,
  choices,
  showHost,
  onClose,
  onSent,
  onError,
}: {
  open: boolean;
  /** 보낼 세션이 이미 정해졌을 때(고르기 없음) */
  targets: CcSession[];
  /** 시트 안에서 고를 수 있는 세션. 있으면 targets 대신 고른 것 */
  choices?: CcSession[];
  showHost: boolean;
  onClose: () => void;
  /** 모두 보냈을 때 */
  onSent: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!open) return;
    setResults(null);
    setPicked(new Set());
    if (!choices) setTimeout(() => ref.current?.focus(), 0);
  }, [open]);
  const fixed = !choices;
  const pool = choices ?? given;
  const targets = fixed ? given : pool.filter((s) => picked.has(keyOf(s)));
  const toggle = (k: string) => {
    setResults(null);
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  };
  const preset = (p: "mine" | "all" | "none") => {
    setResults(null);
    setPicked(new Set(p === "none" ? [] : pool.filter((s) => p === "all" || isAsking(s)).map(keyOf)));
  };

  const send = async () => {
    if (!text.trim()) {
      ref.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const r = await broadcast(targets, text.trim());
      setResults(r);
      if (r.every((x) => x.ok)) {
        toast(t("session.broadcastSentToast", { count: r.length }), { tone: "success", timeout: 3500 });
        setText("");
        onSent();
        setTimeout(onClose, 1100);
      }
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      eyebrow={t("session.broadcastEyebrow")}
      title={t("session.broadcastTitle")}
      detent="full"
      foot={<BroadcastFoot text={text} count={targets.length} busy={busy} onText={setText} onSend={() => void send()} inputRef={ref} />}
    >
      <BroadcastBody
        pool={pool}
        picked={picked}
        fixed={fixed}
        results={results}
        busy={busy}
        showHost={showHost}
        now={Date.now()}
        onToggle={toggle}
        onPreset={preset}
      />
    </Sheet>
  );
}
