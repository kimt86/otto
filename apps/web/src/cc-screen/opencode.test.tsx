// opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md 「웹」 · 기준.md O1~O8) — core 는 따로 만들어지므로
// 계약 모양(OcState)의 가짜 응답으로 잰다: 켜기 전 화면 그대로(O8) · 켜면 띠·대화·도구 줄·handoff 접힘 · status 별 글 · 비용 · error 까닭 · 단추 → POST.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ConflictError, NotFoundError, type OcMessage, type OcState } from "../api.ts";
import { PromptComposer } from "./composer.tsx";
import { readFileSync } from "node:fs";
import { OcTab } from "./oc-tab.tsx";
import { haeyo, OcBand, OcMessageView, ocToggleHint, OcTranscript, toggleOpencode } from "./opencode.tsx";
import { handoffLine, OC_TEXT_ONLY, ocActive, ocCostText, ocLastTurn, ocModelShort, ocSentWatch, ocStatusView, ocTag, ocToggleShown, ocVendor } from "./opencode-model.ts";
import { SessionHeader } from "./session-header.tsx";
import { MoreMenu } from "./session-sheets.tsx";
import { SessionView } from "./session-view.tsx";
import { ses } from "./test-fixtures.ts";

const MODEL = "openrouter/deepseek/deepseek-v4.1-flash";
const NOW = Date.parse("2026-11-04T05:00:00Z");
const at = (m: number) => new Date(NOW - (60 - m) * 60_000).toISOString();

const oc = (o: Partial<OcState> = {}): OcState => ({
  available: true,
  on: false,
  model: MODEL,
  ocSessionId: null,
  status: "off",
  cost: 0,
  messages: [],
  ...o,
});

const MESSAGES: OcMessage[] = [
  { id: "h1", role: "handoff", at: at(1), text: "[이전 Claude Code 대화 — 마지막 압축 뒤]\n사용자: 시험 고쳐 줘\nClaude: 고쳤습니다" },
  { id: "u1", role: "user", at: at(2), text: "git 상태 보고 남은 일 정리해 줘" },
  {
    id: "a1",
    role: "assistant",
    at: at(3),
    text: "남은 일은 **두 가지**입니다.",
    tools: [
      { name: "read", line: "~/Projects/momo/CURRENT.md", status: "completed" },
      { name: "shell", line: "git status --short", status: "error" },
      { name: "shell", line: "pnpm -r test", status: "running" },
    ],
    cost: 0.0021,
    done: true,
  },
];
const ON = oc({ on: true, status: "ready", ocSessionId: "ses_1", cost: 0.0123, handoff: { turns: 12, chars: 4321, at: at(1) }, messages: MESSAGES });

/** 요소 나무에서 button 을 모두 찾는다(Button 은 훅 없는 부품이라 함수로 불러 펼친다) */
function buttons(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const el = node as ReactElement<{ children?: ReactNode; onClick?: () => void }>;
  if (typeof el.type === "function") return buttons((el.type as (p: unknown) => ReactNode)(el.props));
  return [...(el.type === "button" ? [el as ReactElement<Record<string, unknown>>] : []), ...buttons(el.props.children)];
}

