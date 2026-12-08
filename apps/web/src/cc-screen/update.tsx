// 세션 업데이트·Claude Code 설치 판(2026-11-12 「세션 업데이트 기능 넣어줘. OTTO 앱에서는 업데이트를 못하니 페이블 5.2 모델을 고를 수가 없어」).
// - 11-12 「재시작」: 머리 단추는 다시 띄울 수 있는 세션이면 늘 보인다 — 같은 판이면 「재시작」, 옛 판이면 「업데이트」(같은 확인 창·같은 /restart, 글만 다름).
// - 세션 머리: 그 세션이 쓰는 판(session.version)이 호스트에 설치된 판(host.claude.installed)보다 낮으면 「업데이트 ▾」 칩 → 확인 창 → POST …/restart
//   (relay 가 /exit 뒤 같은 칸에서 claude --resume — 같은 세션 ID 로 이어지고 권한 모드·모델·effort 를 다시 맞춘다, 20초 안팎).
// - 코드 공간 목록 위: 설치된 판이 npm 최신보다 낮고 앱에서 올릴 수 있으면(npm 전역) 「Claude Code 새 판 있음 · 설치」 띠 → 확인 → POST …/claude/update(몇 분).
//   옛 core·옛 relay(claude 칸 없음)는 둘 다 보이지 않는다. 사용자가 직접 누르는 것이 승인 — 카드 없음, core 감사 로그.
import { useState } from "react";
import { isOlder } from "@otto/shared/cc-version";
import { api, AuthError, type CcHost, type CcSession } from "../api.ts";
import { Banner, Button, Callout, Icon, Sheet, toast } from "../ui/index.ts";
import { modelBlock } from "./model-sheet.tsx";

/** 그 세션의 호스트에 설치된 판(모르면 null) */
export const installedOf = (s: Pick<CcSession, "host">, hosts: readonly CcHost[]): string | null => hosts.find((h) => h.name === s.host)?.claude?.installed ?? null;

/** 세션이 설치된 판보다 낮은 판으로 떠 있나(둘 다 알 때만) */
export const sessionOutdated = (s: Pick<CcSession, "host" | "version" | "state">, hosts: readonly CcHost[]): boolean => s.state !== "ended" && isOlder(s.version, installedOf(s, hosts));

/** 호스트에 새 판이 있고 앱에서 올릴 수 있나 */
export const hostUpdatable = (h: CcHost): boolean => !!h.claude && h.claude.way === "npm-global" && isOlder(h.claude.installed, h.claude.latest);

/**
 * 다시 띄울 수 있는 세션인가(2026-11-12 「세션 재시작 버튼 — 업데이트 버튼과 동일한 기능, 단 항시 떠 있음」):
 * 끝나지 않은 herdr 세션이고, 그 호스트 relay 가 설치 판을 알려 온다(claude 칸 — 세션 다시 띄우기와 같은 판에 들어온 것이라 그 유무로 가른다. 옛 relay 면 안 보임).
 */
export const sessionRestartable = (s: Pick<CcSession, "host" | "state" | "viaHerdr">, hosts: readonly CcHost[]): boolean => s.state !== "ended" && s.viaHerdr && installedOf(s, hosts) !== null;

/**
 * 머리 메타 줄의 「재시작」 — 늘 보인다(다시 띄울 수 있는 세션이면). 옛 판이면 같은 자리에서 「업데이트」로 바뀌고 남보라로 눈에 띈다.
 * 둘은 같은 일(/exit → 같은 칸에서 claude --resume)이라 단추를 둘로 두지 않는다.
 */
export function UpdateChip({ s, installed, outdated, onOpen }: { s: CcSession; installed: string | null; outdated: boolean; onOpen: () => void }) {
  const title = outdated ? `이 세션은 Claude Code ${s.version ?? "?"} 로 떠 있습니다 — 설치된 ${installed ?? "?"} 로 다시 띄우기` : "이 세션을 끝내고 같은 칸에서 다시 띄우기(대화는 그대로 이어집니다)";
  return (
    <button type="button" className={`ccs-head__model ccs-head__restart${outdated ? " ccs-head__update" : ""}`} onClick={onOpen} aria-haspopup="dialog" aria-label={outdated ? "업데이트" : "재시작"} title={title}>
      <Icon name="refresh" size={11} />
      {/* 폰은 「재시작」 글을 숨겨 아이콘만(머리 메타 줄에 브랜치 자리 — 12-03 리디자인 8). 「업데이트」는 늘 글로 */}
      <span className="ccs-head__restart-t">{outdated ? "업데이트" : "재시작"}</span>
    </button>
  );
}

