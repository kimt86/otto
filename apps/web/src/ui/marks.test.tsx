// ui/marks.tsx(옛 ui/ 카드·배지·탭의 「오늘호」 꼴, D2-9)의 마크업 — 작업실 세션 화면이 쓰는 이름과 동작이 그대로인지,
// 알약 배지·도는 돌이 다시 들어오지 않는지. 모양은 ui/kit.css.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge, Card, Count, Spinner, Kpi, KpiRow, nextTab, SDot, SectionTitle, STATE, StateBadge, stateLabel, Tabs } from "./marks.tsx";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("배지·상태", () => {
  it("세션 7상태(+유휴)의 이름과 색", () => {
    const want: Record<string, [string, string]> = {
      working: ["작업 중", "blue"],
      needs_attention: ["승인 대기", "amber"],
      waiting_input: ["입력 대기", "green"],
      done: ["완료", "green"],
      error: ["오류", "red"],
      ended: ["끝남", "muted"],
      unknown: ["알 수 없음", "gray"],
      idle: ["유휴", "gray"],
    };
    for (const [st, [label, tone]] of Object.entries(want)) {
      const h = html(<StateBadge state={st} />);
      expect(h, st).toContain(`tone-${tone}`);
      expect(h, st).toContain(`>${label}<`);
      expect(h, st).toContain(`st-${st}`);
      expect(stateLabel(st)).toBe(label);
    }
    expect(Object.keys(STATE)).toHaveLength(8);
    // 작업 중만 점이 깜빡인다
    expect(html(<StateBadge state="working" />)).toContain("pulse");
    expect(html(<StateBadge state="done" />)).not.toContain("pulse");
    // 모르는 상태는 알 수 없음
    expect(html(<StateBadge state="weird" />)).toContain(">알 수 없음<");
  });

  it("badge 는 tone·아이콘, count 는 0 이면 안 그림·99 넘으면 99+", () => {
    // 알약이 아니라 눈썹 글 낱말(.ui-word)
    expect(html(<Badge tone="accent" icon="sparkle">자동</Badge>)).toMatch(/class="ui-word tone-accent"><svg.*자동<\/span>$/);
    expect(html(<Badge>자동</Badge>)).not.toContain("ui-badge");
    expect(html(<Count n={0} />)).toBe("");
    expect(html(<Count n={3} label="승인 대기 3개" />)).toBe('<span class="ui-count" aria-label="승인 대기 3개" role="img">3</span>');
    expect(html(<Count n={120} />)).toContain(">99+<");
  });

  it("sdot: 이름을 주면 화면 읽기에, 아니면 꾸밈", () => {
    expect(html(<SDot state="error" label="오류" />)).toBe('<span class="ui-sdot st-error" role="img" aria-label="오류"></span>');
    expect(html(<SDot state="working" pulse />)).toBe('<span class="ui-sdot st-working pulse" aria-hidden="true"></span>');
  });
});

describe("기다림", () => {
  it("도는 돌·글자 로딩 대신 OTTO 점 thinking", () => {
    const h = html(<Spinner label="불러오는 중" />);
    expect(h).toContain('role="status"');
    expect(h).toContain('aria-label="불러오는 중"');
    expect(h).toContain('data-state="thinking"');
    expect(h).not.toContain("ui-spinner");
  });
});

describe("카드·제목·KPI", () => {
  it("카드: 머리(제목·버튼)·몸·발, 테두리 tone", () => {
    const h = html(
      <Card title="최근 작업" icon="clock" actions={<button>AI 요약</button>} foot="3분 전" tone="amber">
        본문
      </Card>,
    );
    expect(h).toContain('class="ui-card ui-card--amber"');
    expect(h).toMatch(/ui-card__title"><svg.*최근 작업<\/h3>/);
    expect(h).toContain('ui-card__actions"><button>AI 요약</button>');
    expect(h).toContain('ui-card__body">본문<');
    expect(h).toContain('ui-card__foot">3분 전<');
    expect(html(<Card>그냥</Card>)).toBe('<div class="ui-card"><div class="ui-card__body">그냥</div></div>');
  });

  it("section-title: 아이콘 + 글 + 선", () => {
    const h = html(<SectionTitle icon="bot">서브 에이전트</SectionTitle>);
    expect(h).toMatch(/<h2 class="ui-section-title__text"><svg.*서브 에이전트<\/h2><span class="ui-section-title__line" aria-hidden="true"><\/span>/);
  });

  it("KPI: href 면 링크, onClick 이면 버튼, 아니면 그냥 칸", () => {
    expect(html(<Kpi label="승인 대기" value={2} href="#/cc" tone="amber" />)).toMatch(/^<a class="ui-kpi ui-kpi--clickable" href="#\/cc">.*tone-text-amber">2</);
    expect(html(<Kpi label="작업 중" value={1} onClick={() => {}} />)).toMatch(/^<button type="button" class="ui-kpi ui-kpi--clickable"/);
    expect(html(<Kpi label="세션" value={5} sub="끝난 세션 3개" />)).toMatch(/^<div class="ui-kpi">.*ui-kpi__sub">끝난 세션 3개</);
    expect(html(<KpiRow label="요약">x</KpiRow>)).toBe('<div class="ui-kpis" role="group" aria-label="요약">x</div>');
  });
});

describe("탭·칩", () => {
  const items = [
    { id: "chat", label: "대화" },
    { id: "term", label: "터미널", n: 2 },
  ] as const;
  it("tabs: tablist/tab, 고른 것만 aria-selected·탭 순서", () => {
    const h = html(<Tabs items={items} value="term" onChange={() => {}} label="세션 화면" />);
    expect(h).toContain('role="tablist" aria-label="세션 화면"');
    expect(h).toMatch(/data-tab="chat" role="tab" aria-selected="false" tabindex="-1"/);
    expect(h).toMatch(/data-tab="term" role="tab" aria-selected="true">터미널<span class="ui-chip__n">2</);
  });
  it("filter: aria-pressed 칩", () => {
    const h = html(<Tabs mode="filter" items={items} value="chat" onChange={() => {}} label="거르기" />);
    expect(h).toContain('role="group"');
    expect(h).toContain('aria-pressed="true"');
    expect(h).not.toContain('role="tab"');
  });
  it("←/→/Home/End 로 다음 탭(끝에서 돌아감)", () => {
    const three = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }];
    expect(nextTab(three, "a", "ArrowRight")).toBe("b");
    expect(nextTab(three, "c", "ArrowRight")).toBe("a");
    expect(nextTab(three, "a", "ArrowLeft")).toBe("c");
    expect(nextTab(three, "b", "Home")).toBe("a");
    expect(nextTab(three, "b", "End")).toBe("c");
    expect(nextTab(three, "b", "Enter")).toBeNull();
  });
});
