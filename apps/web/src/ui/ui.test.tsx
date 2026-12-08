// 공용 부품(리디자인 S1)의 실제 마크업과 동작.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Badge, Count, SDot, STATE, StateBadge, stateLabel } from "./badge.tsx";
import { Button, LinkButton } from "./button.tsx";
import { Card, Kpi, KpiRow, SectionTitle } from "./card.tsx";
import { Icon, ICON_NAMES } from "./icon.tsx";
import { Banner, Callout, Empty, Skeleton } from "./notice.tsx";
import { Sheet, SheetItem } from "./sheet.tsx";
import { nextTab, Tabs } from "./tabs.tsx";
import { applyTheme, readTheme, setTheme, themeColors } from "./theme.ts";
import { TOAST_MAX, ToastList, ToastStore } from "./toast.tsx";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("아이콘", () => {
  it("설계서 §4.4 이름이 모두 있고, 각각 그림이 있다", () => {
    const need = [
      "sessions", "approvals", "chat", "hosts", "gear", "plus", "up", "stop", "x", "logout", "sun", "moon", "monitor", "bell", "bellOff",
      "alert", "check", "checkCircle", "xCircle", "info", "branch", "folder", "clock", "search", "settings", "trash", "refresh", "back",
      "copy", "code", "question", "shield", "chevronRight", "chevronDown", "file", "filePlus", "fileAppend", "lock", "eye", "eyeOff",
      "sparkle", "megaphone", "terminal", "key", "link", "user", "download", "install", "pencil", "more", "power", "bot", "undo",
      "google", "mail", "external", "ban", "paperclip", "image", "upload",
    ];
    for (const n of need) expect(ICON_NAMES, n).toContain(n);
    for (const n of ICON_NAMES) expect(html(<Icon name={n} />), n).toMatch(/<svg[^>]*>.+<\/svg>/);
  });

  it("24×24 선 아이콘, stroke 1.8, currentColor, 화면 읽기에서 숨김. 모르는 이름은 빈 그림", () => {
    const h = html(<Icon name="check" size={15} />);
    expect(h).toContain('viewBox="0 0 24 24"');
    expect(h).toContain('stroke-width="1.8"');
    expect(h).toContain('stroke="currentColor"');
    expect(h).toContain('aria-hidden="true"');
    expect(h).toContain('width="15"');
    expect(html(<Icon name="없는이름" />)).toMatch(/<svg[^>]*><\/svg>/);
  });
});