export function UpdateSheet({ open, s, installed, ocOn, onClose, onChanged, onError }: { open: boolean; s: CcSession; installed: string | null; ocOn: boolean; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** 옛 판이면 「업데이트」, 같은 판이면 「재시작」 — 하는 일은 같고 글만 다르다 */
  const outdated = isOlder(s.version, installed);
  const block = modelBlock(s, ocOn)?.replace("모델을 바꿀", "다시 띄울").replace("바꿀 수 없습니다", "다시 띄울 수 없습니다") ?? null;
  const go = async () => {
    if (busy || block) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.ccRestart(s.host, s.sessionId);
      onClose();
      onChanged();
      const parts = [r.version ? `Claude Code ${r.version}` : outdated ? "새 판" : "", r.mode ? `권한 모드 ${r.mode}` : "", r.restored?.model ? `모델 ${r.restored.model}` : "", r.restored?.effort ? `effort ${r.restored.effort}` : ""].filter(Boolean);
      toast(outdated ? "세션을 새 판으로 다시 띄웠습니다" : "세션을 다시 띄웠습니다", { tone: r.note ? "warn" : "success", body: `${parts.join(", ")} — 같은 세션으로 이어집니다.${r.note ? ` ${r.note}` : ""}`, timeout: r.note ? 9000 : 5000 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title={outdated ? "세션 업데이트" : "세션 재시작"}
      subtitle={outdated ? `지금 Claude Code ${s.version ?? "?"} → 설치된 ${installed ?? "?"}` : `Claude Code ${s.version ?? installed ?? "?"} 그대로 다시 띄웁니다`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            닫기
          </Button>
          <Button variant="primary" icon="refresh" busy={busy} disabled={!!block || busy} onClick={() => void go()}>
            {busy ? "다시 띄우는 중…" : "다시 띄우기"}
          </Button>
        </>
      }
    >
      {block ? (
        <Callout tone="amber" icon="alert">
          {block}
        </Callout>
      ) : (
        <Callout icon="info">
          {outdated
            ? "이 세션을 /exit 로 끝내고 같은 칸에서 새 판으로 다시 띄웁니다(claude --resume). 대화는 같은 세션으로 이어지고, 권한 모드와 이 세션만 바꾼 모델·effort 는 다시 맞춥니다. 20초 안팎 걸리고, 새 판에서 Fable 5.2 같은 새 모델을 고를 수 있습니다."
            : "이 세션을 /exit 로 끝내고 같은 칸에서 다시 띄웁니다(claude --resume). 대화는 같은 세션으로 이어지고, 권한 모드와 이 세션만 바꾼 모델·effort 는 다시 맞춥니다. 20초 안팎 걸립니다. 돌던 백그라운드 작업은 끄지 않고 백그라운드 세션으로 옮깁니다."}
        </Callout>
      )}
      {busy && <p className="ccs-field__hint">세션 화면이 잠깐 비었다가 다시 뜹니다…</p>}
      {problem && (
        <p className="ccs-field__hint ccs-field__hint--bad" role="alert">
          {problem}
        </p>
      )}
    </Sheet>
  );
}

/** 코드 공간 목록 위 띠: 새 판 있음 · 설치(확인 창). 올릴 호스트가 없으면 아무것도 없음 */
export function ClaudeUpdateNotice({ hosts, onChanged, onError }: { hosts: readonly CcHost[]; onChanged: () => void; onError?: (e: unknown) => void }) {
  const [ask, setAsk] = useState<CcHost | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const targets = hosts.filter((h) => h.connected && hostUpdatable(h));
  if (!targets.length && !busy) return null;
  const go = async (h: CcHost) => {
    setBusy(h.name);
    setProblem(null);
    try {
      const r = await api.ccClaudeUpdate(h.name);
      setAsk(null);
      onChanged();
      toast(`${h.name} 의 Claude Code 를 ${r.installed ?? "새 판"} 으로 올렸습니다`, { tone: "success", body: "떠 있는 세션은 세션 머리의 「업데이트」로 하나씩 새 판으로 다시 띄우세요.", timeout: 7000 });
    } catch (e) {
      if (e instanceof AuthError && onError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {targets.map((h) => (
        <Banner
          key={h.name}
          tone="accent"
          icon="refresh"
          className="ccs-update-notice"
          action={
            <Button variant="secondary" size="sm" busy={busy === h.name} disabled={!!busy} onClick={() => setAsk(h)}>
              설치
            </Button>
          }
        >
          <b>Claude Code 새 판 {h.claude!.latest}</b>
          <span className="ccs-muted">
            {" "}
            — {hosts.length > 1 ? `${h.name} 에 ` : ""}설치된 판은 {h.claude!.installed} 입니다.
          </span>
        </Banner>
      ))}
      <Sheet
        open={ask !== null}
        onClose={() => !busy && setAsk(null)}
        size="sm"
        title="Claude Code 설치 판 올리기"
        subtitle={ask ? `${ask.name}, ${ask.claude?.installed} → ${ask.claude?.latest}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)} disabled={!!busy}>
              닫기
            </Button>
            <Button variant="primary" icon="refresh" busy={!!busy} disabled={!!busy} onClick={() => ask && void go(ask)}>
              {busy ? "올리는 중…" : "올리기"}
            </Button>
          </>
        }
      >
        <Callout icon="info">npm 으로 전역 설치된 Claude Code 를 최신판으로 올립니다(npm install -g). 몇 분 걸릴 수 있고, 떠 있는 세션은 그대로 옛 판으로 돕니다 — 끝난 뒤 세션마다 「업데이트」로 새 판으로 다시 띄우세요.</Callout>
        {problem && (
          <p className="ccs-field__hint ccs-field__hint--bad" role="alert">
            {problem}
          </p>
        )}
      </Sheet>
    </>
  );
}
