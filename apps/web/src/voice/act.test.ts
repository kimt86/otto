// 음성 조작 V2~V4(O-37): 규칙 말 읽기 · 이름으로 고르기 · 위험 단추(말 확인) · 치기·보내기 · 「오토야」 넘기기 · 한 일 글
import { describe, expect, it } from "vitest";
import type { VoiceInterpreted } from "../api.ts";
import { dedupeTargets, handleUtterance, isDanger, josa, NUMBER_MAX, pickByName, runIntent, type Pending, type Target, type VoiceEnv } from "./act.ts";
import { calledOtto, compact, numberOf, parseType, parseVoice } from "./parse.ts";

describe("말 읽기(규칙)", () => {
  it("빈칸·문장 부호·「오토야」를 뺀 꼴로 읽는다", () => {
    expect(compact(" 오토야, 오늘 탭 열어 줘. ")).toBe("오늘탭열어줘");
  });

  it("끄기·뒤로", () => {
    for (const s of ["그만", "말로 조작 꺼", "음성 조작 끝", "말로 조작 꺼 줘"]) expect(parseVoice(s), s).toEqual({ kind: "stop" });
    for (const s of ["뒤로", "뒤로 가", "뒤로 가 줘", "이전 화면", "돌아가"]) expect(parseVoice(s), s).toEqual({ kind: "back" });
  });

  it("스크롤: 위·아래·조금·맨 위·맨 아래", () => {
    expect(parseVoice("아래로")).toEqual({ kind: "scroll", how: "down", small: false });
    expect(parseVoice("내려 줘")).toEqual({ kind: "scroll", how: "down", small: false });
    expect(parseVoice("조금 내려")).toEqual({ kind: "scroll", how: "down", small: true });
    expect(parseVoice("위로.")).toEqual({ kind: "scroll", how: "up", small: false });
    expect(parseVoice("살짝 올려")).toEqual({ kind: "scroll", how: "up", small: true });
    expect(parseVoice("맨 위로")).toEqual({ kind: "scroll", how: "top", small: false });
    expect(parseVoice("처음으로")).toEqual({ kind: "scroll", how: "top", small: false });
    expect(parseVoice("맨 아래")).toEqual({ kind: "scroll", how: "bottom", small: false });
    expect(parseVoice("끝까지 내려")).toEqual({ kind: "scroll", how: "bottom", small: false });
  });

  it("자리 가기: 자리 이름 + 탭·화면·으로·가·열어·보여 줘, 누르기 꼴이어도 자리면 가기", () => {
    const go = (s: string) => {
      const r = parseVoice(s);
      return r?.kind === "go" ? r.label : r;
    };
    expect(go("오늘 탭")).toBe("오늘");
    expect(go("오늘탭으로 가 줘")).toBe("오늘");
    expect(go("계획")).toBe("계획");
    expect(go("기록 화면 열어")).toBe("대시보드");
    expect(go("대시보드 열어")).toBe("대시보드");
    expect(go("심부름 눌러")).toBe("ASIDE");
    expect(go("워크 화면")).toBe("WORK");
    expect(go("라이브 열어 줘")).toBe("LIVE");
    expect(go("어사이드로 가")).toBe("ASIDE");
    expect(go("작업실로 가자")).toBe("WORK");
    expect(go("들은 거 보여 줘")).toBe("LIVE");
    expect(go("들은 것 탭")).toBe("LIVE");
    expect(go("자료실 열어 주세요")).toBe("자료실");
    expect(go("알림함으로")).toBe("알림함");
    expect(go("도구")).toBe("TOOL");
    expect(go("툴 열어 줘")).toBe("TOOL");
    expect(parseVoice("오늘 탭")).toEqual({ kind: "go", label: "오늘", to: { tab: "today" } });
    expect(parseVoice("자료실")).toEqual({ kind: "go", label: "자료실", to: { hash: "#/workshop/drafts" } });
  });

  it("누르기: <이름> 눌러·클릭·선택·열어", () => {
    expect(parseVoice("새 대화 눌러")).toEqual({ kind: "click", name: "새대화", say: "새 대화" });
    expect(parseVoice("전부 보기 눌러 줘.")).toEqual({ kind: "click", name: "전부보기", say: "전부 보기" });
    expect(parseVoice("오토야, 지난 대화 클릭")).toEqual({ kind: "click", name: "지난대화", say: "지난 대화" });
    expect(parseVoice("러닝 크루 홈페이지를 열어")).toEqual({ kind: "click", name: "러닝크루홈페이지", say: "러닝 크루 홈페이지" });
  });

  it("번호: 띄우기·지우기·고르기(숫자·한자어·고유어·번째)", () => {
    for (const s of ["번호 보여 줘", "번호", "숫자 띄워", "번호 붙여 줘"]) expect(parseVoice(s), s).toEqual({ kind: "numbers" });
    for (const s of ["번호 지워", "번호 숨겨 줘", "숫자 꺼"]) expect(parseVoice(s), s).toEqual({ kind: "hideNumbers" });
    const n = (s: string) => {
      const r = parseVoice(s);
      return r?.kind === "pick" ? r.n : r;
    };
    expect(n("2번")).toBe(2);
    expect(n("이 번")).toBe(2);
    expect(n("3번 눌러")).toBe(3);
    expect(n("두 번째")).toBe(2);
    expect(n("첫 번째 눌러 줘")).toBe(1);
    expect(n("열두 번")).toBe(12);
    expect(n("십이번")).toBe(12);
    expect(n("이십삼 번")).toBe(23);
    expect(n("7")).toBe(7);
    expect(n("7번거 클릭")).toBe(7);
  });

  it("수 말 읽기", () => {
    expect([numberOf("1"), numberOf("09"), numberOf("0"), numberOf("일"), numberOf("십"), numberOf("구십구"), numberOf("열"), numberOf("열아홉"), numberOf("하나"), numberOf("스물"), numberOf("오늘")]).toEqual([1, 9, null, 1, 10, 99, 10, 19, 1, null, null]);
  });

  it("못 읽는 말은 null(다음 단계에서 모델에)", () => {
    for (const s of ["", "내일 세 시에 치과 넣어", "오늘 날씨 어때", "음", "오늘 할 일 뭐야", "이번 주 계획 보여 줘"]) expect(parseVoice(s), s).toBeNull();
  });
});