describe("버튼", () => {
  it("변형·크기 클래스, 글자 있는 버튼", () => {
    const h = html(
      <Button variant="primary" size="lg" icon="plus">
        새 세션
      </Button>,
    );
    expect(h).toContain('class="ui-btn ui-btn--primary ui-btn--lg"');
    expect(h).toContain('type="button"');
    expect(h).toContain('ui-btn__label">새 세션<');
    expect(h).not.toContain("aria-label");
  });

  it("글자가 없으면 정사각형 아이콘 버튼, title 이 aria-label", () => {
    const h = html(<Button icon="more" variant="ghost" title="더보기" />);
    expect(h).toContain("ui-btn--icon");
    expect(h).toContain('aria-label="더보기"');
    expect(h).toContain('title="더보기"');
  });

  it("busy: 누를 수 없고 aria-busy, 가운데 돌이", () => {
    const h = html(<Button busy>저장</Button>);
    expect(h).toContain("disabled");
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain("ui-btn--busy");
    expect(h).toContain("ui-spinner");
  });

  it("링크 모양 버튼은 a", () => {
    expect(html(<LinkButton href="#/cc" variant="secondary" size="sm">열기</LinkButton>)).toMatch(/^<a href="#\/cc" class="ui-btn ui-btn--secondary ui-btn--sm"/);
  });
});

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
    expect(html(<Badge tone="accent" icon="sparkle">자동</Badge>)).toMatch(/class="ui-badge tone-accent"><svg.*자동<\/span>$/);
    expect(html(<Count n={0} />)).toBe("");
    expect(html(<Count n={3} label="승인 대기 3개" />)).toBe('<span class="ui-count" aria-label="승인 대기 3개" role="img">3</span>');
    expect(html(<Count n={120} />)).toContain(">99+<");
  });

  it("sdot: 이름을 주면 화면 읽기에, 아니면 꾸밈", () => {
    expect(html(<SDot state="error" label="오류" />)).toBe('<span class="ui-sdot st-error" role="img" aria-label="오류"></span>');
    expect(html(<SDot state="working" pulse />)).toBe('<span class="ui-sdot st-working pulse" aria-hidden="true"></span>');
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

describe("배너·callout·빈 상태·skeleton", () => {
  it("배너: 빨강은 alert, 나머지는 status. 버튼 자리", () => {
    expect(html(<Banner tone="red">오류</Banner>)).toContain('role="alert"');
    const h = html(<Banner tone="amber" action={<button>승인함 열기</button>}>승인 대기 2건</Banner>);
    expect(h).toContain('class="ui-banner tone-amber" role="status"');
    expect(h).toContain('ui-banner__action"><button>승인함 열기</button>');
  });

  it("callout·빈 상태", () => {
    expect(html(<Callout tone="amber">주의</Callout>)).toContain('class="ui-callout tone-amber"');
    const e = html(<Empty icon="sessions" title="세션이 없습니다" actions={<button>새 세션</button>}>새 세션을 띄워 보세요.</Empty>);
    expect(e).toContain('ui-empty__title">세션이 없습니다<');
    expect(e).toContain('ui-empty__text">새 세션을 띄워 보세요.<');
    expect(e).toContain('ui-empty__actions"><button>새 세션</button>');
  });

  it("skeleton: 높이는 React style(CSSOM), 여러 줄이면 마지막 줄이 짧다, 화면 읽기에 '불러오는 중'", () => {
    expect(html(<Skeleton height={168} />)).toBe('<span class="ui-skeleton" role="status" aria-label="불러오는 중" style="height:168px"></span>');
    const l = html(<Skeleton lines={3} height={14} />);
    expect(l.match(/class="ui-skeleton"/g)).toHaveLength(3);
    expect(l).toContain("width:62%");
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

describe("시트", () => {
  it("닫혀 있으면 dialog 껍데기만, 열리면 제목·닫기·몸·(폰) 닫기 버튼", () => {
    expect(html(<Sheet open={false} onClose={() => {}} title="세션">몸</Sheet>)).toMatch(/^<dialog class="ui-sheet ui-sheet--md" aria-labelledby="[^"]+"><\/dialog>$/);
    const h = html(
      <Sheet open onClose={() => {}} title="세션 관리" subtitle="mbp">
        <SheetItem icon="pencil" label="이름 바꾸기" onClick={() => {}} />
        <SheetItem icon="power" label="세션 닫기" hint="작업 중이면 못 닫음" danger disabled onClick={() => {}} />
      </Sheet>,
    );
    expect(h).toMatch(/ui-sheet__title" id="[^"]+">세션 관리</);
    expect(h).toContain('ui-sheet__sub">mbp<');
    expect(h).toContain('aria-label="닫기"');
    expect(h).toContain("ui-sheet__close");
    expect(h).toContain('class="ui-sheet-item ui-sheet-item--danger" disabled="" title="작업 중이면 못 닫음"');
    // 발을 주면 그 발(폰 닫기 버튼 대신)
    expect(html(<Sheet open onClose={() => {}} title="t" footer={<button>저장</button>}>x</Sheet>)).toContain('ui-sheet__foot"><button>저장</button>');
  });
});

describe("토스트", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("기본 6초 뒤 사라짐(사라지는 움직임 0.25초), timeout 0 은 남음", () => {
    const s = new ToastStore();
    s.show("저장했습니다", { tone: "success" });
    s.show("오래 남는 것", { timeout: 0 });
    expect(s.snapshot().map((t) => t.title)).toEqual(["저장했습니다", "오래 남는 것"]);
    vi.advanceTimersByTime(6000);
    expect(s.snapshot()[0]!.leaving).toBe(true);
    vi.advanceTimersByTime(250);
    expect(s.snapshot().map((t) => t.title)).toEqual(["오래 남는 것"]);
    vi.advanceTimersByTime(60_000);
    expect(s.snapshot()).toHaveLength(1);
  });

  it("한꺼번에 4개까지(오래된 것부터 지움), 같은 key 는 새 것으로 바꿈", () => {
    const s = new ToastStore();
    for (let i = 1; i <= 6; i++) s.show(`t${i}`);
    expect(TOAST_MAX).toBe(4);
    expect(s.snapshot().map((t) => t.title)).toEqual(["t3", "t4", "t5", "t6"]);
    s.show("세션 A 끝남", { key: "cc:A" });
    s.show("세션 A 오류", { key: "cc:A" });
    expect(s.snapshot().filter((t) => t.key === "cc:A").map((t) => t.title)).toEqual(["세션 A 오류"]);
  });

  it("마크업: tone 아이콘·본문·동작 버튼·닫기, 누를 수 있는 글", () => {
    const h = renderToStaticMarkup(
      <ToastList
        onDismiss={() => {}}
        items={[
          { id: 1, title: "보냈습니다", body: "세션에 지시를 보냈습니다", tone: "success", leaving: false, action: { label: "취소", onClick: () => {} } },
          { id: 2, title: "오류", tone: "error", leaving: false, onClick: () => {} },
        ]}
      />,
    );
    expect(h).toContain('class="ui-toasts" aria-live="polite"');
    expect(h).toContain('ui-toast__body">세션에 지시를 보냈습니다<');
    expect(h).toMatch(/ui-toast__action"><span class="ui-btn__in"><span class="ui-btn__label">취소</);
    expect(h).toContain('aria-label="닫기"');
    expect(h).toContain('class="ui-toast tone-error" role="alert"');
    expect(h).toContain("ui-toast__text--click");
  });

  it("동작 버튼·닫기는 닫고 실행", () => {
    const s = new ToastStore();
    const undo = vi.fn();
    const id = s.show("보냈습니다", { action: { label: "취소", onClick: undo } });
    s.snapshot()[0]!.action!.onClick();
    s.dismiss(id);
    expect(undo).toHaveBeenCalledOnce();
    expect(s.snapshot()[0]!.leaving).toBe(true);
  });
});

describe("테마", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const fakeDoc = () => {
    const attrs = new Map<string, string>();
    const metas = [
      { media: "(prefers-color-scheme: light)", content: "" },
      { media: "(prefers-color-scheme: dark)", content: "" },
    ];
    const doc = {
      documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) },
      querySelectorAll: () => metas,
    } as unknown as Document;
    return { doc, attrs, metas };
  };

  it("고른 값 저장·읽기, 시스템이면 지움. 저장소가 막혀도 시스템으로", () => {
    expect(readTheme()).toBe("system");
    vi.stubGlobal("document", fakeDoc().doc);
    setTheme("dark");
    expect(store.get("otto.theme")).toBe("dark");
    expect(readTheme()).toBe("dark");
    setTheme("system");
    expect(store.has("otto.theme")).toBe(false);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readTheme()).toBe("system");
  });

  it("data-theme 과 theme-color meta 두 개를 맞춘다", () => {
    const { doc, attrs, metas } = fakeDoc();
    applyTheme("dark", doc);
    expect(attrs.get("data-theme")).toBe("dark");
    expect(metas.map((m) => m.content)).toEqual(["#2a2a2a", "#2a2a2a"]);
    applyTheme("system", doc);
    expect(attrs.has("data-theme")).toBe(false);
    expect(metas.map((m) => m.content)).toEqual(["#ebebeb", "#2a2a2a"]);
    expect(themeColors("light")).toEqual({ light: "#ebebeb", dark: "#ebebeb" });
  });
});
