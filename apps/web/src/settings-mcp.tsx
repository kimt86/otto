// 설정 > 연결 「외부 도구(MCP)」 줄(2026-12-07): 테오 같은 바깥 에이전트가 OTTO 실시간 듣기(자막·번역·회의록·지난 대화)를 읽는 원격 MCP 토큰.
// 연결 띠 한 줄(12-04 6단위 — 이름 · 「토큰, 마지막 사용」 · 상태 점 · 동작), 토큰 목록·지우기·여는 범위는 「토큰과 자세히」 안.
// 토큰 값은 만든 그 순간 이 화면에만(core 는 해시만 둔다) — 화면을 떠나면 다시 볼 수 없다.
import { useCallback, useEffect, useState } from "react";
import { api, AuthError, NotFoundError, type McpTokens } from "./api.ts";
import { fullTime } from "./mo-parts.tsx";
import { Button } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { Callout } from "./ui/notice.tsx";
import { toast } from "./ui/toast.tsx";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "없음";

const ok = (title: string, body?: string) => toast(title, { tone: "success", ...(body ? { body } : {}) });
const fail = (title: string, e: unknown) => toast(title, { tone: "error", body: e instanceof Error ? e.message : String(e) });

/** 줄 아래 한 줄 글: 토큰 수와 가장 최근 사용 */
export function mcpSummary(m: McpTokens): string {
  if (!m.tokens.length) return "바깥 에이전트가 실시간 자막·회의록·지난 대화를 읽게 합니다";
  const last = m.tokens.map((t) => t.lastUsedAt).filter((x): x is string => !!x).sort().at(-1) ?? null;
  const names = m.tokens.map((t) => t.name).join(", ");
  return `${names}, 마지막 사용 ${fmt(last)}`;
}

/** Claude Code 에 넣는 명령(토큰 자리는 받은 값) */
export function mcpAddCommand(url: string, token: string): string {
  return `claude mcp add --transport http otto ${url} --header "Authorization: Bearer ${token}"`;
}

const copy = (text: string, what: string) =>
  void navigator.clipboard.writeText(text).then(
    () => ok(`${what}을 복사했습니다`),
    () => toast("복사하지 못했습니다", { tone: "error", body: "글을 길게 눌러 복사하세요." }),
  );

