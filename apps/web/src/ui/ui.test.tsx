// 옛 공용 부품(아이콘·버튼·알림·시트·토스트·테마)의 실제 마크업과 동작. 카드·배지·탭은 ui/marks.test.tsx.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button, LinkButton } from "./button.tsx";
import { Icon, ICON_NAMES } from "./icon.tsx";
import { Banner, Callout, Empty, Skeleton } from "./notice.tsx";
import { Sheet, SheetItem } from "./sheet.tsx";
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
    // 도는 돌 대신 OTTO 점 thinking
    expect(h).toContain('data-state="thinking"');
    expect(h).not.toContain("ui-spinner");
  });

  it("링크 모양 버튼은 a", () => {
    expect(html(<LinkButton href="#/cc" variant="secondary" size="sm">열기</LinkButton>)).toMatch(/^<a href="#\/cc" class="ui-btn ui-btn--secondary ui-btn--sm"/);
  });
});

describe("알림 줄·빈 상태·불러오는 자리(「오늘호」 꼴 — 상자·아이콘 없음)", () => {
  it("배너: 빨강은 alert, 나머지는 status. 황·빨강은 인주 「확인 필요」 눈썹 글 + caption 한 줄, 행동 자리", () => {
    expect(html(<Banner tone="red">오류</Banner>)).toContain('role="alert"');
    const h = html(<Banner tone="amber" action={<button>승인함 열기</button>}>승인 대기 2건</Banner>);
    expect(h).toContain('class="note" role="status"');
    expect(h).toContain('<span class="note__flag">확인 필요</span>승인 대기 2건');
    expect(h).toContain('note__action"><button>승인함 열기</button>');
    expect(html(<Banner tone="accent">안내</Banner>)).not.toContain("확인 필요");
    expect(h).not.toMatch(/<svg|tone-/);
  });

  it("callout·빈 상태(명조 한 문장 + 글 + 행동)", () => {
    expect(html(<Callout tone="amber">주의</Callout>)).toContain("확인 필요");
    const e = html(<Empty icon="sessions" title="세션이 없습니다" actions={<button>새 세션</button>}>새 세션을 띄워 보세요.</Empty>);
    expect(e).toContain('t-lead quiet-empty__title">세션이 없습니다<');
    expect(e).toContain('quiet-empty__text">새 세션을 띄워 보세요.<');
    expect(e).toContain('quiet-empty__actions"><button>새 세션</button>');
    expect(e).not.toContain("<svg");
  });

  it("불러오는 자리: 글자 없이 괘선, 높이는 React style(CSSOM), 여러 줄이면 마지막 줄이 짧다, 화면 읽기에 '불러오는 중'", () => {
    expect(html(<Skeleton height={168} />)).toBe('<span class="quiet-wait__line" role="status" aria-label="불러오는 중" style="height:168px"></span>');
    const l = html(<Skeleton lines={3} height={14} />);
    expect(l.match(/class="quiet-wait__line"/g)).toHaveLength(3);
    expect(l).toContain("width:62%");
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

  it("올려 둔 동안은 사라지지 않고, 떠나면 잠깐 뒤 사라진다", () => {
    const s = new ToastStore();
    const id = s.show("읽는 중");
    s.hold(id);
    vi.advanceTimersByTime(60_000);
    expect(s.snapshot()[0]!.leaving).toBe(false);
    s.release(id);
    vi.advanceTimersByTime(2500);
    expect(s.snapshot()[0]!.leaving).toBe(true);
    const stay = s.show("오래 남는 것", { timeout: 0 });
    s.release(stay);
    vi.advanceTimersByTime(60_000);
    expect(s.snapshot().map((t) => t.title)).toEqual(["오래 남는 것"]);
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

  it("마크업: 영수증 한 줄(OTTO 점·제목 · 본문 — 동작 낱말·닫기), 실패는 「확인 필요」, 누를 수 있는 글", () => {
    const h = renderToStaticMarkup(
      <ToastList
        onDismiss={() => {}}
        items={[
          { id: 1, title: "보냈습니다", body: "세션에 지시를 보냈습니다", tone: "success", leaving: false, action: { label: "취소", onClick: () => {} } },
          { id: 2, title: "오류", tone: "error", leaving: false, onClick: () => {} },
        ]}
      />,
    );
    expect(h).toContain('class="toasts" aria-live="polite"');
    expect(h).toContain('toast__body">세션에 지시를 보냈습니다<');
    expect(h).toMatch(/toast__action"><span class="d-word__text">취소</);
    expect(h).toContain('aria-label="닫기"');
    expect(h).toContain('class="toast toast--error" role="alert"');
    expect(h).toContain('toast__flag">확인 필요<');
    expect(h).toContain("toast__text--click");
    expect(h).toContain('data-state="done"');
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
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => "" },
      },
      querySelectorAll: () => metas,
    } as unknown as Document;
    return { doc, attrs, metas };
  };

  it("고른 값 저장·읽기, 시간 따라(기본)면 지움 · 기기 따라는 저장. 저장소가 막혀도 시간 따라로", () => {
    expect(readTheme()).toBe("time");
    vi.stubGlobal("document", fakeDoc().doc);
    setTheme("dark");
    expect(store.get("otto.theme")).toBe("dark");
    expect(readTheme()).toBe("dark");
    setTheme("system");
    expect(store.get("otto.theme")).toBe("system");
    expect(readTheme()).toBe("system");
    setTheme("time");
    expect(store.has("otto.theme")).toBe(false);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readTheme()).toBe("time");
  });

  it("data-theme 과 theme-color meta 두 개를 맞춘다", () => {
    const { doc, attrs, metas } = fakeDoc();
    applyTheme("dark", doc);
    expect(attrs.get("data-theme")).toBe("dark");
    expect(metas.map((m) => m.content)).toEqual(["#212428", "#212428"]);
    applyTheme("system", doc);
    expect(attrs.has("data-theme")).toBe(false);
    expect(metas.map((m) => m.content)).toEqual(["#E6E7E2", "#212428"]);
    expect(themeColors("light")).toEqual({ light: "#E6E7E2", dark: "#E6E7E2" });
  });
});