describe("말 읽기 V4", () => {
  it("확인·거두기·보내기·비우기", () => {
    for (const s of ["응", "네", "예.", "그래", "눌러", "확인", "좋아요"]) expect(parseVoice(s), s).toEqual({ kind: "yes" });
    for (const s of ["아니", "아니요", "취소", "됐어", "하지 마"]) expect(parseVoice(s), s).toEqual({ kind: "no" });
    for (const s of ["보내", "보내 줘", "전송", "엔터"]) expect(parseVoice(s), s).toEqual({ kind: "send" });
    for (const s of ["입력 지워", "글 다 지워 줘", "입력창 비워"]) expect(parseVoice(s), s).toEqual({ kind: "clearText" });
    // 「네 번째」는 번호, 「어」는 확인이 아님(잡소리)
    expect(parseVoice("네 번째")).toEqual({ kind: "pick", n: 4 });
    expect(parseVoice("어")).toBeNull();
  });
  it("「…라고 쳐 줘」: 칠 글은 빈칸을 살리고, 세션을 집었는지", () => {
    expect(parseType("세션에 테스트 돌려 줘라고 쳐 줘")).toEqual({ text: "테스트 돌려 줘", session: true });
    expect(parseType("오토야 세션에게 「빌드 다시 해」라고 입력해 줘.")).toEqual({ text: "빌드 다시 해", session: true });
    expect(parseType("우유 사기라고 써")).toEqual({ text: "우유 사기", session: false });
    expect(parseType("여기에 안녕하세요 하고 적어 줘")).toEqual({ text: "안녕하세요", session: false });
    expect(parseType("러닝 크루 열어 줘")).toBeNull();
    expect(parseVoice("세션에 커밋해 줘라고 쳐 줘")).toEqual({ kind: "type", text: "커밋해 줘", session: true });
  });
  it("「오토야」 부름: 뗀 나머지, 부르지 않았거나 부름뿐이면 null", () => {
    expect(calledOtto("오토야, 내일 세 시 치과")).toBe("내일 세 시 치과");
    expect(calledOtto("오토 오늘 날씨")).toBe("오늘 날씨");
    expect(calledOtto("오토야")).toBeNull();
    expect(calledOtto("오늘 날씨")).toBeNull();
    expect(calledOtto("오토바이 타고 싶어")).toBeNull();
  });
});

