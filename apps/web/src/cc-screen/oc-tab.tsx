// 세션 옆 칸 「opencode」 탭(OTTO U41 — 모모에는 ⋯ 메뉴 줄과 대화 탭 띠만 있었다).
// 이 세션의 opencode 로 이어 하기 상태를 한 장으로: 상태 · 모델 · 누적 $ · 옮긴 것 · 켜기/끄기 단추(같은 길 — toggleOpencode).
// 상태 자료(useOpencode)는 세션 화면이 이미 읽어 둔 것을 받는다(같은 세션을 두 번 묻지 않게). 켰을 때의 대화는 대화 탭(OcTranscript) 그대로.
import type { OcState } from "../api.ts";
import { Badge, Button, Callout, Empty } from "../ui/index.ts";
import { handoffLine, ocCostText, ocModelShort, ocStatusView, ocTag } from "./opencode-model.ts";
import { ocToggleHint } from "./opencode.tsx";

/** 탭 본문 모양(순수 함수 — 시험이 본다). null: 옛 core·이 세션엔 없음 */
export function ocTabView(state: OcState | null): { kind: "none" } | { kind: "unavailable"; reason: string } | { kind: "ok"; on: boolean; status: ReturnType<typeof ocStatusView>; model: string; cost: string; handoff: string | null; hint: string } {
  if (!state) return { kind: "none" };
  if (!state.available && !state.on) return { kind: "unavailable", reason: state.reason ?? "이 세션은 opencode 로 이어 할 수 없습니다" };
  return {
    kind: "ok",
    on: state.on,
    status: state.on ? ocStatusView(state) : { text: "꺼짐 — Claude Code 로 보냄", tone: "gray" },
    model: `${ocTag(state.model)}, ${ocModelShort(state.model)}`,
    cost: ocCostText(state.cost),
    handoff: state.handoff ? handoffLine(state.handoff) : null,
    hint: ocToggleHint(state),
  };
}

export function OcTab({
  state,
  problem,
  busy,
  onToggle,
}: {
  state: OcState | null;
  problem: string | null;
  busy: boolean;
  onToggle: (on: boolean) => void;
}) {
  const v = ocTabView(state);
  if (v.kind === "none")
    return (
      <Empty icon="code" title="opencode 상태가 없습니다">
        이 OTTO 서버(core)가 opencode 이어 하기를 모르거나, 아직 상태를 받지 못했습니다.
      </Empty>
    );
  if (v.kind === "unavailable")
    return (
      <Empty icon="code" title="opencode 로 이어 할 수 없습니다">
        {v.reason}
      </Empty>
    );
  return (
    <section className="ui-card ccs-side-card ccs-octab" aria-label="opencode">
      <dl className="ccs-info">
        <dt>상태</dt>
        <dd>
          <Badge tone={v.status.tone}>{v.status.text}</Badge>
        </dd>
        <dt>모델</dt>
        <dd className="ccs-info__mono">{v.model}</dd>
        <dt>쓴 돈</dt>
        <dd>{v.cost}</dd>
        {v.handoff && (
          <>
            <dt>옮긴 것</dt>
            <dd>{v.handoff}</dd>
          </>
        )}
      </dl>
      {problem && <Callout tone="amber">{problem}</Callout>}
      {state?.status === "error" && state.error && <Callout tone="red">{state.error}</Callout>}
      <p className="ccs-octab__hint">{v.hint}</p>
      <Button size="sm" variant={v.on ? "secondary" : "primary"} busy={busy} onClick={() => onToggle(!v.on)}>
        {v.on ? "Claude Code 로 돌아가기" : "opencode 로 이어 하기"}
      </Button>
    </section>
  );
}