describe("모양 글(순수 함수)", () => {
  it("표지·모델 짧은 이름: 「opencode · DeepSeek」 · deepseek-v4.1-flash, 모르는 곳은 첫 글자 대문자", () => {
    expect(ocTag(MODEL)).toBe("opencode · DeepSeek");
    expect(ocModelShort(MODEL)).toBe("deepseek-v4.1-flash");
    expect(ocVendor("openrouter/qwen/qwen3-coder")).toBe("Qwen");
    expect(ocVendor("openrouter/foo/bar-1")).toBe("Foo");
    expect(ocVendor("anthropic/claude-x")).toBe("Anthropic");
  });

  it("누적 비용: 0 → $0, 1달러 밑 넷째 자리, 위 둘째 자리", () => {
    expect(ocCostText(0)).toBe("$0");
    expect(ocCostText(0.0123)).toBe("$0.0123");
    expect(ocCostText(0.00049)).toBe("$0.0005");
    expect(ocCostText(1.234)).toBe("$1.23");
    expect(ocCostText(Number.NaN)).toBe("$0");
  });

  it("status 별 글: 일하는 중 · 권한 기다림 · 오류 · 끝남, 옮기기 전 ready 는 「첫 명령을 기다림」", () => {
    expect(ocStatusView(oc({ status: "busy", ocSessionId: "s" })).text).toBe("일하는 중");
    expect(ocStatusView(oc({ status: "permission", ocSessionId: "s" })).text).toBe("권한 기다림");
    expect(ocStatusView(oc({ status: "error", ocSessionId: "s" })).text).toBe("오류");
    expect(ocStatusView(ON).text).toBe("끝남");
    expect(ocStatusView(oc({ on: true, status: "ready" })).text).toBe("첫 명령을 기다림");
  });

  it("handoff 한 줄 · 켰나 · 단추를 보이나(available 이거나 이미 켰을 때만)", () => {
    expect(handoffLine({ turns: 12, chars: 10, at: at(1) })).toBe("Claude Code 대화 12칸을 옮김");
    expect(ocActive(null)).toBe(false);
    expect(ocActive(oc())).toBe(false);
    expect(ocActive(ON)).toBe(true);
    expect(ocToggleShown(null)).toBe(false);
    expect(ocToggleShown(oc({ available: false, reason: "이 맥의 세션이 아닙니다" }))).toBe(false);
    expect(ocToggleShown(oc())).toBe(true);
    expect(ocToggleShown(oc({ available: false, on: true }))).toBe(true);
  });
});

describe("켜기 전: 지금 화면 그대로(O8)", () => {
  it("세션 화면(상태를 받기 전·옛 core): opencode 띠·단추 없음, 입력창 첨부·머리 「중단」 그대로", () => {
    const html = renderToStaticMarkup(
      <SessionView
        host="mbp"
        sessionId="a"
        refreshKey={0}
        layout="wide"
        back={false}
        showHost={false}
        sessions={[ses("a", "working")]}
        loaded
        pendingBySession={new Map()}
        onBack={() => {}}
        onPopOutShell={() => {}}
        onReload={() => {}}
        onError={() => {}}
      />,
    );
    expect(html).not.toContain("ccs-ocband");
    expect(html).not.toContain("ccs-octoggle");
    // 옆 칸 「opencode」 탭 이름(OTTO U41)만 있다 — 띠·단추·안내 글은 없다
    expect(html.replace(/<button[^>]*role="tab"[^>]*>(?:<svg[^]*?<\/svg>)?opencode<\/button>/, "")).not.toMatch(/opencode/i);
    expect(html).toContain('aria-label="중단"');
    expect(html).toContain('aria-label="첨부 (사진 4장, 파일 3개, 파일 하나 25MB)"');
    expect(html).toContain('placeholder="다음 지시 쌓아 두기"');
  });

  it("머리에는 opencode 단추가 없다(2026-11-12 — ⋯ 메뉴로), opencode 모드에선 「중단」을 숨긴다", () => {
    const props = {
      session: ses("a", "working"),
      now: NOW,
      layout: "wide" as const,
      back: false,
      showHost: false,
      sendable: true,
      infoOpen: false,
      onBack: () => {},
      onInfo: () => {},
      onInterrupt: () => {},
      onMore: () => {},
    };
    const plain = renderToStaticMarkup(<SessionHeader {...props} />);
    expect(renderToStaticMarkup(<SessionHeader {...props} hideStop={false} />)).toBe(plain);
    expect(plain).toContain('aria-label="중단"');
    expect(plain).not.toMatch(/opencode/i);
    // 켰을 때는 「중단」을 숨긴다(멈추기는 띠에)
    expect(renderToStaticMarkup(<SessionHeader {...props} hideStop />)).not.toContain('aria-label="중단"');
  });

  it("⋯ 메뉴: oc 가 없으면 줄도 없다, 있으면 「opencode 로 이어 하기」·켰으면 「Claude Code 로 돌아가기」(설명 한 줄)", () => {
    const menu = (o: Partial<Parameters<typeof MoreMenu>[0]> = {}) => renderToStaticMarkup(<MoreMenu s={ses("a", "working")} canManage onPick={() => {}} onClose={() => {}} {...o} />);
    expect(menu()).not.toMatch(/opencode/i);
    const off = menu({ oc: { on: false, hint: ocToggleHint(oc()), busy: false, onToggle: () => {} } });
    expect(off).toContain('ccs-mline__label t-body-strong">opencode 로 이어 하기<');
    expect(off).toContain("opencode · DeepSeek — 첫 명령 때 이 세션 대화를 opencode 로 옮겨 이어 해요");
    const on = menu({ oc: { on: true, hint: ocToggleHint(ON), busy: false, onToggle: () => {} } });
    expect(on).toContain('ccs-mline__label t-body-strong">Claude Code 로 돌아가기<');
    expect(on).toContain("원래 Claude Code 세션으로 명령을 보내요");
  });

  it("입력창(oc 없음)은 첨부 단추 그대로, 줄 밖 설명문(끌어다 놓기·Enter 안내)은 없다", () => {
    const html = renderToStaticMarkup(<PromptComposer s={ses("a", "done")} onSent={() => {}} onError={() => {}} />);
    expect(html).not.toContain("ccs-composer__hint-att");
    for (const no of ["끌어다 놓거나", "Enter", "Shift", "ui-kbd"]) expect(html).not.toContain(no);
    expect(html).toContain('type="file"');
    expect(html).not.toContain("opencode");
  });
});

