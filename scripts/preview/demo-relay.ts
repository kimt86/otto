// 미리 보기 가짜 relay 파일(<dataDir>/demo-relay.json)의 내용 — core cc/demo-relay.ts 가 읽어 세션 화면·방 문서 띠를 채운다.
// 대화 기록·문서는 지어낸 것이다(실제 사람·계정 없음).
import type { DemoRelayFixture } from "../../apps/core/src/cc/demo-relay.ts";
import type { DocItem, TranscriptItem } from "../../packages/shared/src/index.ts";

const HOST = "demo-studio";
const OTTO_REPO = "/Users/demo/Projects/otto-ui";
const CREW_REPO = "/Users/demo/Projects/run-crew";

/** build.ts DEMO_SESS 와 같은 값 */
const S = {
  otto1: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0001",
  otto2: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0002",
  otto3: "0d7e5c1a-6b2f-4c8e-9a11-0000000a0003",
  crew1: "0d7e5c1a-6b2f-4c8e-9a11-0000000b0001",
  crew2: "0d7e5c1a-6b2f-4c8e-9a11-0000000b0002",
};

type Line = ["me" | "cc" | "note", string] | ["tool", string, string, string, string];

/** 짧은 줄 목록 → 대화 기록(minsAgo 부터 1분씩) */
function log(key: string, base: number, minsAgo: number, lines: Line[]): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  lines.forEach((l, i) => {
    const at = new Date(base - (minsAgo - i) * 60_000).toISOString();
    const id = `${key}-${i}`;
    if (l[0] === "me") out.push({ kind: "user", id, at, text: l[1], images: [] });
    else if (l[0] === "cc") out.push({ kind: "assistant", id, at, text: l[1] });
    else if (l[0] === "note") out.push({ kind: "notice", id, at, text: l[1] });
    else {
      const [, name, summary, input, result] = l as Extract<Line, ["tool", ...string[]]>;
      out.push({ kind: "tool", id, at, toolUseId: `${id}-t`, name, summary, input });
      out.push({ kind: "result", id: `${id}-r`, at, toolUseId: `${id}-t`, text: result, isError: false });
    }
  });
  return out;
}

const DESIGN_MD = `# 기록 화면 — 두 시안

## ① 하루 타임라인
- 날짜로 꿰인 장부 한 권. 종류는 렌즈, 캘린더는 줌.
- 한 줄에 시각 · 삶의 결 점 · 내용.

## ② 앱별 카드 묶음
- 가계부·몸·먹은 것을 묶음으로.
- 묶음마다 대표 숫자 하나.

## 고를 것
타임라인은 「하루를 읽는」 느낌이 살고, 카드는 한눈에 숫자가 보인다.
`;

const CURRENT_MD = `# CURRENT

## 요약
오늘·계획·기록 세 화면을 새 디자인 언어로 다시 짜는 중.
기록 화면 시안 두 개 중 고를 차례.

## 진행 중
### 기록 화면 · 시안
- 지금: 타임라인형·카드형 시안 비교
- 다음: 고른 쪽으로 다듬기
`;

const WORKLOG_MD = `# 12-09 작업 일지

## 한 줄 답
오늘 화면 등장 움직임을 rise 한 가지로 맞췄다.

- 카드 그림자 없앰
- 줄마다 30ms 차
`;

function doc(path: string, kind: DocItem["kind"], text: string, minsAgo: number, base: number, o: { date?: string; summary?: string } = {}): [DocItem, string] {
  const title = /^# (.+)$/m.exec(text)?.[1] ?? null;
  return [
    { path, kind, size: Buffer.byteLength(text), mtime: new Date(base - minsAgo * 60_000).toISOString(), date: o.date ?? null, title, summary: o.summary ?? null, mime: "text/markdown", binary: false },
    text,
  ];
}

