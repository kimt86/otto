// 세션 「opencode」 보기 — docs/design.md §5.4 세션 화면 문법으로 새로 짰다(J2-3).
// 다른 보기(정보·문서)와 같은 지면: 좌우 여백 --gutter(폰 24), 상자·배지·알약 없음.
//   쓸 수 있으면: 눈썹 글 「opencode」 → 명조 한 문장(지금 누가 이 세션을 맡았나) → 괘선 줄 넷(상태·모델·쓴 돈·옮긴 것) → 설명 caption
//                → 꺼져 있으면 주 단추 「opencode 로 이어 하기」, 켜져 있으면 낱말 「Claude Code 로 돌아가기」.
//   못 쓰거나 상태가 없으면: EmptyLine(명조 한 문장 + 까닭 + 낱말 「대화로」).
// 상태 자료(useOpencode)는 세션 화면이 이미 읽어 둔 것을 받는다(같은 세션을 두 번 묻지 않게).
import type { ReactNode } from "react";
import type { OcState } from "../api.ts";
import { Button, EmptyLine, WordLink, WordLinks, type WordLinkProps } from "../design/index.ts";
import { handoffLine, ocCostText, ocModelShort, ocStatusView, ocTag } from "./opencode-model.ts";
import { haeyo, ocToggleHint, OcStateWord } from "./opencode.tsx";

export type OcTabModel =
  | { kind: "none" }
  | { kind: "unavailable"; reason: string }
  | { kind: "ok"; on: boolean; lead: string; status: ReturnType<typeof ocStatusView>; model: string; vendor: string; cost: string; handoff: string | null; hint: string };

/** 문장 끝에 마침표가 없으면 붙인다(까닭 글을 한 문장으로) */
const sentence = (t: string) => (/[.?!)]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

/** 지금 누가 이 세션을 맡았나 — 명조 한 문장 */
function ocLead(s: OcState): string {
  if (!s.on) return "지금은 Claude Code 가 이 세션을 맡고 있어요.";
  switch (s.status) {
    case "busy":
      return "opencode 가 이 세션을 이어 받아 일하는 중이에요.";
    case "permission":
      return "opencode 가 허락을 기다려요.";
    case "error":
      return "opencode 가 멈췄어요.";
    default:
      return ocStatusView(s).text === "첫 명령을 기다림" ? "opencode 가 첫 명령을 기다려요." : "opencode 가 이 세션을 이어 하고 있어요.";
  }
}

/** 보기 모양(순수 함수 — 시험이 본다). null: 옛 core·이 세션엔 없음 */
export function ocTabView(state: OcState | null): OcTabModel {
  if (!state) return { kind: "none" };
  if (!state.available && !state.on) return { kind: "unavailable", reason: sentence(haeyo(state.reason ?? "이 세션은 opencode 로 이어 할 수 없어요")) };
  return {
    kind: "ok",
    on: state.on,
    lead: ocLead(state),
    status: state.on ? ocStatusView(state) : { text: "꺼짐 — Claude Code 로 보내요", tone: "gray" },
    model: ocModelShort(state.model),
    vendor: ocTag(state.model),
    cost: ocCostText(state.cost),
    handoff: state.handoff ? `${handoffLine(state.handoff)} · ${state.handoff.chars.toLocaleString()}자` : null,
    hint: ocToggleHint(state),
  };
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="ccs-oc__fact">
      <dt className="t-caption">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function OcTab({
  state,
  problem,
  busy,
  onToggle,
  onToChat,
}: {
  state: OcState | null;
  problem: string | null;
  busy: boolean;
  onToggle: (on: boolean) => void;
  /** 「대화로」(폰 — 넓은 화면은 대화가 늘 옆에 있어 없음) */
  onToChat?: (() => void) | undefined;
}) {
  const v = ocTabView(state);
  const toChat = onToChat ? <WordLink label="대화로" onClick={onToChat} /> : undefined;
  if (v.kind === "none")
    return (
      <section className="ccs-oc" aria-label="opencode">
        <EmptyLine sentence="opencode 상태를 아직 받지 못했어요." sub="이 OTTO 가 opencode 이어 하기를 모르거나, 아직 읽는 중이에요." action={toChat} />
      </section>
    );
  if (v.kind === "unavailable")
    return (
      <section className="ccs-oc" aria-label="opencode">
        <EmptyLine sentence="이 세션은 opencode 로 이어 할 수 없어요." sub={v.reason} action={toChat} />
      </section>
    );
  const words: WordLinkProps[] = [];
  if (v.on) words.push({ label: busy ? "돌아가는 중" : "Claude Code 로 돌아가기", onClick: () => onToggle(false), disabled: busy });
  if (onToChat) words.push({ label: "대화로", onClick: onToChat });
  return (
    <section className="ccs-oc" aria-label="opencode">
      <p className="t-label ccs-oc__eyebrow">{v.vendor}</p>
      <p className="t-lead ccs-oc__lead">{v.lead}</p>
      <dl className="ccs-oc__facts">
        <Fact name="상태">{state?.on ? <OcStateWord state={state} /> : <span className="ccs-ocstate ccs-ocstate--quiet">{v.status.text}</span>}</Fact>
        <Fact name="모델">
          <code className="ccs-oc__mono">{v.model}</code>
        </Fact>
        <Fact name="쓴 돈">
          <span className="ccs-oc__num">{v.cost}</span>
        </Fact>
        {v.handoff && <Fact name="옮긴 것">{v.handoff}</Fact>}
      </dl>
      {problem && (
        <p className="t-caption ccs-oc__warn">
          <span className="t-label t-seal">확인 필요</span> {problem}
        </p>
      )}
      {state?.status === "error" && state.error && (
        <p className="t-caption ccs-oc__warn" role="alert">
          <span className="t-label t-seal">확인 필요</span> {haeyo(state.error)}
        </p>
      )}
      <p className="t-caption ccs-oc__hint">{v.hint}</p>
      <div className="ccs-oc__act">
        {!v.on && (
          <Button busy={busy} onClick={() => onToggle(true)}>
            opencode 로 이어 하기
          </Button>
        )}
        {words.length > 0 && <WordLinks items={words} />}
      </div>
    </section>
  );
}
