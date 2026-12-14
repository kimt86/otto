// 부품 견본 지면(#/design) — 시험 모드(이 컴퓨터 127.0.0.1·localhost 로 열 때)에서만 열린다(root.tsx).
// 디자인 언어 「오늘호」(docs/design.md)의 토큰·글자 단계·부품을 실제 크기로 한 장에 놓는다. 글과 숫자는 모두 지어낸 것.
// i18n-ignore-file — 시험 모드에서만 여는 개발자용 견본(지어낸 한국어 보기 글). 주인에게 나가지 않는다(O-51 ②-2b).
import { useEffect, useState, type CSSProperties } from "react";
import { applyTheme, readTheme, setTheme, type ThemeChoice } from "../ui/theme.ts";
import "./gallery.css";
import {
  Button,
  Chapter,
  DotRow,
  EmptyLine,
  Field,
  GrainDot,
  Icon,
  ICON_SET,
  Lead,
  LensRail,
  Masthead,
  Numeral,
  OttoDot,
  Page,
  Progress,
  Receipt,
  Row,
  Scale,
  Sheet,
  SlotLine,
  Spark,
  Stage,
  SwipeRow,
  WordLink,
  WordLinks,
  Wordmark,
  type OttoState,
} from "./index.ts";

const LENSES = [
  { id: "all", label: "전부" },
  { id: "money", label: "돈" },
  { id: "body", label: "몸" },
  { id: "food", label: "먹은 것" },
  { id: "words", label: "글" },
  { id: "read", label: "읽은 것" },
  { id: "photo", label: "사진" },
  { id: "place", label: "다닌 곳" },
  { id: "seen", label: "영상 글", dot: true },
] as const;
type LensId = (typeof LENSES)[number]["id"];

const ALTITUDE = [
  { id: "week", label: "주" },
  { id: "month", label: "달" },
  { id: "year", label: "해" },
  { id: "life", label: "생" },
] as const;

const SPEND = [12, 34, 8, 0, 21, 45, 18, 9, 30, 14, 6, 27, 19, 11];
const RUN = [5.1, 4.8, 5.4, 5.0, 5.6, 5.2, 6.0, 5.8];
const TODAY_INDEX = 13;

function YearTicks({ day, total }: { day: number; total: number }) {
  const at = `${((day - 0.5) / total) * 100}%`;
  return (
    <div className="dg-year" role="img" aria-label={`올해 ${total}일 가운데 ${day}번째 날`}>
      <span className="dg-year__past" style={{ width: at }} />
      {Array.from({ length: 11 }, (_, i) => (
        <i key={i} style={{ left: `${((i + 1) / 12) * 100}%` }} />
      ))}
      <span className="dg-year__today" style={{ left: at }} />
    </div>
  );
}

function Swatch({ name, note }: { name: string; note?: string }) {
  return (
    <li className="dg-swatch">
      <span className="dg-swatch__chip" style={{ "--c": `var(--${name})` } as CSSProperties} />
      <span className="t-ui">{name}</span>
      {note && <span className="t-caption">{note}</span>}
    </li>
  );
}