describe("이름으로 고르기", () => {
  const items: Target[] = [
    { label: "지난 대화" },
    { label: "새 대화" },
    { label: "심부름 3", href: "#/errands" },
    { label: "심부름", href: "#/errands" },
    { label: "전부 보기" },
    { label: "전부 보기" },
    { label: "OTTO 새 화면 지금: 타임라인형" },
    { label: "" },
  ];
  it("같은 이름 → 시작하는 것 → 품은 것 차례, 하나면 고른다", () => {
    expect(pickByName(items, "새대화")).toEqual({ kind: "one", index: 1 });
    expect(pickByName(items, "otto새화면")).toEqual({ kind: "one", index: 6 });
    expect(pickByName(items, "타임라인")).toEqual({ kind: "one", index: 6 });
  });
  it("같은 href 는 하나로 본다, 다른 것이 여럿이면 many, 없으면 none", () => {
    expect(pickByName(items, "심부름")).toEqual({ kind: "one", index: 3 });
    expect(pickByName(items, "전부보기")).toEqual({ kind: "many", count: 2, indices: [4, 5] });
    expect(pickByName(items, "대화")).toEqual({ kind: "many", count: 2, indices: [0, 1] });
    expect(pickByName(items, "설정")).toEqual({ kind: "none" });
    expect(pickByName(items, "")).toEqual({ kind: "none" });
  });
});

describe("겹친 단추 빼기", () => {
  it("같은 줄이고 이름이 「누르면」·「—」만 다르면 앞 것만, 다른 줄·다른 이름은 둔다", () => {
    const items = [
      { label: "관리비 이체 끝냄", y: 100 },
      { label: "관리비 이체 — 누르면 끝냄", y: 104 },
      { label: "관리비 이체 더보기", y: 100 },
      { label: "관리비 이체 끝냄", y: 300 },
      { label: "새 대화" },
      { label: "새 대화" },
    ];
    expect(dedupeTargets(items)).toEqual([0, 2, 3, 4, 5]);
  });
});

describe("위험 단추", () => {
  it("승인·보내기·지우기·결제 같은 이름은 위험", () => {
    for (const l of ["승인", "허락", "허용하기", "메일 보내기", "보내기", "지우기", "삭제", "결제하기", "세션 중지", "Approve", "제출", "Submit", "세션 종료", "이 셸 끝내기", "중단", "내 글로 덮어쓰기", "모두 되돌리기", "잊기", "휴지통", "해제"]) expect(isDanger(l), l).toBe(true);
    for (const l of ["새 대화", "전부 보기", "심부름", "지난 대화", "닫기", "영양제 먹기 끝냄", "자세히", "나중에"]) expect(isDanger(l), l).toBe(false);
    // 긴 카드 이름의 상태 글은 보지 않고, 끝이 위험 말이면 위험
    expect(isDanger("OTTO 새 화면승인 기다림지금: 타임라인형·카드형 시안 비교세션 3 · 승인 기다림 1 · 도는 중 1 · 회의록 2")).toBe(false);
    expect(isDanger("치과 보험 서류 사진을 첨부해서 메일 보내기")).toBe(true);
  });
});

