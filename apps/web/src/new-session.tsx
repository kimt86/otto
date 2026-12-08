// 새 Claude Code 세션 띄우기(리디자인 S2b — 설계서 §5.2 중 OTTO 에 맞는 것). 맥의 herdr 에 새 탭을 만들고 그 폴더에서 Claude Code 를 띄운다(relay: new-session.ts).
// 목록에는 Claude Code 가 이미 신뢰한 폴더가 보이고, 처음 여는 폴더는 경로를 직접 쓴다. 신뢰 질문이 뜨면 승인함에 카드로 온다 —
// 사용자가 「신뢰하고 열기」를 누르면 그때 세션이 열린다(2026-10-26 신뢰카드. OTTO 는 신뢰 질문에 답하지 않음).
// 사용자가 직접 누르는 것이라 승인 없이 바로 가고, 감사 로그에 남는다. 창은 공용 시트(PC 가운데 창 · 폰 아래 시트, Esc·뒤 막으로 닫힘).
import { useEffect, useMemo, useState } from "react";
import { api, AuthError, type CcHost } from "./api.ts";
import { shortPath } from "./sessions.tsx";
import { Button, Callout, Sheet, Tabs, toast } from "./ui/index.ts";
import { Dictate } from "./dictate-button.tsx";

type Folder = { path: string; recent: boolean };

export function NewSessionSheet({
  hosts,
  onClose,
  onStarted,
  onError,
}: {
  /** 연결된 호스트 */
  hosts: CcHost[];
  onClose: () => void;
  /** 띄운 세션(목록에 늦게 나타나면 sessionId 는 null) */
  onStarted: (host: string, sessionId: string | null, note?: string) => void;
  onError: (e: unknown) => void;
}) {
  const [host, setHost] = useState(hosts[0]?.name ?? "");
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!host) return;
    setFolders(null);
    setPicked(null);
    api
      .ccFolders(host)
      .then((r) => setFolders(r.folders))
      .catch((e: unknown) => {
        if (e instanceof AuthError) onError(e);
        else setProblem(e instanceof Error ? e.message : String(e));
        setFolders([]);
      });
  }, [host, onError]);

  const q = filter.trim();
  /** 경로를 직접 쓰는 중(/… 또는 ~/…) */
  const typedPath = /^(\/|~(\/|$))/.test(q) ? q.replace(/\/+$/, "") || "/" : null;
  const shown = useMemo(() => {
    const all = folders ?? [];
    if (!q) return all;
    const needle = q.toLowerCase();
    return all.filter((f) => shortPath(f.path).toLowerCase().includes(needle) || f.path.toLowerCase().includes(needle));
  }, [folders, q]);
  const typedIsListed = typedPath !== null && (folders ?? []).some((f) => f.path === typedPath || shortPath(f.path) === typedPath);
  const target = picked ?? (typedPath && !typedIsListed ? typedPath : shown.length === 1 ? shown[0]!.path : null);

  const start = async () => {
    if (!target || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.ccStartSession(host, target, prompt.trim() || undefined, name.trim() || undefined);
      if (r.trust) {
        // 신뢰 질문 → 승인함 카드. 세션은 사용자가 「신뢰하고 열기」를 누른 뒤에 열린다
        toast("신뢰 질문을 카드로 보냈습니다", { tone: "warn", body: `${shortPath(target)} — 승인함에서 「신뢰하고 열기」를 누르면 세션이 열립니다`, timeout: 6000 });
        onStarted(host, null, r.note);
        location.hash = "#/workshop/approvals";
        return;
      }
      toast("세션을 띄웠습니다", { tone: "success", body: r.note ?? (r.sessionId ? shortPath(target) : `${shortPath(target)} — 목록에 곧 나타납니다`), timeout: 3500 });
      onStarted(host, r.sessionId, r.note);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="새 세션"
      subtitle="호스트의 herdr 에 새 탭을 열고 Claude Code 를 띄웁니다."
      footer={
        <>
          <span className="ccs-new__target">{target ? shortPath(target) : "폴더를 고르세요"}</span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" icon="sessions" busy={busy} disabled={!target} onClick={() => void start()}>
            세션 띄우기
          </Button>
        </>
      }
    >
      {hosts.length > 1 && (
        <div className="ccs-field">
          <span className="ccs-field__label">호스트</span>
          <Tabs mode="filter" label="호스트" items={hosts.map((h) => ({ id: h.name, label: h.name }))} value={host} onChange={setHost} />
        </div>
      )}

      <div className="ccs-field">
        <label className="ccs-field__label" htmlFor="newsession-filter">
          폴더
        </label>
        <input
          id="newsession-filter"
          className="ccs-input"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPicked(null);
          }}
          placeholder="찾기, 또는 경로 직접 쓰기(~/Projects/…)"
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
        <ul className="ccs-folders" aria-label="폴더 목록">
          {folders === null && <li className="ccs-folders__empty">폴더를 불러오는 중…</li>}
          {typedPath && !typedIsListed && (
            <li>
              <button type="button" className="ccs-folder" aria-pressed={picked === null} onClick={() => setPicked(null)} disabled={busy}>
                <span className="ccs-folder__path">{typedPath}</span>
                <span className="ccs-folder__tag">직접 쓴 경로</span>
              </button>
            </li>
          )}
          {shown.map((f) => (
            <li key={f.path}>
              <button type="button" className="ccs-folder" onClick={() => setPicked(f.path)} disabled={busy} aria-pressed={target === f.path}>
                <span className="ccs-folder__path">{shortPath(f.path)}</span>
                {f.recent && <span className="ccs-folder__tag">최근</span>}
              </button>
            </li>
          ))}
          {folders !== null && shown.length === 0 && !typedPath && <li className="ccs-folders__empty">맞는 폴더가 없습니다.</li>}
        </ul>
      </div>
      <Callout>처음 여는 폴더는 신뢰 질문이 카드로 옵니다. 목록에는 이미 신뢰한 폴더가 보이고, 처음 여는 폴더는 경로를 직접 쓰세요 — 승인함 카드에서 「신뢰하고 열기」를 누르면 세션이 열립니다(OTTO 는 대신 답하지 않습니다).</Callout>

      <div className="ccs-field">
        <label className="ccs-field__label" htmlFor="newsession-name">
          이름 <span className="ccs-field__opt">(비워 두면 Claude Code 가 지은 제목)</span>
        </label>
        <input
          id="newsession-name"
          className="ccs-input"
          value={name}
          maxLength={60}
          placeholder="예: otto-g2-plugin"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setName(e.target.value.replace(/[\r\n]/g, "").replace(/^\/+/, ""))}
          disabled={busy}
        />
      </div>

      <div className="ccs-field">
        <label className="ccs-field__label" htmlFor="newsession-prompt">
          첫 지시 <span className="ccs-field__opt">(비워 두면 띄우기만)</span>
        </label>
        <Dictate>
          <textarea
            id="newsession-prompt"
            className="ccs-input ccs-input--area"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="예: 테스트가 깨지는 원인을 찾아서 고쳐 줘"
            disabled={busy}
          />
        </Dictate>
      </div>

      {problem && (
        <Callout tone="red" icon="alert">
          {problem}
        </Callout>
      )}
    </Sheet>
  );
}