export function demoRelay(base: number): DemoRelayFixture {
  const today = new Date(base + 9 * 3600_000).toISOString().slice(0, 10);
  const ottoDocs = [
    doc("CURRENT.md", "state", CURRENT_MD, 30, base),
    doc("docs/record-drafts.md", "notes", DESIGN_MD, 50, base),
    doc(`worklog/${today}.md`, "worklog", WORKLOG_MD, 5, base, { date: today, summary: "오늘 화면 등장 움직임을 rise 한 가지로 맞췄다." }),
    doc("CLAUDE.md", "rule", "# 작업 규칙\n\n- 문서는 한국어, 식별자는 영어.\n- 시험이 통과한 것만 올린다.\n", 600, base),
  ];
  const crewDocs = [doc("CURRENT.md", "state", "# CURRENT\n\n## 요약\n모임 사진첩 칸을 붙였다. 사진 크기 줄이기가 남았다.\n", 45, base)];
  return {
    host: HOST,
    transcripts: {
      [S.otto1]: log("o1", base, 20, [
        ["me", "기록 화면을 타임라인형과 카드형 두 시안으로 만들어 줘. 스크린샷도 남겨 줘."],
        ["cc", "좋아요. 지금 기록 화면 구조부터 볼게요."],
        ["tool", "Read", "apps/web/src/records/ledger.tsx", '{"file_path":"apps/web/src/records/ledger.tsx"}', "export function Ledger() {\n  …(212줄)\n}"],
        ["tool", "Bash", "pnpm --filter web build", '{"command":"pnpm --filter web build"}', "✓ built in 4.12s"],
        [
          "cc",
          "두 시안을 만들었어요.\n\n**① 하루 타임라인** — 날짜로 꿰인 장부. 줄마다 시각 · 결 점 · 내용.\n\n**② 앱별 카드 묶음** — 가계부·몸·먹은 것을 묶음으로, 묶음마다 대표 숫자.\n\n타임라인 쪽 줄 모양은 이렇게 잡았어요:\n\n```tsx\n<Row time=\"12:10\" grain=\"food\">\n  점심 김치찌개 <Amount value={12000} />\n</Row>\n```\n\n스크린샷은 `docs/record-drafts.md` 에 붙였어요.",
        ],
        ["me", "스크린샷을 폰 크기로도 찍어 줘"],
        ["cc", "폰 크기(390×844)로 두 시안을 다시 찍을게요. 빌드 폴더를 비우고 새로 만들어야 해서 허락이 필요해요."],
        ["tool", "Bash", "rm -rf apps/web/dist && pnpm --filter web build", '{"command":"rm -rf apps/web/dist && pnpm --filter web build"}', "(허락을 기다리는 중)"],
      ]),
      [S.otto2]: log("o2", base, 8, [
        ["me", "오늘 화면 카드가 들어올 때 움직임을 부드럽게"],
        ["cc", "등장 움직임을 rise 한 가지(440ms)로 맞추고 줄마다 30ms 차를 둘게요."],
        ["tool", "Edit", "apps/web/src/today/today.css", '{"file_path":"apps/web/src/today/today.css"}', "1곳 바꿈"],
        ["cc", "카드 등장 움직임을 바꾸는 중이에요."],
      ]),
      [S.otto3]: log("o3", base, 30, [
        ["me", "타입 검사 돌려 줘"],
        ["tool", "Bash", "pnpm typecheck", '{"command":"pnpm typecheck"}', "Done in 9.8s"],
        ["cc", "타입 검사를 통과했어요. 다음 일을 기다려요."],
      ]),
      [S.crew1]: log("c1", base, 60, [
        ["me", "모임 사진첩 칸을 만들어 줘"],
        ["tool", "Write", "src/pages/album.tsx", '{"file_path":"src/pages/album.tsx"}', "새 파일 86줄"],
        ["cc", "사진첩 칸을 붙였어요. 미리 보기 주소에서 확인해 보세요."],
      ]),
      [S.crew2]: log("c2", base, 320, [
        ["me", "주말 모임 신청 폼 만들어 줘"],
        ["tool", "Bash", "pnpm test", '{"command":"pnpm test"}', "Tests  14 passed (14)"],
        ["cc", "신청 폼을 만들고 시험을 통과했어요."],
        ["note", "세션이 끝났어요"],
      ]),
    },
    docs: {
      [OTTO_REPO]: { items: ottoDocs.map(([d]) => d), texts: Object.fromEntries(ottoDocs.map(([d, t]) => [d.path, t])) },
      [CREW_REPO]: { items: crewDocs.map(([d]) => d), texts: Object.fromEntries(crewDocs.map(([d, t]) => [d.path, t])) },
    },
    statusDocs: { [OTTO_REPO]: CURRENT_MD, [CREW_REPO]: crewDocs[0]![1] },
    perms: [
      {
        reqId: "demo-perm-0001",
        sessionId: S.otto1,
        cwd: OTTO_REPO,
        toolName: "Bash",
        toolInput: { command: "rm -rf apps/web/dist && pnpm --filter web build", description: "빌드 폴더를 비우고 새로 만들기" },
      },
    ],
  };
}