describe("켰을 때: 띠(상자 없는 두 줄)", () => {
  const band = (s: OcState, o: { showCc?: boolean; problem?: string } = {}) =>
    renderToStaticMarkup(<OcBand state={s} problem={o.problem ?? null} showCc={o.showCc ?? false} stopping={false} onShowCc={() => {}} onStop={() => {}} />);

  it("표지 · 모델 · 상태 · 누적 $ · 옮긴 칸 수 · 낱말 「Claude Code 기록」 — 낡은 알약·배너·아이콘 없음", () => {
    const html = band(ON);
    expect(html).toContain("opencode · DeepSeek");
    expect(html).toContain(">deepseek-v4.1-flash<");
    expect(html).toContain("끝남");
    expect(html).toContain("누적 $0.0123");
    expect(html).toContain("옮긴 칸 12");
    expect(html).toContain("Claude Code 기록");
    expect(html).toContain("d-word");
    expect(html).not.toContain("멈추기");
    expect(html).not.toContain('role="alert"');
    for (const no of ["ui-banner", "ui-btn", "<svg", "ccs-ocband__tools"]) expect(html).not.toContain(no);
  });

  it("일하는 중이면 숨쉬는 점 + 「멈추기」, 허락 기다림 글, 기록 보기 중이면 「opencode 대화」와 안내", () => {
    const busy = band(oc({ on: true, status: "busy", ocSessionId: "s" }));
    expect(busy).toMatch(/ccs-ocstate__pulse[\s\S]*일하는 중[\s\S]*멈추기/);
    expect(band(oc({ on: true, status: "permission", ocSessionId: "s" }))).toContain("허락 기다림");
    const cc = band(ON, { showCc: true });
    expect(cc).toContain("opencode 대화");
    expect(cc).toContain("원래 Claude Code 세션 기록이에요");
  });

  it("error 면 인주 「확인 필요」 caption 한 줄(해요체로), 못 쓰게 된 세션은 reason", () => {
    const err = band(oc({ on: true, status: "error", ocSessionId: "s", error: "opencode 서버에 닿지 않습니다(127.0.0.1:4096)" }));
    expect(err).toContain("오류");
    expect(err).toMatch(/role="alert"[\s\S]*확인 필요[\s\S]*opencode 서버에 닿지 않아요\(127\.0\.0\.1:4096\)/);
    expect(band(oc({ on: true, status: "ready", available: false, reason: "이 맥의 세션이 아닙니다" }))).toContain("이 맥의 세션이 아니에요");
    expect(band(ON, { problem: "opencode 상태를 읽지 못했어요 — x" })).toContain("opencode 상태를 읽지 못했어요");
  });

  it("「멈추기」·「기록」 낱말은 onStop·onShowCc(뒤집은 값)", () => {
    const onStop = vi.fn();
    const onShowCc = vi.fn();
    const bs = buttons(OcBand({ state: oc({ on: true, status: "busy", ocSessionId: "s" }), showCc: false, stopping: false, onShowCc, onStop }));
    (bs.find((b) => String(b.props["aria-label"] ?? "").startsWith("멈추기"))!.props.onClick as () => void)();
    (bs.find((b) => String(b.props["aria-label"] ?? "").includes("Claude Code 기록"))!.props.onClick as () => void)();
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onShowCc).toHaveBeenCalledWith(true);
  });
});

