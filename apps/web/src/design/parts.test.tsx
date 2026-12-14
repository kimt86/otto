// 디자인 부품(docs/design.md §3)의 마크업·접근성과 손동작·스프링 계산.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { galleryAllowed } from "./gallery-gate.ts";
import {
  atRest,
  Button,
  Chapter,
  clampRubber,
  DotRow,
  EmptyLine,
  Field,
  GrainDot,
  grainVar,
  Icon,
  ICON_SET,
  Lead,
  LensRail,
  lockAxis,
  Masthead,
  nextItem,
  railScrollTo,
  Numeral,
  OttoDot,
  Page,
  pickDetent,
  Progress,
  Receipt,
  Row,
  rubberBand,
  Scale,
  scaleIndexAt,
  shouldCommit,
  SlotLine,
  Spark,
  splitFirstSentence,
  Stage,
  stepSpring,
  SwipeRow,
  VelocityTracker,
  WordLink,
  WordLinks,
  Wordmark,
} from "./index.ts";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const css = readFileSync(join(import.meta.dirname, "parts.css"), "utf8");

describe("지면 뼈: Page·Masthead·Chapter", () => {
  it("Page: main 한 장, 눈썹 글 + display 표제, 오른쪽 자리", () => {
    const h = html(
      <Page eyebrow="오늘" title="작업실" aside={<span>점</span>}>
        본문
      </Page>,
    );
    expect(h).toMatch(/^<main class="d-page">/);
    expect(h).toContain('<p class="t-label d-page__eyebrow">오늘</p>');
    expect(h).toContain('<h1 class="t-display d-page__title">작업실</h1>');
    expect(h).toContain('d-page__aside"><span>점</span>');
    expect(html(<Page>x</Page>)).toBe('<main class="d-page">x</main>');
  });
  it("Masthead: numeral-xl 표제(화면 읽기 이름), 상태 점, 아래 자리", () => {
    const h = html(<Masthead eyebrow="2026 · 수요일" title="12.9" titleLabel="12월 9일" status={<i />} below={<b />} />);
    expect(h).toContain('<h1 class="t-numeral-xl d-masthead__title" aria-label="12월 9일">12.9</h1>');
    expect(h).toContain("d-masthead__status");
    expect(html(<Masthead eyebrow="x" title="들은 것" size="display" />)).toContain('class="t-display d-masthead__title"');
  });
  it("Chapter: section + title 머리(id 로 이름), 작은 장은 label, 오른쪽 낱말 링크", () => {
    const h = html(<Chapter id="ws" title="작업실" meta="세 곳" link={{ label: "모두 보기" }} />);
    expect(h).toContain('<section class="d-chapter" id="ws" aria-labelledby="ws-head">');
    expect(h).toContain('<h2 class="t-title d-chapter__title" id="ws-head">작업실</h2>');
    expect(h).toContain('<p class="t-caption d-chapter__meta">세 곳</p>');
    expect(h).toContain("모두 보기");
    expect(html(<Chapter small title="빈 자리" />)).toContain('class="t-label d-chapter__title"');
  });
  it("장 머리는 2px 먹 괘선, 장 사이 72", () => {
    expect(css).toMatch(/\.d-chapter \{\s*border-top: 2px solid var\(--rule-strong\)/);
    expect(css).toMatch(/\.d-chapter \+ \.d-chapter,[^{]*\{\s*margin-top: var\(--s-8\)/);
  });
});

describe("줄: Row·SwipeRow", () => {
  it("왼쪽 칸·본문·caption·오른쪽 숫자, 누를 수 있으면 button + 펼침 상태", () => {
    const h = html(
      <Row lead="14:00" sub="3층" trail="12,000" onClick={() => {}} detail={<i>펼침</i>} expanded>
        편집 회의
      </Row>,
    );
    expect(h).toContain('<button type="button" class="d-row__line" aria-expanded="true">');
    expect(h).toContain('<span class="d-row__lead">14:00</span>');
    expect(h).toContain('<span class="d-row__sub t-caption">3층</span>');
    expect(h).toContain('<span class="d-row__trail">12,000</span>');
    expect(h).toContain('<div class="d-row__detail"><i>펼침</i></div>');
    expect(html(<Row detail={<i />}>x</Row>)).not.toContain("d-row__detail");
  });
  it("끝냄·지난 것·방금 넣은 것·내 차례 표시", () => {
    expect(html(<Row done>x</Row>)).toContain('class="d-row d-row--done"');
    expect(html(<Row muted fresh>x</Row>)).toContain('class="d-row d-row--muted d-fresh"');
    expect(html(<Row mine>x</Row>)).toContain("d-row--mine");
    expect(html(<Row as="li">x</Row>)).toMatch(/^<li class="d-row">/);
  });
  it("줄은 최소 높이 52, 아래 1px 괘선, 상자 없음", () => {
    expect(css).toMatch(/\.d-row \{[^}]*border-bottom: 1px solid var\(--rule\)/);
    expect(css).toMatch(/\.d-row__line \{[^}]*min-height: var\(--row-min\)/);
    expect(readFileSync(join(import.meta.dirname, "tokens.css"), "utf8")).toContain("--row-min: 52px");
  });
  it("SwipeRow: 가로 끌기만 잡고(touch-action pan-y) 처음에는 뒤 낱말을 그리지 않는다", () => {
    const h = html(
      <SwipeRow as="li" right={{ label: "끝냄", onAct: () => {} }}>
        <Row>x</Row>
      </SwipeRow>,
    );
    expect(h).toMatch(/^<li class="d-swipe">/);
    expect(h).not.toContain("끝냄");
    expect(css).toMatch(/\.d-swipe \{[^}]*touch-action: pan-y/);
  });
});

describe("낱말·단추·OTTO 문장", () => {
  it("WordLink: 버튼 또는 a, 인주·권함(점선)·때가 됨 점", () => {
    expect(html(<WordLink label="넣기" />)).toBe('<button type="button" class="d-word"><span class="d-word__text">넣기</span></button>');
    expect(html(<WordLink label="열기" href="#/x" />)).toBe('<a class="d-word" href="#/x"><span class="d-word__text">열기</span></a>');
    expect(html(<WordLink label="x" seal suggested dot />)).toContain('class="d-word d-word--seal d-word--suggested d-word--dot"');
  });
  it("WordLinks 는 「 · 」 로 잇고, 누름 칸은 44px", () => {
    const h = html(<WordLinks items={[{ label: "넣기" }, { label: "버리기" }]} />);
    expect(h.match(/d-words__sep/g)).toHaveLength(1);
    expect(css).toMatch(/\.d-word \{[^}]*min-height: var\(--hit\)/);
  });
  it("Button: 인주 면 + 높이 48 + 999 모서리, busy 면 누를 수 없음", () => {
    expect(html(<Button>인터뷰 시작</Button>)).toBe('<button type="button" class="d-button"><span>인터뷰 시작</span></button>');
    expect(html(<Button busy>x</Button>)).toMatch(/disabled="" aria-busy="true"/);
    expect(css).toMatch(/\.d-button \{[^}]*height: 48px;[^}]*border-radius: var\(--r-round\);[^}]*background: var\(--seal\);[^}]*color: var\(--on-seal\)/);
  });
  it("첫 문장과 나머지를 가른다", () => {
    expect(splitFirstSentence("오늘은 비어 있어요. 저녁에 다시 볼게요.")).toEqual(["오늘은 비어 있어요.", "저녁에 다시 볼게요."]);
    expect(splitFirstSentence("뭐부터 할까요? 밀린 게 둘이에요")).toEqual(["뭐부터 할까요?", "밀린 게 둘이에요"]);
    expect(splitFirstSentence("한 문장뿐")).toEqual(["한 문장뿐", ""]);
  });
  it("Lead: OTTO 점(꾸밈) + 명조 lead, 첫 문장 ink·나머지 ink-2", () => {
    const h = html(<Lead eyebrow="아침 · 07:30">원고를 끝내요. 회의는 두 시예요.</Lead>);
    expect(h).toContain('<p class="t-label d-lead__eyebrow">아침 · 07:30</p>');
    expect(h).toContain('<span class="d-lead__first">원고를 끝내요.</span><span class="d-lead__rest"> 회의는 두 시예요.</span>');
    expect(h).toContain('class="d-otto" data-state="idle"');
    expect(h).toContain('aria-hidden="true"');
  });
  it("EmptyLine: 한 문장 + 행동 / 예시 줄, SlotLine: 「일기 — 아직」", () => {
    const e = html(<EmptyLine big sentence="첫 줄을 적어 보세요." examples={["점심 김치찌개 12,000원"]} />);
    expect(e).toContain('<p class="t-display d-empty__sentence">첫 줄을 적어 보세요.</p>');
    expect(e).toContain(">점심 김치찌개 12,000원</button>");
    const s = html(<SlotLine label="일기" />);
    expect(s).toContain('<span class="d-slot__label t-body">일기</span>');
    expect(s).toContain(">아직</span>");
  });
  it("Receipt: 넣은 것 · 어디에 — 되돌리기 / 실패는 「확인 필요 · 다시」 / 확인은 「넣기 · 그만」", () => {
    const ok = html(<Receipt what="돈·먹은 것에 넣었어요" where="12:10" onUndo={() => {}} />);
    expect(ok).toContain('role="status"');
    expect(ok).toContain("되돌리기");
    expect(ok).toContain('<span class="t-caption d-receipt__where"> · 12:10</span>');
    const fail = html(<Receipt what="치과" fail onUndo={() => {}} onRetry={() => {}} />);
    expect(fail).toContain("확인 필요");
    expect(fail).toContain(">다시<");
    expect(fail).not.toContain("되돌리기");
    const ask = html(<Receipt what="할 일" confirm={{ onYes: () => {}, onNo: () => {} }} />);
    expect(ask).toContain(">넣기<");
    expect(ask).toContain(">그만<");
  });
});