describe("하기", () => {
  const fake = (items: Target[] = [], answer: VoiceInterpreted | null = null, fields: { session?: boolean; line?: boolean } = { line: true }) => {
    const log: string[] = [];
    let nums: number[] = [];
    let held: Pending | null = null;
    const text: Record<"session" | "line", string> = { session: "", line: "" };
    const field = (session: boolean): "session" | "line" | null => (fields.session ? "session" : session ? null : fields.line ? "line" : null);
    const asked: { text: string; items: Target[] }[] = [];
    const where = { at: "#/workshop/projects/akadiv" };
    const env: VoiceEnv = {
      targets: () => items,
      click: (i) => log.push(`click ${items[i]!.label}`),
      go: (h, l) => log.push(`go ${h} ${l}`),
      back: () => (log.push("back"), true),
      scroll: (how, small) => (log.push(`scroll ${how}${small ? " small" : ""}`), true),
      stop: () => log.push("stop"),
      number: (idx) => {
        nums = idx;
        log.push(`number ${idx.join(",")}`);
      },
      numbered: (n) => (nums[n - 1] === undefined ? null : items[nums[n - 1]!]!.label),
      clickNumbered: (n) => log.push(`click ${items[nums[n - 1]!]!.label}`),
      hasNumbers: () => nums.length > 0,
      clearNumbers: () => {
        if (nums.length) log.push("clear");
        nums = [];
      },
      interpret: async (t, its) => {
        asked.push({ text: t, items: its });
        return answer;
      },
      pending: () => held,
      setPending: (p) => {
        held = p;
      },
      typeText: (t, session) => {
        const f = field(session);
        if (f) text[f] = text[f] ? `${text[f]} ${t}` : t;
        return f;
      },
      sendTyped: () => {
        const f = field(false);
        if (!f || !text[f]) return null;
        log.push(`send ${f} ${text[f]}`);
        text[f] = "";
        return f;
      },
      clearTyped: () => {
        const f = field(false);
        if (!f || !text[f]) return null;
        text[f] = "";
        return f;
      },
      handoff: (t) => log.push(`otto ${t}`),
      here: () => where.at,
      bring: () => false,
    };
    return { env, log, asked, text, where };
  };

  it("「세션으로 이동해」: 프로젝트 방의 세션이 하나면 열고, 여럿이면 번호, 없으면 세션 첫 자리 — 모델·OTTO 로 넘기지 않는다", () => {
    const S = (id: string, label: string): Target => ({ label, href: `#/workshop/session/macbook-pro/${id}` });
    const one = fake([{ label: "작업실", href: "#/workshop" }, S("a1", "거품론 대본"), { label: "파일", href: "#/workshop/session/macbook-pro/a1/files" }]);
    expect(handleUtterance("세션으로 이동해.", one.env)).toBe("「거품론 대본」 세션 엶");
    expect(one.log).toEqual(["click 거품론 대본"]);
    expect(one.asked).toEqual([]);

    const many = fake([S("a1", "거품론 대본"), S("b2", "시청자 검사"), S("a1", "거품론 대본")]);
    expect(handleUtterance("세션 열어 줘", many.env)).toBe("세션 2개 — 번호를 말해 주세요");
    expect(many.log).toEqual(["number 0,1"]);
    expect(handleUtterance("2번", many.env)).toBe("2번 「시청자 검사」 누름");

    const none = fake([{ label: "작업실", href: "#/workshop" }]);
    expect(handleUtterance("세션으로 가", none.env)).toBe("세션 목록으로 감");
    expect(none.log).toEqual(["go #/workshop/sessions 세션"]);

    // 세션 화면에서: 지금 세션은 빼고 다른 세션이 없으면 그대로
    const inside = fake([S("a1", "거품론 대본")]);
    inside.where.at = "#/workshop/session/macbook-pro/a1";
    expect(handleUtterance("세션으로 이동", inside.env)).toBe("이미 세션 화면이에요");
    expect(inside.log.filter((l) => l !== "clear")).toEqual([]);

    for (const s of ["세션으로 이동해.", "세션으로", "그 세션 들어가", "세션 화면 보여 줘", "세션 열어", "세션으로 가요", "세션 이동해 줘"]) expect(parseVoice(s), s).toEqual({ kind: "session" });
    // 맨 「세션」·「세션 중지」는 누르기 이름 그대로
    expect(parseVoice("세션")?.kind).not.toBe("session");
    expect(parseVoice("세션 중지 눌러")?.kind).toBe("click");
  });

  it("가기·뒤로·스크롤·끄기를 하고 한 일 글을 돌려준다(받침에 맞는 조사)", () => {
    const { env, log } = fake();
    expect(handleUtterance("오늘 탭", env)).toBe("오늘로 감");
    expect(handleUtterance("계획으로 가", env)).toBe("계획으로 감");
    expect(handleUtterance("작업실", env)).toBe("WORK로 감");
    expect(handleUtterance("도구", env)).toBe("TOOL로 감");
    expect(handleUtterance("뒤로", env)).toBe("뒤로 감");
    expect(handleUtterance("조금 내려", env)).toBe("조금 아래로 내림");
    expect(handleUtterance("맨 위", env)).toBe("맨 위로");
    expect(handleUtterance("그만", env)).toBe("말로 조작 끔");
    expect(log).toEqual(["go #/today 오늘", "go #/plan 계획", "go #/workshop WORK", "go #/tools TOOL", "back", "scroll down small", "scroll top", "stop"]);
  });

  it("누르기: 하나면 누르고, 여럿·없음·위험은 누르지 않고 까닭을 말한다(없으면 모델에 물은 뒤)", async () => {
    const { env, log } = fake([{ label: "새 대화" }, { label: "전부 보기" }, { label: "전부 보기" }, { label: "메일 보내기" }]);
    expect(handleUtterance("새 대화 눌러", env)).toBe("「새 대화」 누름");
    expect(handleUtterance("전부 보기 눌러", env)).toBe("「전부 보기」가 2개예요 — 번호를 말해 주세요");
    expect(await handleUtterance("설정 눌러", env)).toBe("「설정」을 못 찾았어요");
    expect(handleUtterance("메일 보내기 눌러", env)).toBe("「메일 보내기」를 누를까요? — 「응」 하면 눌러요");
    expect(log).toEqual(["click 새 대화", "number 1,2", "clear"]);
  });

  it("같은 이름 여럿 → 번호 → 「2번」이 그것을 누르고 번호를 지운다", () => {
    const { env, log } = fake([{ label: "새 대화" }, { label: "전부 보기" }, { label: "전부 보기" }]);
    expect(handleUtterance("전부 보기 눌러", env)).toBe("「전부 보기」가 2개예요 — 번호를 말해 주세요");
    expect(handleUtterance("2번", env)).toBe("2번 「전부 보기」 누름");
    expect(log).toEqual(["number 1,2", "click 전부 보기", "clear"]);
    expect(handleUtterance("2번", env)).toBe("번호가 없어요 — 「번호 보여 줘」라고 말해 주세요");
  });

  it("「번호 보여 줘」는 모두에(최대 NUMBER_MAX), 없는 번호·위험 번호는 안 누름, 다른 말은 번호를 지운다", () => {
    const items = Array.from({ length: NUMBER_MAX + 5 }, (_, i) => ({ label: i === 1 ? "보내기" : `줄 ${i + 1}` }));
    const { env, log } = fake(items);
    expect(handleUtterance("번호 보여 줘", env)).toBe(`번호 ${NUMBER_MAX}개 — 「2번」처럼 말해 주세요`);
    expect(handleUtterance("99번", env)).toBe("99번은 없어요");
    expect(handleUtterance("이 번", env)).toBe("「보내기」를 누를까요? — 「응」 하면 눌러요");
    // 물음에 다른 말(「첫 번째」)이면 안 누르고 그 말을 한다
    expect(handleUtterance("첫 번째", env)).toBe("1번 「줄 1」 누름");
    expect(env.pending()).toBeNull();
    handleUtterance("번호 보여 줘", env);
    expect(handleUtterance("아래로", env)).toBe("아래로 내림");
    expect(log.slice(-2)).toEqual(["clear", "scroll down"]);
    handleUtterance("번호 보여 줘", env);
    expect(handleUtterance("번호 지워", env)).toBe("번호 지움");
    expect(env.hasNumbers()).toBe(false);
  });

  it("규칙이 못 읽으면 모델에 묻고(목록 함께) 그 답대로 한다", async () => {
    const items = [{ label: "새 대화" }, { label: "러닝 크루 홈페이지 모임 사진첩" }, { label: "메일 보내기" }];
    const ask = async (a: VoiceInterpreted | null) => {
      const f = fake(items, a);
      const r = handleUtterance("러닝 크루 거 열어 봐", f.env);
      expect(r).toBeInstanceOf(Promise);
      return { did: await r, ...f };
    };
    const c = await ask({ do: "click", i: 1 });
    expect(c.did).toBe("「러닝 크루 홈페이지 모임 사…」 누름");
    expect(c.asked).toEqual([{ text: "러닝 크루 거 열어 봐", items }]);
    expect((await ask({ do: "click", i: 2 })).did).toBe("「메일 보내기」를 누를까요? — 「응」 하면 눌러요");
    expect((await ask({ do: "go", place: "심부름" })).did).toBe("ASIDE로 감");
    expect((await ask({ do: "scroll", how: "bottom" })).did).toBe("맨 아래로");
    expect((await ask({ do: "back" })).did).toBe("뒤로 감");
    const ch = await ask({ do: "choose", is: [0, 1] });
    expect(ch.did).toBe("2개 가운데 어느 것인지 번호를 말해 주세요");
    expect(ch.log).toEqual(["number 0,1"]);
    expect(handleUtterance("2번", ch.env)).toBe("2번 「러닝 크루 홈페이지 모임 사…」 누름");
    // 누르기 꼴이라 모델도 모르면 「못 찾았어요」
    expect((await ask({ do: "none", why: "물음" })).did).toBe("「러닝 크루 거」를 못 찾았어요");
    expect((await ask(null)).did).toBe("「러닝 크루 거」를 못 찾았어요");
    expect((await ask({ do: "go", place: "설정" })).did).toBe("「러닝 크루 거」를 못 찾았어요");
    // 누르기 꼴이 아닌 말
    const f = fake(items, { do: "none", why: "물음" });
    expect(await handleUtterance("오늘 날씨 어때", f.env)).toBe("못 알아들었어요(물음)");
    expect(await handleUtterance("음", fake(items, { do: "none", why: "" }).env)).toBe("못 알아들었어요");
  });

  it("위험 단추(V4): 묻고 「응」이면 누르고, 「아니」·「그만」이면 안 누르고(끄지 않음), 확인할 것 없는 「응」은 그렇게 말한다", () => {
    const { env, log } = fake([{ label: "승인" }, { label: "보내기" }]);
    expect(handleUtterance("승인 눌러", env)).toBe("「승인」을 누를까요? — 「응」 하면 눌러요");
    expect(log).toEqual([]);
    expect(handleUtterance("응", env)).toBe("「승인」 누름");
    expect(log).toEqual(["click 승인"]);
    expect(handleUtterance("응", env)).toBe("확인할 것이 없어요");
    handleUtterance("보내기 눌러", env);
    expect(handleUtterance("아니", env)).toBe("「보내기」 안 누름");
    handleUtterance("보내기 눌러", env);
    expect(handleUtterance("그만", env)).toBe("「보내기」 안 누름");
    expect(log).toEqual(["click 승인"]);
    // 번호로 고른 위험 단추도 같은 길
    handleUtterance("번호 보여 줘", env);
    expect(handleUtterance("2번", env)).toBe("「보내기」를 누를까요? — 「응」 하면 눌러요");
    expect(handleUtterance("네", env)).toBe("「보내기」 누름");
    expect(log.slice(-2)).toEqual(["click 보내기", "clear"]);
  });

  it("번호가 떠 있을 때 「그만」·「취소」는 번호만 거두고, 없으면 「그만」은 끈다", () => {
    const { env, log } = fake([{ label: "새 대화" }, { label: "전부 보기" }]);
    handleUtterance("번호 보여 줘", env);
    expect(handleUtterance("그만", env)).toBe("번호 지움");
    handleUtterance("번호 보여 줘", env);
    expect(handleUtterance("취소", env)).toBe("번호 지움");
    expect(handleUtterance("취소", env)).toBe("거둘 것이 없어요");
    expect(handleUtterance("그만", env)).toBe("말로 조작 끔");
    expect(log.at(-1)).toBe("stop");
  });

  it("치기(V4): 세션 화면이면 세션 입력칸에, 아니면 OTTO 줄에 — 「보내」로 보내고 「입력 지워」로 비운다", () => {
    const s = fake([], null, { session: true });
    expect(handleUtterance("세션에 테스트 돌려 줘라고 쳐 줘", s.env)).toBe("세션에 씀 — 「보내」 하면 보내요");
    expect(handleUtterance("실패하면 고쳐라고 써 줘", s.env)).toBe("세션에 씀 — 「보내」 하면 보내요");
    expect(s.text.session).toBe("테스트 돌려 줘 실패하면 고쳐");
    expect(handleUtterance("보내", s.env)).toBe("세션에게 보냄");
    expect(s.log).toEqual(["send session 테스트 돌려 줘 실패하면 고쳐"]);
    expect(handleUtterance("보내 줘", s.env)).toBe("보낼 글이 없어요");
    const l = fake();
    expect(handleUtterance("세션에 안녕이라고 쳐 줘", l.env)).toBe("세션 화면에서 말해 주세요");
    expect(handleUtterance("우유 사기라고 써 줘", l.env)).toBe("OTTO 줄에 씀 — 「보내」 하면 보내요");
    expect(handleUtterance("입력 지워", l.env)).toBe("OTTO 줄 비움");
    expect(handleUtterance("전송", l.env)).toBe("보낼 글이 없어요");
    expect(handleUtterance("안녕이라고 쳐 줘", fake([], null, {}).env)).toBe("칠 곳이 없어요");
  });

  it("「오토야」로 부른 말이 화면 조작이 아니면 OTTO 에게 넘기고 모델에 묻지 않는다, 화면 조작이면 그대로 한다", () => {
    const f = fake([{ label: "새 대화" }], { do: "none", why: "" });
    expect(handleUtterance("오토야, 내일 세 시 치과 넣어 줘", f.env)).toBe("OTTO 에게 보냄");
    expect(handleUtterance("오토야 오늘 탭", f.env)).toBe("오늘로 감");
    expect(f.log).toEqual(["otto 내일 세 시 치과 넣어 줘", "go #/today 오늘"]);
    expect(f.asked).toEqual([]);
  });

  it("규칙으로 읽은 말은 모델에 묻지 않는다(바로 글)", () => {
    const f = fake();
    expect(handleUtterance("오늘 탭", f.env)).toBe("오늘로 감");
    expect(f.asked).toEqual([]);
  });

  it("뒤로·스크롤이 할 곳이 없으면 그렇게 말한다", () => {
    const env: VoiceEnv = { ...fake().env, back: () => false, scroll: () => false };
    expect(runIntent({ kind: "back" }, env)).toBe("더 뒤로 갈 곳이 없어요");
    expect(runIntent({ kind: "scroll", how: "down", small: false }, env)).toBe("움직일 곳이 없어요");
  });

  it("조사: 받침이면 앞 것", () => {
    expect(josa("설정", "을", "를")).toBe("을");
    expect(josa("보기", "을", "를")).toBe("를");
    expect(josa("OTTO", "을", "를")).toBe("를");
    expect([josa("승인 기다림 1", "이", "가"), josa("2", "이", "가"), josa("6", "이", "가")]).toEqual(["이", "가", "이"]);
  });
});