describe("켰을 때: opencode 대화(세션 대화와 같은 조판)", () => {
  const log = (s: OcState) => renderToStaticMarkup(<OcTranscript state={s} now={NOW} stickSignal={0} />);

  it("옮긴 것은 도구 줄처럼 접힌 한 줄, 내 말은 --paper-sunk 칩(.ccs-me), 답은 맨 글(.ccs-cc), 도구는 묶음 한 줄 — 말풍선·얼굴 없음", () => {
    const html = log(ON);
    expect(html).toMatch(/<details class="ccs-tl ccs-ochandoff">[\s\S]*옮긴 것[\s\S]*Claude Code 대화 12칸을 옮김[\s\S]*4,321자/);
    expect(html).not.toMatch(/<details class="ccs-tl ccs-ochandoff" open/);
    expect(html).toContain("사용자: 시험 고쳐 줘");
    const order = ["Claude Code 대화 12칸을 옮김", "git 상태 보고 남은 일 정리해 줘", "~/Projects/momo/CURRENT.md", "git status --short", "pnpm -r test", "두 가지"].map((t) => html.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('class="ccs-me__chip"');
    expect(html).toContain('class="ccs-cc ccs-cc--oc"');
    expect(html).toContain("<strong>두 가지</strong>");
    for (const no of ["ccs-req__bubble", "ccs-reply", "ccs-avatar", "ccs-tools", "ccs-toolrow", "<svg"]) expect(html).not.toContain(no);
    // 도구 묶음: 「도구 3  read · shell」 + 도는 중·실패
    expect(html).toMatch(/ccs-tl__name">도구 3<\/span><span class="ccs-tl__sum">read · shell</);
    expect(html.match(/class="ccs-tl ccs-octool"/g)).toHaveLength(3);
    expect(html).toContain("도는 중");
    expect(html).toContain("실패");
    // 끝난 답의 비용(시각 · 비용 caption)
    expect(html).toContain("$0.0021");
    expect(html).not.toContain("ccs-octail");
  });

  it("내 말 하나와 그 뒤 답이 한 차례(.ccs-turn)로 묶인다", () => {
    const html = log(ON);
    expect(html.match(/class="ccs-turn"/g)).toHaveLength(2);
  });

  it("끝의 기다림 줄: 일하는 중 · 허락 기다림(해요체)", () => {
    expect(log({ ...ON, status: "busy" })).toContain("opencode 가 일하는 중이에요");
    expect(log({ ...ON, status: "permission" })).toContain("허락을 기다려요 · 아래 지면에서 허락하거나 거절해 주세요");
  });

  it("아직 대화가 없으면 EmptyLine 한 문장 + 옮기기 안내", () => {
    const html = log(oc({ on: true, status: "ready" }));
    expect(html).toContain("d-empty");
    expect(html).toContain("첫 명령을 보내면 opencode 가 이어 받아요.");
    expect(html).toContain("이 세션의 Claude Code 대화(마지막 압축 뒤)를 옮겨 넘기고");
  });

  it("안 끝난 답은 비용을 안 보이고, 글이 없는 도구 하나도 한 줄로 그린다", () => {
    const html = renderToStaticMarkup(<OcMessageView m={{ id: "a2", role: "assistant", at: at(5), text: "", tools: [{ name: "edit", line: "src/a.ts", status: "running" }], cost: 0.01 }} state={ON} now={NOW} />);
    expect(html).toContain("src/a.ts");
    expect(html).toContain('ccs-tl__name">edit<');
    expect(html).not.toContain("$0.0100");
  });
});

describe("말투·모양 규칙", () => {
  it("haeyo: core·opencode 의 「~습니다」 까닭 글을 해요체로", () => {
    expect(haeyo("이 맥의 세션이 아닙니다")).toBe("이 맥의 세션이 아니에요");
    expect(haeyo("opencode 기능이 꺼져 있습니다(OTTO_OPENCODE_URL=off)")).toBe("opencode 기능이 꺼져 있어요(OTTO_OPENCODE_URL=off)");
    expect(haeyo("opencode 서버에 닿지 않습니다")).toBe("opencode 서버에 닿지 않아요");
    expect(haeyo("OpenRouter 키를 거절했습니다")).toBe("OpenRouter 키를 거절했어요");
    expect(haeyo("확인이 필요합니다")).toBe("확인이 필요해요");
  });

  it("opencode 화면 글(tsx 의 따옴표 글)에 「~습니다」 말투가 없다", () => {
    for (const f of ["opencode.tsx", "oc-tab.tsx"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "").replace(/\[\/[^\]]*\]/g, "");
      const lits = src.match(/"[^"\n]*"|`[^`]*`|>[^<>{}\n]+</g) ?? [];
      expect(lits.filter((l) => /[습읍]니다|입니다|됩니다/.test(l)), f).toEqual([]);
    }
  });

  it("opencode.css 는 토큰만 쓰고 모모에서 온 말풍선·칩·띠 상자 규칙이 없다", () => {
    const css = readFileSync(new URL("./opencode.css", import.meta.url), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\d+ms\b|cubic-bezier/);
    for (const no of ["ccs-avatar", "ccs-req", "ccs-bubble", "ccs-tools", "ccs-toolrow", "ccs-octoggle", "seal-wash", "dashed", "border-radius: var(--r-1)", "--h-ctl"]) expect(css).not.toContain(no);
  });
});

describe("opencode 보기(옆 판·폰 보기)", () => {
  const tab = (st: OcState | null, o: { toChat?: boolean; busy?: boolean } = {}) =>
    renderToStaticMarkup(<OcTab state={st} problem={null} busy={o.busy ?? false} onToggle={() => {}} onToChat={o.toChat ? () => {} : undefined} />);

  it("못 쓰면 EmptyLine: 명조 한 문장 + 해요체 까닭 + 낱말 「대화로」, 지면은 .ccs-oc(좌우 --gutter)", () => {
    const html = tab(oc({ available: false, reason: "이 맥의 세션이 아닙니다" }), { toChat: true });
    expect(html).toMatch(/^<section class="ccs-oc"/);
    expect(html).toContain('class="d-empty"');
    expect(html).toContain('t-lead d-empty__sentence">이 세션은 opencode 로 이어 할 수 없어요.<');
    expect(html).toContain("이 맥의 세션이 아니에요.");
    expect(html).toMatch(/d-word[^>]*><span class="d-word__text">대화로</);
    expect(html).not.toMatch(/습니다/);
    for (const no of ["ui-empty", "ui-card", "ui-badge", "<svg"]) expect(html).not.toContain(no);
  });

  it("상태가 없으면 같은 꼴, 넓은 화면(onToChat 없음)은 「대화로」를 두지 않는다", () => {
    const html = tab(null);
    expect(html).toContain("opencode 상태를 아직 받지 못했어요.");
    expect(html).not.toContain("대화로");
  });

  it("꺼져 있으면 명조 한 문장 + 괘선 줄(상태·모델·쓴 돈) + 주 단추 「opencode 로 이어 하기」", () => {
    const html = tab(oc());
    expect(html).toContain("지금은 Claude Code 가 이 세션을 맡고 있어요.");
    expect(html).toMatch(/상태[\s\S]*꺼짐 — Claude Code 로 보내요[\s\S]*모델[\s\S]*deepseek-v4\.1-flash[\s\S]*쓴 돈[\s\S]*\$0/);
    expect(html).toMatch(/class="d-button"[^>]*><span>opencode 로 이어 하기</);
    expect(html).not.toContain("Claude Code 로 돌아가기");
  });

  it("켜져 있으면 옮긴 것 줄 + 낱말 「Claude Code 로 돌아가기 · 대화로」, 오류는 인주 「확인 필요」 한 줄", () => {
    const html = tab({ ...ON, status: "error", error: "OpenRouter 키를 거절했습니다" }, { toChat: true });
    expect(html).toContain("opencode 가 멈췄어요.");
    expect(html).toContain("Claude Code 대화 12칸을 옮김 · 4,321자");
    expect(html).toMatch(/Claude Code 로 돌아가기[\s\S]*대화로/);
    expect(html).not.toContain("d-button");
    expect(html).toMatch(/role="alert"[\s\S]*확인 필요[\s\S]*OpenRouter 키를 거절했어요/);
  });

  it("단추·낱말은 onToggle(뒤집은 값)", () => {
    const onToggle = vi.fn();
    const off = buttons(OcTab({ state: oc(), problem: null, busy: false, onToggle }));
    (off[0]!.props.onClick as () => void)();
    const on = buttons(OcTab({ state: ON, problem: null, busy: false, onToggle }));
    (on[0]!.props.onClick as () => void)();
    expect(onToggle.mock.calls).toEqual([[true], [false]]);
  });
});

describe("켰을 때: 입력창은 글만", () => {
  const render = (busy: boolean) => renderToStaticMarkup(<PromptComposer s={ses("a", "done")} oc={{ busy }} onSent={() => {}} onError={() => {}} />);
  it("첨부 단추·파일 칸 없음, 안내 「글만」, 자리 표시 글, 일하는 중이면 중지", () => {
    const html = render(false);
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("첨부 (사진 4장");
    expect(html).toContain("opencode — 글만 보내요");
    expect(html).toContain('placeholder="opencode 에 지시하기"');
    expect(html).not.toContain("중지 — 지금 하는 일을 멈춥니다");
    const busy = render(true);
    expect(busy).toContain('placeholder="opencode 가 일하는 중"');
    expect(busy).toContain('aria-label="중지 — 지금 하는 일을 멈춥니다"');
  });
  it("파일을 붙일 때 까닭은 core 409 글과 같다", () => {
    expect(OC_TEXT_ONLY).toBe("opencode 모드에서는 글만 보냅니다");
  });
});

describe("단추 → POST(계약: GET·POST /api/cc/sessions/:host/:sessionId/opencode)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (status: number, body: unknown) => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", f);
    return f;
  };

  it("「opencode 로 이어 하기」는 POST {on:true}, 받은 상태로 바꾼다", async () => {
    const f = stub(200, { ...oc(), on: true, status: "ready" });
    const apply = vi.fn();
    const done: Promise<void>[] = [];
    done.push(toggleOpencode("mbp", "s 1", true, apply, () => {}));
    await Promise.all(done);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("/api/cc/sessions/mbp/s%201/opencode");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ on: true });
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ on: true, status: "ready" }));
  });

  it("「Claude Code 로 돌아가기」는 POST {on:false}", async () => {
    const f = stub(200, { ...ON, on: false, status: "off" });
    const apply = vi.fn();
    const done: Promise<void>[] = [];
    done.push(toggleOpencode("mbp", "a", false, apply, () => {}));
    await Promise.all(done);
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({ on: false });
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ on: false }));
  });

  it("켜기 실패(409)는 상태를 바꾸지 않는다", async () => {
    stub(409, { ok: false, message: "opencode 설정이 꺼져 있습니다" });
    const apply = vi.fn();
    await toggleOpencode("mbp", "a", true, apply, () => {});
    expect(apply).not.toHaveBeenCalled();
  });

  it("GET 은 상태를, 옛 core 는 404(NotFoundError — 단추를 숨김)", async () => {
    const f = stub(200, ON);
    expect(await api.ccOpencode("mbp", "a")).toEqual(ON);
    expect(f.mock.calls[0]![0]).toBe("/api/cc/sessions/mbp/a/opencode");
    stub(404, { error: "not_found" });
    await expect(api.ccOpencode("mbp", "a")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("명령 실패(409 {ok:false, message})는 까닭 한 줄로(입력창이 글을 남기는 지금 길)", async () => {
    stub(409, { ok: false, message: "opencode 서버에 닿지 않습니다" });
    const e = await api.ccPrompt("mbp", "a", "남은 일 정리").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConflictError);
    expect((e as Error).message).toBe("opencode 서버에 닿지 않습니다");
  });
});