describe("입력", () => {
  it("Field: 이름표와 입력이 이어지고 밑줄형(아래 먹 괘선, 초점 인주)", () => {
    const h = html(<Field label="이번 주 목표" value="달리기" onChange={() => {}} serif note="세 번이면 달성" />);
    const id = /<label class="t-label d-field__label" for="([^"]+)">이번 주 목표<\/label>/.exec(h)?.[1];
    expect(id).toBeTruthy();
    expect(h).toContain(`id="${id}" class="d-field__input t-lead" type="text" value="달리기"`);
    expect(h).toContain('<p class="t-caption d-field__note">세 번이면 달성</p>');
    expect(html(<Field label="메모" hideLabel multiline value="" onChange={() => {}} />)).toContain('<label class="d-sr"');
    expect(css).toMatch(/\.d-field__input \{[^}]*border: 0;[^}]*border-bottom: 1px solid var\(--rule-strong\)/);
    expect(css).toMatch(/\.d-field__input:focus \{[^}]*border-bottom-color: var\(--seal\)/);
  });
});

describe("숫자와 표시", () => {
  it("Progress: progressbar 값, 채움 비율, 다 이루면 솔, 오른쪽 3/4", () => {
    const h = html(<Progress value={3} max={4} />);
    expect(h).toContain('role="progressbar" aria-valuemin="0" aria-valuemax="4" aria-valuenow="3" aria-label="4개 중 3개"');
    expect(h).toContain("transform:scaleX(0.75)");
    expect(h).toContain('<span class="d-progress__count" aria-hidden="true">3<span class="d-progress__slash">/</span>4</span>');
    expect(html(<Progress value={4} max={4} />)).toContain("d-progress--done");
    expect(html(<Progress value={9} max={4} />)).toContain("scaleX(1)");
    expect(html(<Progress value={1} max={4} ticks={4} />).match(/<i /g)).toHaveLength(3);
  });
  it("DotRow: 채운 점 수, 요일 일곱 칸과 오늘 칸", () => {
    const h = html(<DotRow filled={3} total={4} />);
    expect(h).toContain('aria-label="4칸 중 3칸"');
    expect(h.match(/d-dots__dot--on/g)).toHaveLength(3);
    const w = html(<DotRow week filled={[true, false, true, false, false, false, false]} today={2} />);
    expect(w).toContain(">월<");
    expect(w).toContain("d-dots__cell d-dots__cell--today");
  });
  it("Spark: 막대는 오늘·최댓값만 인주, 선은 점 두 개까지, 이름이 있다", () => {
    const h = html(<Spark data={[1, 5, 2]} highlight={2} markMax label="지출" />);
    expect(h).toContain('role="img" aria-label="지출"');
    expect(h.match(/d-spark__bar--seal/g)).toHaveLength(2);
    expect(html(<Spark kind="line" data={[1, 2, 3]} highlight={2} label="거리" />).match(/d-spark__dot/g)).toHaveLength(1);
    expect(html(<Spark data={[1]} grain="body" label="x" />)).toContain("--spark:var(--grain-body)");
  });
  it("Numeral: 자리마다 요소(굴림), 천 단위 쉼표, 화면 읽기 이름", () => {
    const h = html(<Numeral value={412300} unit="원" />);
    expect(h).toContain('role="img" aria-label="412,300원"');
    expect(h.match(/class="d-numeral__d"/g)).toHaveLength(7);
    expect(h).toContain('class="d-numeral t-numeral-xl"');
  });
  it("GrainDot: 결 변수, 모르는 종류는 ink-3, 짝이면 잇는 선", () => {
    expect(grainVar("money")).toBe("var(--grain-money)");
    expect(grainVar("coffee")).toBe("var(--ink-3)");
    const h = html(<GrainDot grain="food" pair="money" />);
    expect(h).toContain("d-grain d-grain--pair");
    expect(h).toContain("d-grain__tie");
    expect(css).toMatch(/\.d-grain__dot \{\s*width: 6px;\s*height: 6px/);
  });
});

describe("낱말 줄·눈금", () => {
  const items = [
    { id: "all", label: "전부" },
    { id: "money", label: "돈", dot: true },
    { id: "body", label: "몸" },
  ] as const;
  it("LensRail: tablist, 켜진 것만 aria-selected·탭 순서, 때가 됨 점", () => {
    const h = html(<LensRail items={items} value="money" onChange={() => {}} label="렌즈" />);
    expect(h).toContain('role="tablist" aria-label="렌즈"');
    expect(h).toContain('data-id="money" aria-selected="true" tabindex="0" class="d-rail__item t-ui d-rail__item--dot"');
    expect(h).toContain('data-id="all" aria-selected="false" tabindex="-1"');
  });
  it("Scale 가로(O-48): aria-orientation horizontal · d-scale--row, 문지르기는 가로면 x 로 센다", () => {
    expect(html(<Scale items={items} value="all" onChange={() => {}} label="고도" orientation="horizontal" />)).toContain('class="d-scale d-scale--row" role="tablist" aria-orientation="horizontal"');
    const box = { left: 100, top: 0, width: 200, height: 44 };
    expect(scaleIndexAt(box, 101, 40, 4, true)).toBe(0);
    expect(scaleIndexAt(box, 260, 2, 4, true)).toBe(3);
    expect(scaleIndexAt(box, 999, 0, 4, true)).toBe(3);
    // 세로는 y 로(가로 줄을 y 로 세면 손가락이 떨릴 때 칸이 튄다)
    expect(scaleIndexAt({ left: 0, top: 0, width: 44, height: 176 }, 999, 50, 4, false)).toBe(1);
  });
  it("Scale: 세로 tablist", () => {
    expect(html(<Scale items={items} value="all" onChange={() => {}} label="고도" />)).toContain('role="tablist" aria-orientation="vertical" aria-label="고도"');
  });
  it("다음 칸: 끝에서 돌아감, 모르는 키는 null", () => {
    expect(nextItem(items, "all", "ArrowRight")).toBe("money");
    expect(nextItem(items, "all", "ArrowLeft")).toBe("body");
    expect(nextItem(items, "money", "Home")).toBe("all");
    expect(nextItem(items, "money", "End")).toBe("body");
    expect(nextItem(items, "money", "Enter")).toBeNull();
  });
});

describe("OTTO 점·Stage·아이콘", () => {
  it("OttoDot: 상태 이름, 상태마다 표시(줄·파형·고리), 네모", () => {
    expect(html(<OttoDot />)).toContain('data-state="idle"');
    expect(html(<OttoDot />)).toContain('aria-label="OTTO"');
    expect(html(<OttoDot state="listening" />).match(/<i>/g)).toHaveLength(5);
    expect(html(<OttoDot state="typing" />)).toContain("d-otto__line");
    expect(html(<OttoDot state="countdown" />)).toContain("d-otto__ring");
    expect(html(<OttoDot state="done" />)).not.toContain("d-otto__line");
    expect(html(<OttoDot square />)).toContain("d-otto--square");
    expect(html(<OttoDot label="" />)).toContain('aria-hidden="true"');
  });
  it("Wordmark: 따옴표 잠금 조합 ❛TT❛ — 이름 OTTO, 먹은 currentColor, 닫는 O 는 인주(O-36)", () => {
    const h = html(<Wordmark />);
    expect(h).toMatch(/^<svg class="d-wordmark" viewBox="0 0 142 40" role="img" aria-label="OTTO"/);
    expect(h.match(/<path /g)).toHaveLength(4);
    expect(h.match(/fill="currentColor"/g)).toHaveLength(3);
    expect(h).toContain('class="d-wordmark__seal"');
    expect(h).not.toMatch(/#[0-9A-Fa-f]{6}/);
    expect(css).toMatch(/\.d-wordmark \{[^}]*height: 22px/);
    expect(css).toMatch(/\.d-wordmark__seal \{[^}]*fill: var\(--seal\)/);
  });
  it("Stage: 어두운 토큰을 강제하는 판", () => {
    expect(html(<Stage label="듣는 중">x</Stage>)).toBe('<section class="d-dark d-stage" aria-label="듣는 중">x</section>');
  });
  it("Stage tone=paper: 세션 화면의 종이 판 — 어두운 토큰을 강제하지 않고 테마를 따른다(2026-12-10)", () => {
    expect(html(<Stage tone="paper" label="세션">x</Stage>)).toBe('<section class="d-stage d-stage--paper" aria-label="세션">x</section>');
    expect(css).toMatch(/\.d-stage--paper \{[^}]*background: var\(--paper\)/);
  });
  it("아이콘 한 벌 열넷: 20px 격자, 선 1.5, 둥근 끝, 채움 없음", () => {
    expect(ICON_SET).toHaveLength(14);
    for (const n of ICON_SET) {
      const h = html(<Icon name={n} />);
      expect(h, n).toMatch(/viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/);
      expect(h, n).toMatch(/<svg[^>]*>.+<\/svg>/);
    }
    expect(html(<Icon name="mic" label="말하기" />)).toContain('role="img" aria-label="말하기"');
  });
});

describe("손동작·스프링(§2.4)", () => {
  it("넘김 판정: 거리 35% 또는 같은 방향 500px/s", () => {
    expect(shouldCommit(35, 100, 0)).toBe(true);
    expect(shouldCommit(30, 100, 0)).toBe(false);
    expect(shouldCommit(10, 100, 600)).toBe(true);
    expect(shouldCommit(10, 100, -600)).toBe(false);
    expect(shouldCommit(-40, 100, 0)).toBe(true);
  });
  it("고무줄: 넘은 만큼보다 덜 가고, 판 크기를 넘지 않는다", () => {
    const r = rubberBand(100, 300);
    expect(r).toBeGreaterThan(0);
    expect(r).toBeLessThan(100);
    expect(rubberBand(10_000, 300)).toBeLessThan(300);
    expect(rubberBand(-100, 300)).toBeCloseTo(-r);
    expect(clampRubber(50, 0, 100, 300)).toBe(50);
    expect(clampRubber(-50, 0, 100, 300)).toBeGreaterThan(-50);
  });
  it("방향 잠금: 처음 10px 의 큰 쪽", () => {
    expect(lockAxis(3, 4)).toBeNull();
    expect(lockAxis(12, 3)).toBe("x");
    expect(lockAxis(2, -15)).toBe("y");
  });
  it("속도: 최근 100ms", () => {
    const v = new VelocityTracker();
    v.add(0, 0);
    v.add(50, 50);
    v.add(100, 100);
    expect(v.velocity()).toBeCloseTo(1000);
  });
  it("스프링(강성 320, 감쇠 30)은 2초 안에 목표에 멈춘다", () => {
    let s = { x: 0, v: 800 };
    let t = 0;
    while (!atRest(s, 300) && t < 2) {
      s = stepSpring(s, 300, 1 / 60);
      t += 1 / 60;
    }
    expect(atRest(s, 300)).toBe(true);
    expect(t).toBeLessThan(2);
  });
  it("시트 멈춤 자리: 가까운 곳, 빠르면 한 칸, 맨 아래에서 더 내리면 닫힘", () => {
    expect(pickDetent(0.9, 0, "half")).toBe("full");
    expect(pickDetent(0.5, 0, "full")).toBe("half");
    expect(pickDetent(0.5, 800, "half")).toBe("peek");
    expect(pickDetent(0.5, -800, "half")).toBe("full");
    expect(pickDetent(0.1, 0, "peek")).toBeNull();
    expect(pickDetent(0.28, 900, "peek")).toBeNull();
  });
});

describe("견본 지면은 시험 모드에서만", () => {
  it("127.0.0.1·localhost 에서만 연다", () => {
    expect(galleryAllowed("127.0.0.1")).toBe(true);
    expect(galleryAllowed("localhost")).toBe(true);
    expect(galleryAllowed("otto.akadia.app")).toBe(false);
  });
});

describe("상자 금지(§1)", () => {
  it("부품 CSS 에 둥근 테두리 카드가 없다: border 를 두른 규칙은 입력 밑줄·괘선뿐", () => {
    const boxed = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /(^|;)\s*border:\s*(?!0)[^;]*solid/.test(m[2]!));
    expect(boxed.map((m) => m[1]!.trim())).toEqual([]);
  });
  it("움직임 줄이기에서 들어옴 움직임은 페이드만", () => {
    const motion = readFileSync(join(import.meta.dirname, "motion.css"), "utf8");
    expect(motion).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.d-enter > \* \{\s*animation-name: d-fade;/);
  });
});

describe("J3-1 렌즈 줄 끝", () => {
  const pad = { start: 24, end: 24 };
  it("오른쪽 여백 밖 낱말은 끝이 여백 안쪽 선(폭 - 24)에 맞게 민다", () => {
    // 줄 폭 346, 「영상 글」이 434~477(스크롤 0 기준) — 끝이 322 에 오려면 155.x → 156
    expect(railScrollTo({ scrollLeft: 124, clientWidth: 346, scrollWidth: 740 }, { left: 434.6, right: 477.2 }, pad)).toBe(156);
  });
  it("왼쪽 여백 밖 낱말은 앞이 24 에 오게 당긴다", () => {
    expect(railScrollTo({ scrollLeft: 200, clientWidth: 346, scrollWidth: 740 }, { left: 97.9, right: 110.9 }, pad)).toBe(73);
  });
  it("이미 여백 안이면 그대로(null), 끝 낱말은 끝까지 민 자리에서 멈춘다", () => {
    expect(railScrollTo({ scrollLeft: 0, clientWidth: 346, scrollWidth: 740 }, { left: 24, right: 50 }, pad)).toBeNull();
    expect(railScrollTo({ scrollLeft: 0, clientWidth: 346, scrollWidth: 740 }, { left: 677, right: 716 }, pad)).toBe(394);
  });
  it("LensRail 은 scrollIntoView 를 쓰지 않는다(scroll-snap 이 끼어들어 끝 낱말을 잘랐다)", () => {
    const src = readFileSync(join(import.meta.dirname, "rails.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(src).not.toContain("scrollIntoView");
    expect(src).toContain("railScrollTo(");
  });
});

describe("D1-F1 다듬기", () => {
  it("LensRail 은 처음·끝 낱말을 본문 여백에 맞춘다(scroll-padding)", () => {
    expect(css).toMatch(/\.d-rail \{[^}]*padding: 0 var\(--gutter\);[^}]*scroll-padding-inline: var\(--gutter\)/);
  });
  it("OttoDot countdown 은 고리 지름만큼 자리를 잡는다", () => {
    expect(css).toMatch(/\.d-otto\[data-state="countdown"\] \{[^}]*width: calc\(var\(--dot\) \* 2\)/);
    expect(css).toMatch(/\.d-otto__ring \{[^}]*inset: 0/);
  });
  it("낡은 전역 CSS(design/legacy·legacy-vars)는 없다 — D2-9 에서 지웠다", () => {
    for (const f of ["legacy-vars.css", "legacy/legacy.css", "legacy/legacy-cover.css", "legacy/legacy-ui.tsx"]) expect(existsSync(join(import.meta.dirname, f)), f).toBe(false);
    const main = readFileSync(join(import.meta.dirname, "..", "main.tsx"), "utf8");
    expect(main).not.toMatch(/legacy/);
  });
});
