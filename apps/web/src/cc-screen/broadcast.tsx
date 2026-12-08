// 여러 세션에 같은 지시(설계서 §5.3) — 서버 일괄 API 없이 api.ccPrompt 를 세션마다 차례로 부른다. 결과는 세션별 한 줄.
// 고르기는 시트 안 체크 상자(2026-12-01 — 예전 코드 첫 화면의 줄 고르기 · 고르기 바는 첫 화면과 함께 없앰).
import { useEffect, useRef, useState } from "react";
import { api, AuthError, type CcSession } from "../api.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { SessionLabel } from "../sessions.tsx";
import { Button, Callout, Icon, Sheet, toast } from "../ui/index.ts";
import { Dictate } from "../dictate-button.tsx";


type Result = { key: string; name: string; ok: boolean; error?: string };

/** 차례로 보내고 세션별 결과 */
export async function broadcast(targets: CcSession[], text: string, send = api.ccPrompt): Promise<Result[]> {
  const out: Result[] = [];
  for (const s of targets) {
    const key = `${s.host}/${s.sessionId}`;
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
  /** 보낼 수 있는 고른 세션 */
  targets: CcSession[];
  /** 시트 안에서 고르기(2026-12-01 — 코드 첫 화면의 줄 고르기를 없애며 세션 목록 「여러 세션에 보내기」가 연다): 고를 수 있는 세션. 있으면 targets 대신 고른 것 */
  choices?: CcSession[];
  showHost: boolean;
  onClose: () => void;
  /** 모두 보냈을 때(선택 해제) */
  onSent: () => void;
  onError: (e: unknown) => void;
}) {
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
  const keyOf = (s: CcSession) => `${s.host}/${s.sessionId}`;
  const targets = choices ? choices.filter((s) => picked.has(keyOf(s))) : given;
  const toggle = (k: string, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });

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
        toast(`${r.length}개 세션에 보냈습니다`, { tone: "success", timeout: 3500 });
        setText("");
        onSent();
        setTimeout(onClose, 900);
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
      title="여러 세션에 같은 지시"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            닫기
          </Button>
          <Button variant="primary" icon="megaphone" busy={busy} disabled={targets.length === 0} onClick={() => void send()}>
            {`${targets.length}개 세션에 보내기`}
          </Button>
        </>
      }
    >
      {choices ? (
        <ul className="ccs-targets ccs-targets--pick" aria-label="보낼 세션 고르기">
          {choices.map((s) => (
            <li key={keyOf(s)} className="ccs-target">
              <label className="ccs-target__pick">
                <input type="checkbox" checked={picked.has(keyOf(s))} disabled={busy} onChange={(e) => toggle(keyOf(s), e.target.checked)} />
                {showHost ? `${s.host}, ` : ""}
                <SessionLabel s={s} />
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="ccs-targets" aria-label="보낼 세션">
          {targets.map((s) => (
            <li key={`${s.host}/${s.sessionId}`} className="ccs-target">
              <Icon name="sessions" size={12} />
              {showHost ? `${s.host}, ` : ""}
              <SessionLabel s={s} />
            </li>
          ))}
        </ul>
      )}
      <label className="ccs-field">
        <span className="ccs-field__label">지시</span>
        <Dictate>
          <textarea
            ref={ref}
            className="ccs-input ccs-input--area"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="예: 지금까지 한 일을 CURRENT.md 에 정리해 줘"
            disabled={busy}
          />
        </Dictate>
      </label>
      {results && (
        <div className="ccs-results" aria-live="polite">
          {results.map((r) =>
            r.ok ? (
              <Callout key={r.key} icon="checkCircle">
                {r.name} — 보냄
              </Callout>
            ) : (
              <Callout key={r.key} tone="red" icon="xCircle">
                {r.name} — {r.error}
              </Callout>
            ),
          )}
        </div>
      )}
    </Sheet>
  );
}