describe("실패한 명령의 글 되돌리기(O6 — 키 없음·키 거절은 opencode 가 받은 뒤 실패를 알림)", () => {
  const u = (id: string): OcMessage => ({ id, role: "user", at: "2026-11-04T10:00:00Z", text: id });
  const a = (id: string, done: boolean): OcMessage => ({ id, role: "assistant", at: "2026-11-04T10:00:01Z", text: "답", done });
  it("ocLastTurn: 마지막 내 명령 id 와 그 뒤 끝난 답", () => {
    expect(ocLastTurn([])).toEqual({ lastUserId: null, answered: false });
    expect(ocLastTurn([u("u1"), a("a1", true), u("u2")])).toEqual({ lastUserId: "u2", answered: false });
    expect(ocLastTurn([u("u1"), a("a1", false)])).toEqual({ lastUserId: "u1", answered: false });
    expect(ocLastTurn([u("u1"), a("a1", true)])).toEqual({ lastUserId: "u1", answered: true });
  });
  it("ocSentWatch: 보낸 명령이 들어오기 전엔 옛 오류를 보지 않고, 들어온 뒤 실패면 restore, 답을 끝까지 받으면 clear", () => {
    const sent = { before: "u1" };
    expect(ocSentWatch(sent, { busy: false, failed: "옛 오류", lastUserId: "u1" })).toBe("wait");
    expect(ocSentWatch(sent, { busy: true, failed: null, lastUserId: "u2", answered: false })).toBe("wait");
    expect(ocSentWatch(sent, { busy: false, failed: null, lastUserId: "u2", answered: false })).toBe("wait");
    expect(ocSentWatch(sent, { busy: false, failed: "OpenRouter 키를 거절했습니다", lastUserId: "u2" })).toBe("restore");
    expect(ocSentWatch(sent, { busy: false, failed: null, lastUserId: "u2", answered: true })).toBe("clear");
    expect(ocSentWatch({ before: null }, { busy: false, failed: "키 없음", lastUserId: "u1" })).toBe("restore");
  });
});
