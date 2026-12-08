// 설정 > 연결 「운동 자동 가져오기」 줄(F1-7): 상태·토큰 만들기(한 번만 보임)·닫기·보낼 주소와 단축어 순서.
// 토큰 값은 이 컴포넌트 state 에만 둔다(localStorage·로그 없음). 화면을 떠나면 다시 볼 수 없다.
import { useCallback, useEffect, useState } from "react";
import { AuthError, NotFoundError } from "./api.ts";
import { closeHealthIngest, HEALTH_STEPS, healthIngestApi, healthIngestUrl, healthSummary, makeHealthToken, type HealthIngestState } from "./health-ingest-api.ts";
import { Button } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { Callout } from "./ui/notice.tsx";
import { toast } from "./ui/toast.tsx";

const copy = (text: string, what: string) =>
  void navigator.clipboard.writeText(text).then(
    () => toast(`${what}을 복사했습니다`, { tone: "success" }),
    () => toast("복사하지 못했습니다", { tone: "error", body: "글을 길게 눌러 복사하세요." }),
  );
const fail = (title: string, e: unknown) => toast(title, { tone: "error", body: e instanceof Error ? e.message : String(e) });

export function HealthIngestCard({ refreshKey, onError }: { refreshKey: number; onError: (e: unknown) => void }) {
  // undefined 불러오는 중, null 옛 core(경로 없음)
  const [s, setS] = useState<HealthIngestState | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"remake" | "close" | null>(null);
  const [issued, setIssued] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      healthIngestApi
        .status()
        .then(setS)
        .catch((e: unknown) => {
          if (e instanceof NotFoundError) setS(null);
          else if (e instanceof AuthError) onError(e);
        }),
    [onError],
  );
  useEffect(() => {
    void reload();
  }, [refreshKey, reload]);

  if (s === null) return null;

  const make = async (confirmed: boolean) => {
    setBusy(true);
    try {
      const r = await makeHealthToken(healthIngestApi, { configured: !!s?.configured, confirmed });
      if (r.kind === "confirm") setAsking("remake");
      else {
        setIssued(r.token);
        setAsking(null);
        toast("토큰을 만들었습니다", { tone: "success", body: "토큰은 이 화면에서 한 번만 보입니다." });
        await reload();
      }
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("토큰을 만들지 못했습니다", e);
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    setBusy(true);
    try {
      await closeHealthIngest(healthIngestApi);
      setIssued(null);
      setAsking(null);
      toast("입구를 닫았습니다", { tone: "success", body: "지금부터 단축어가 보내도 받지 않습니다." });
      await reload();
    } catch (e) {
      fail("닫지 못했습니다", e);
    } finally {
      setBusy(false);
    }
  };

  const on = !!s?.configured;
  const url = healthIngestUrl(s?.path);

  return (
    <article className="mo-gcard" aria-labelledby="health-title">
      <div className="mo-gcard__head">
        <span className="mo-gcard__logo" aria-hidden="true">
          <Icon name="link" size={20} />
        </span>
        <div className="mo-gcard__titles">
          <h3 id="health-title">운동 자동 가져오기</h3>
          <p>{healthSummary(s ?? null)}</p>
        </div>
        <span className="mo-gcard__state">
          <span className={`mo-dot mo-dot--${on ? "green" : "gray"}`} aria-hidden="true" />
          {on ? "열림" : "닫힘"}
        </span>
        <div className="mo-gcard__acts mo-foot">
          {!issued && !asking && (
            <Button size="sm" variant={on ? "secondary" : "primary"} icon="key" busy={busy} disabled={!s} onClick={() => void make(false)}>
              토큰 만들기
            </Button>
          )}
        </div>
      </div>

      {asking === "remake" && (
        <div className="mo-gcard__status">
          <Callout tone="amber" icon="alert">
            다시 만들면 지금 쓰는 토큰은 바로 못 씁니다. 단축어마다 새 토큰으로 바꿔 넣어야 합니다.
          </Callout>
          <div className="mo-row-btns">
            <Button size="sm" variant="danger" busy={busy} onClick={() => void make(true)}>
              그래도 다시 만들기
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
              그만두기
            </Button>
          </div>
        </div>
      )}

      {issued && (
        <div className="mo-gcard__status">
          <div className="issued">
            <p className="hint">이 화면을 떠나면 다시 볼 수 없습니다. 단축어의 머리에 넣으세요.</p>
            <div className="mo-row-btns">
              <code className="issued__token">{issued}</code>
              <Button size="sm" variant="primary" icon="copy" onClick={() => copy(issued, "토큰")}>
                토큰 복사
              </Button>
              <Button size="sm" icon="copy" onClick={() => copy(`Authorization: Bearer ${issued}`, "헤더")}>
                헤더 복사
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>
                다 했어요
              </Button>
            </div>
          </div>
        </div>
      )}

      <details className="mo-gcard__more" open={!on ? true : undefined}>
        <summary>
          <Icon name="chevronDown" size={13} className="mo-gcard__chev" />
          주소와 단축어 만드는 순서
        </summary>
        <div className="mo-gcard__status mo-stack">
          <p className="hint">
            보낼 주소 <code>{url}</code> · 헤더 <code>Authorization: Bearer &lt;토큰&gt;</code>
          </p>
          <div className="mo-row-btns">
            <Button size="sm" icon="copy" onClick={() => copy(url, "주소")}>
              주소 복사
            </Button>
          </div>
          <ol className="hint">
            {HEALTH_STEPS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
          {on &&
            (asking === "close" ? (
              <span className="mo-row-btns">
                <Button size="sm" variant="danger" busy={busy} onClick={() => void close()}>
                  정말 닫기
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                  그만두기
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="danger-ghost" icon="trash" onClick={() => setAsking("close")}>
                닫기(토큰 지우기)
              </Button>
            ))}
        </div>
      </details>
    </article>
  );
}