export function McpCard({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  // undefined 불러오는 중, null 옛 core(경로 없음)
  const [m, setM] = useState<McpTokens | null | undefined>(undefined);
  const [name, setName] = useState("테오");
  const [making, setMaking] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string; url: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      api
        .mcpTokens()
        .then(setM)
        .catch((e: unknown) => {
          if (e instanceof NotFoundError) setM(null);
          else if (e instanceof AuthError) onError(e);
        }),
    [onError],
  );
  useEffect(() => {
    void reload();
  }, [refreshKey, reload]);

  if (m === null) return null;

  const make = async () => {
    setMaking(true);
    try {
      const r = await api.mcpCreateToken(name.trim());
      setIssued({ name: r.name, token: r.token, url: r.url });
      ok("토큰을 만들었습니다", `${r.name} — 토큰은 이 화면에서 한 번만 보입니다.`);
      await reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("토큰을 만들지 못했습니다", e);
    } finally {
      setMaking(false);
    }
  };
  const remove = async (id: string, n: string) => {
    try {
      await api.mcpDeleteToken(id);
      ok("토큰을 지웠습니다", `${n} — 지금부터 막힙니다.`);
      setConfirmId(null);
      await reload();
    } catch (e) {
      fail("토큰을 지우지 못했습니다", e);
    }
  };

  const using = !!m?.live.subscribed;
  const count = m?.tokens.length ?? 0;
  const state = using ? { tone: "green", label: "읽는 중" } : count ? { tone: "gray", label: `토큰 ${count}개` } : { tone: "gray", label: "토큰 없음" };

  return (
    <article className="mo-gcard" aria-labelledby="mcp-title">
      <div className="mo-gcard__head">
        <span className="mo-gcard__logo" aria-hidden="true">
          <Icon name="link" size={20} />
        </span>
        <div className="mo-gcard__titles">
          <h3 id="mcp-title">외부 도구(MCP)</h3>
          <p className={count ? "num" : undefined} title={using && m?.live.lastCallAt ? `마지막 실시간 부름 ${fullTime(m.live.lastCallAt)}` : undefined}>
            {m ? mcpSummary(m) : "불러오는 중…"}
          </p>
        </div>
        <span className="mo-gcard__state">
          <span className={`mo-dot mo-dot--${state.tone}`} aria-hidden="true" />
          {state.label}
        </span>
        <div className="mo-gcard__acts mo-foot">
          {!issued && (
            <Button size="sm" variant={count ? "secondary" : "primary"} icon="key" busy={making} disabled={!m || !name.trim()} onClick={() => void make()}>
              토큰 만들기
            </Button>
          )}
        </div>
      </div>

      {issued && (
        <div className="mo-gcard__status">
          <div className="issued">
            <p className="hint">
              <strong>{issued.name}</strong> 토큰입니다. 이 화면을 떠나면 다시 볼 수 없습니다. 그 도구의 MCP 설정에 주소와 헤더를 넣으세요.
            </p>
            <pre className="issued__cmd">{`주소  ${issued.url}\n헤더  Authorization: Bearer <아래 토큰>`}</pre>
            <div className="mo-row-btns">
              <code className="issued__token">{issued.token}</code>
              <Button size="sm" variant="primary" icon="copy" onClick={() => copy(issued.token, "토큰")}>
                토큰 복사
              </Button>
              <Button size="sm" icon="copy" onClick={() => copy(`Authorization: Bearer ${issued.token}`, "헤더")}>
                헤더 복사
              </Button>
              <Button size="sm" icon="terminal" onClick={() => copy(mcpAddCommand(issued.url, issued.token), "Claude Code 명령")}>
                Claude Code 명령 복사
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>
                다 했어요
              </Button>
            </div>
          </div>
        </div>
      )}

      {m && (
        <details className="mo-gcard__more" open={!count ? true : undefined}>
          <summary>
            <Icon name="chevronDown" size={13} className="mo-gcard__chev" />
            토큰과 자세히
          </summary>
          <div className="mo-gcard__status mo-stack">
            <p className="hint">
              주소 <code>{m.url}</code> · 헤더 <code>Authorization: Bearer &lt;토큰&gt;</code>. 읽기만 엽니다: 실시간 자막·번역(화자), 「회의록 쓰기」를 켰을 때의 실시간 회의록, 지난 대화 목록·상세. 힌트·안경에
              띄우기·설정 바꾸기는 열지 않습니다. 부를 때마다 감사 로그에 도구 이름·토큰 이름·개수만 남습니다.
            </p>
            {count > 0 && (
              <ul className="mo-kv">
                {m.tokens.map((t) => (
                  <li key={t.id}>
                    <span className="mo-kv__name">
                      <Icon name="key" size={15} /> {t.name}
                    </span>
                    <span className="mo-kv__code num" title={`만든 때 ${fullTime(t.createdAt)}`}>
                      마지막 사용 {fmt(t.lastUsedAt)}
                    </span>
                    {confirmId === t.id ? (
                      <span className="mo-row-btns">
                        <Button size="sm" variant="danger" onClick={() => void remove(t.id, t.name)}>
                          정말 지우기
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                          그만두기
                        </Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="danger-ghost" icon="trash" onClick={() => setConfirmId(t.id)}>
                        지우기
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <form
              className="mo-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                void make();
              }}
            >
              <label className="mo-field">
                <span>새 토큰 이름</span>
                <input className="mo-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} />
              </label>
              <Button type="submit" icon="plus" busy={making} disabled={!name.trim() || !!issued}>
                토큰 만들기
              </Button>
            </form>
            {count >= 20 && (
              <Callout tone="amber" icon="alert">
                토큰은 20개까지입니다. 안 쓰는 것을 지워 주세요.
              </Callout>
            )}
          </div>
        </details>
      )}
    </article>
  );
}