export function DesignGallery() {
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme);
  const [lens, setLens] = useState<LensId>("money");
  const [alt, setAlt] = useState<(typeof ALTITUDE)[number]["id"]>("week");
  const [done, setDone] = useState<Record<string, boolean>>({ t1: true });
  const [open, setOpen] = useState<string | null>("r2");
  const [spent, setSpent] = useState(412300);
  const [sheet, setSheet] = useState(false);
  const [receipt, setReceipt] = useState(true);
  const [field, setField] = useState("주 3회 달리기");
  const [ottoState, setOttoState] = useState<OttoState>("idle");
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  const pickTheme = (t: ThemeChoice) => {
    setTheme(t);
    setThemeState(t);
  };

  return (
    <div className="dg">
      <Page wide label="부품 견본">
        <div className="dg-top">
          <Wordmark />
          <WordLinks
            items={[
              { label: "밝은", current: theme === "light", onClick: () => pickTheme("light") },
              { label: "어두운", current: theme === "dark", onClick: () => pickTheme("dark") },
              { label: "기기", current: theme === "system", onClick: () => pickTheme("system") },
              { label: "시간 따라", current: theme === "time", onClick: () => pickTheme("time") },
            ]}
          />
        </div>

        <div className="dg-spread">
          {/* 왼쪽: 오늘호 한 장 */}
          <div className="dg-col">
            <Masthead
              eyebrow="2026 · 수요일 · 343번째 날"
              title="12.9"
              titleLabel="12월 9일"
              status={<span className="dg-status" role="img" aria-label="이어짐" />}
              below={<YearTicks day={343} total={365} />}
            />

            <Lead
              eyebrow="아침 · 07:30"
              after={<WordLinks items={[{ label: "이 셋을 오늘 할 일로", seal: true }, { label: "나중에" }]} />}
            >
              오늘은 오후 두 시 회의 전에 원고를 끝내면 좋겠어요. 어제 미룬 은행 서류가 하나 남아 있고, 저녁 일곱 시에 달리기를 잡아 두었어요.
            </Lead>

            <div className="dg-ladder" role="group" aria-label="사다리">
              <span>
                <span className="t-label">올해</span> <span className="dg-ladder__n">2/5</span>
              </span>
              <span>
                <span className="t-label">12월</span> <span className="dg-ladder__n">1/3</span>
              </span>
              <span>
                <span className="t-label">이번 주</span> <span className="dg-ladder__n">3/4</span>
              </span>
            </div>

            <ol className="dg-day d-enter" aria-label="하루">
              <Row as="li" index={0} muted lead="08:30" sub="집 앞 정류장 · 10분 전 준비">
                <span className="t-body-strong">아침 수영</span>
              </Row>
              <Row
                as="li"
                index={1}
                lead={<span className="dg-ring" aria-hidden="true" />}
                done={!!done.t1}
                onClick={() => setDone((d) => ({ ...d, t1: !d.t1 }))}
                sub="otto · ↑ 원고 마감"
              >
                원고 3장 다듬기
              </Row>
              <li className="dg-now" aria-label="지금 10시 42분">
                <span className="t-label t-seal">지금 10:42</span>
                <span className="dg-now__line" />
              </li>
              <Row as="li" index={2} lead="14:00" sub="3층 작은 회의실 · 자료 두 장">
                <span className="t-body-strong">편집 회의</span>
              </Row>
              <SwipeRow as="li" right={{ label: "끝냄", seal: true, onAct: () => setDone((d) => ({ ...d, t2: true })) }} left={{ label: "내일로", onAct: () => {} }}>
                <Row
                  index={3}
                  lead={<span className="dg-ring" aria-hidden="true" />}
                  done={!!done.t2}
                  expanded={open === "r2"}
                  onClick={() => setOpen((o) => (o === "r2" ? null : "r2"))}
                  sub="↑ 주 3회 운동"
                  detail={<WordLinks items={[{ label: "끝냄", onClick: () => setDone((d) => ({ ...d, t2: !d.t2 })) }, { label: "내일로" }, { label: "어디에 닿나" }]} />}
                >
                  저녁 달리기 5km
                </Row>
              </SwipeRow>
              <Row as="li" index={4} fresh lead={<GrainDot grain="food" pair="money" />} trail="12,000">
                점심 김치찌개
              </Row>
            </ol>

            <Chapter title="작업실" link={{ label: "모두 보기" }} className="dg-chapter">
              <Row mine lead={<OttoDot size={8} label="" />} trail={<span className="t-label t-seal">승인 기다림</span>} sub="main · 승인 하나 기다림">
                <span className="dg-project">겨울호 원고</span>
              </Row>
              <Row lead={<OttoDot state="thinking" size={6} label="" />} sub="docs · 3분 전">
                <span className="dg-project">이사 준비</span>
              </Row>
              <Row muted sub="24시간 조용함">
                조용한 프로젝트 4
              </Row>
            </Chapter>

            <Chapter title="입력과 단추" small>
              <Field label="이번 주 목표" value={field} onChange={setField} serif note="운동 기록, 월~일, 세 번이면 달성" />
              <div className="dg-actions">
                <Button onClick={() => setSheet(true)}>시트 열기</Button>
                <WordLink label="넣기" seal />
                <WordLink label="+ 체력 되찾기?" suggested />
              </div>
            </Chapter>

            <Chapter title="빈 자리" small>
              <SlotLine label="일기" />
              <SlotLine label="저녁" />
              <EmptyLine sentence="첫 줄을 적어 보세요." examples={["점심 김치찌개 12,000원", "5km 32분 달림", "『겨울 정원』 120–164쪽"]} />
            </Chapter>

          </div>

          {/* 오른쪽: 부품 */}
          <div className="dg-col">
            <Chapter title="렌즈와 대표 숫자" meta="기록장 · 돈 렌즈">
              <LensRail items={LENSES} value={lens} onChange={setLens} label="렌즈" />
              <div className="dg-lens-head">
                <p className="t-label">12월 지출</p>
                <Numeral value={spent} unit="원" />
                <p className="t-caption">지난달 이맘때보다 8만 적음</p>
                <Spark data={SPEND} highlight={TODAY_INDEX} label="날짜별 지출" />
                <WordLinks items={[{ label: "12,000 더하기", onClick: () => setSpent((v) => v + 12000) }, { label: "← 11월" }, { label: "1월 →", disabled: true }]} />
              </div>
              <ul className="dg-cats">
                <li>
                  <span className="t-body">식비</span>
                  <Progress value={182000} max={412300} count={false} label="12월 지출 412,300원 중 44%" />
                  <span className="dg-cats__n">182,000</span>
                </li>
                <li>
                  <span className="t-body">교통</span>
                  <Progress value={61500} max={412300} count={false} label="12월 지출 412,300원 중 15%" />
                  <span className="dg-cats__n">61,500</span>
                </li>
              </ul>
            </Chapter>

            <Chapter title="이번 주" meta="12.7 – 12.13 · 나흘 남음" link={{ label: "돌아보기", dot: true }}>
              <div className="dg-goal">
                <p className="t-lead">주 3회 달리기</p>
                <DotRow week filled={[true, false, true, false, false, false, false]} today={2} label="이번 주 달리기 7일 중 2일" />
                <Progress value={2} max={3} ticks={3} />
                <p className="t-caption">운동 기록, 월~일, 세 번이면 달성 · ↑ 12월: 몸을 다시 만든다</p>
              </div>
              <div className="dg-goal">
                <p className="t-lead">원고 두 편 보내기</p>
                <Progress value={2} max={2} />
              </div>
              <div className="dg-run">
                <p className="t-label">달린 거리 · km</p>
                <Spark kind="line" data={RUN} highlight={RUN.length - 1} grain="body" height={48} label="최근 달린 거리" />
              </div>
            </Chapter>

            <Chapter title="고도 눈금" small>
              <div className="dg-scale">
                <p className="t-display">{alt === "life" ? "오래 걷는 사람." : alt === "year" ? "몸과 글을 다시 세운다" : alt === "month" ? "몸을 다시 만든다" : "주 3회 달리기"}</p>
                <Scale items={ALTITUDE} value={alt} onChange={setAlt} label="고도" />
              </div>
            </Chapter>

            <Chapter title="OTTO 점과 영수증" small>
              <div className="dg-dots">
                {(["idle", "typing", "listening", "thinking", "done", "countdown"] as const).map((s) => (
                  <button key={s} type="button" className="dg-dotbtn" aria-pressed={ottoState === s} onClick={() => setOttoState(s)}>
                    <OttoDot state={s} />
                    <span className="t-caption">{s}</span>
                  </button>
                ))}
              </div>
              <div className="dg-desk">
                <span className="dg-desk__line">
                  <OttoDot state={ottoState} />
                  <span className="t-lead t-ink-3">OTTO 에게</span>
                  <Icon name="mic" label="말하기" />
                </span>
              </div>
              {receipt && <Receipt what="돈·먹은 것에 넣었어요" where="오늘 12:10" onUndo={() => setReceipt(false)} onOpen={() => {}} />}
              <Receipt what="내일 15:00 치과" where="일정" fail onRetry={() => {}} />
              <Receipt what="할 일 넣음 · 은행 서류" confirm={{ onYes: () => {}, onNo: () => {} }} />
            </Chapter>


            <Chapter title="아이콘 한 벌" small>
              <ul className="dg-icons">
                {ICON_SET.map((n) => (
                  <li key={n}>
                    <Icon name={n} />
                    <span className="t-caption">{n}</span>
                  </li>
                ))}
              </ul>
            </Chapter>
          </div>
        </div>

        <Chapter title="종이와 먹" small className="dg-wide">
          <ul className="dg-swatches">
            <Swatch name="paper" />
            <Swatch name="paper-raised" />
            <Swatch name="paper-sunk" />
            <Swatch name="ink" />
            <Swatch name="ink-2" />
            <Swatch name="ink-3" />
            <Swatch name="rule" />
            <Swatch name="seal" note="인주" />
            <Swatch name="seal-wash" />
            <Swatch name="pine" note="솔" />
          </ul>
          <ul className="dg-grains" aria-label="삶의 결">
            {(["money", "body", "food", "words", "read", "place", "seen"] as const).map((g) => (
              <li key={g}>
                <GrainDot grain={g} />
                <span className="t-caption">{g}</span>
              </li>
            ))}
          </ul>
          <div className="dg-type">
            <p className="t-label">눈썹 글 label</p>
            <p className="t-display">어디로 가고 싶으세요?</p>
            <p className="t-title">겨울호 원고</p>
            <p className="t-lead">저녁과 일기가 아직이에요. 오늘은 걸음이 많았어요.</p>
            <p className="t-body">할 일과 기록 줄은 고딕 본문으로 적는다. Wanted Sans 16/26.</p>
            <p className="t-caption">14:10 회의에서 · 워치에서</p>
          </div>
        </Chapter>

        <Stage className="dg-stage" label="듣는 중 견본">
          <div className="dg-stage__top">
            <span className="t-caption">
              <OttoDot state="listening" size={10} label="" /> 12:04
            </span>
            <WordLink label="그만 듣기" />
          </div>
          <p className="dg-caption-old t-lead">그럼 목요일 오후로 옮기는 게 낫겠어요.</p>
          <p className="dg-caption-new">자료는 내일 아침까지 제가 정리해서 보낼게요.</p>
          <p className="t-caption">I will send the notes by tomorrow morning.</p>
        </Stage>
      </Page>

      <Sheet open={sheet} onClose={() => setSheet(false)} eyebrow="오늘을 보며" title="OTTO" detent="half" foot={<span className="t-lead t-ink-3">OTTO 에게</span>}>
        <div className="dg-chat">
          <p className="dg-me">이번 달 식비 얼마야?</p>
          <Lead>이번 달 식비는 182,000원이에요. 지난달 이맘때보다 3만 원 적어요.</Lead>
          <Receipt what="식비 렌즈 열기" onOpen={() => setSheet(false)} />
        </div>
      </Sheet>
    </div>
  );
}
