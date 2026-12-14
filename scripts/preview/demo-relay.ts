// 미리 보기 가짜 relay 파일(<dataDir>/demo-relay.json)의 내용 — core cc/demo-relay.ts 가 읽어 세션 화면·방 문서 띠를 채운다.
// 대화 기록·문서는 지어낸 것이다(실제 사람·계정 없음).
import type { DemoRelayFixture } from "../../apps/core/src/cc/demo-relay.ts";
import type { DocItem, TranscriptItem } from "../../packages/shared/src/index.ts";
import { DEFAULT_TIME_ZONE, localDay } from "../../packages/shared/src/tz.ts";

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

const CURRENT_MD = `# CURRENT — 마지막 갱신 2026-12-09

## 요약
오늘·계획·기록 세 화면을 새 디자인 언어로 다시 짜는 중.
기록 화면 시안 두 개 중 고를 차례.

## 진행 중
### 기록 화면 · 시안
- 지금: 타임라인형·카드형 시안 비교
- 다음: 고른 쪽으로 다듬기
- 자세히: docs/record-drafts.md

### 오늘 화면 · 움직임
- 지금: 줄이 들어올 때 rise 한 가지로 맞추는 중
- 다음: 지금 선이 내려가는 순간 다듬기
- 자세히: worklog/

## 남은 일
- 들은 것 화면 와이어
- 어두운 테마 대비 다시 재기

## 사용자가 답해야 하는 것
- 기록 화면을 타임라인형으로 갈지(추천: 타임라인형 — 하루를 읽는 느낌이 산다)
`;

const NOTES_MD = `# NOTES

오래 갈 사실만 적는다 — 100줄 상한.

## 결정
- [2026-12-02] 상자 대신 여백과 1px 괘선으로만 나눈다 — docs/record-drafts.md
- [2026-12-05] 숫자는 어디서나 tabular-nums — worklog/2026-12-05.md
- [2026-12-08] 움직임은 rise·settle·land 셋만 쓴다

## 기준값
- [2026-12-06] 첫 화면 글꼴 전송량 0.8MB(명조 표제가 많은 화면) — research/2026-12-06-글꼴/측정.md
- [2026-12-07] 폰 첫 화면 그리기 420ms

## 함정
- [2026-12-04] 헤드리스 Chrome 은 열린 SSE 때문에 시간 예산이 끝나지 않는다 — research/2026-12-06-글꼴/
`;

const RESEARCH_PLAN = `# 글꼴 세 벌 견주기

명조 둘과 고딕 하나를 함께 쓸 때 첫 화면이 얼마나 무거워지는지 잰다.

## 잰 것
- Noto Serif KR 10조각
- Newsreader 1조각
- Wanted Sans 14조각

## 알아낸 것
조각은 화면에 나온 글자 범위만 받는다. 두 번째부터는 서비스 워커가 담아 둔 것을 쓴다.
`;

const README_MD = `# otto-ui

하루를 읽는 앱의 새 얼굴. 종이와 먹, 인주 한 색.

## 띄우기
\`pnpm dev\` 뒤 http://localhost:5173 을 연다.

## 폴더
- \`apps/web\` — 화면
- \`docs/\` — 설계와 결정
`;

const WORKLOG_MD = `# 12-09 작업 일지

## 한 줄 답
오늘 화면 등장 움직임을 rise 한 가지로 맞췄다.

- 카드 그림자 없앰
- 줄마다 30ms 차
`;

const CODE_FILES: Record<string, string> = {
  "package.json": `{
  "name": "otto-ui",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "pnpm --filter web dev",
    "build": "pnpm --filter web build",
    "test": "vitest run",
    "typecheck": "tsc -b"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^2.1.0"
  }
}
`,
  "apps/web/index.html": `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>otto-ui</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  "apps/web/vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 화면 글꼴은 woff2 조각만 싣는다
export default defineConfig({
  plugins: [react()],
  build: { target: "es2022", assetsInlineLimit: 0 },
  server: { port: 5173 },
});
`,
  "apps/web/src/main.tsx": `import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./tokens.css";

createRoot(document.getElementById("root")!).render(<App />);
`,
  "apps/web/src/tokens.css": `:root {
  --paper: #f6f1e7;
  --ink: #1f1b16;
  --ink-3: #8a8276;
  --seal: #c8553d;
  --rule: rgba(31, 27, 22, 0.12);
}
`,
};

/** 경로 → 글 목록으로 폴더 목록(「모든 파일」)을 엮는다: 폴더 먼저, 이름 순 */
export function dirsOf(texts: Record<string, string>): Record<string, { name: string; dir: boolean; size: number }[]> {
  const out = new Map<string, Map<string, { name: string; dir: boolean; size: number }>>();
  const at = (dir: string) => out.get(dir) ?? out.set(dir, new Map()).get(dir)!;
  for (const [p, t] of Object.entries(texts)) {
    const parts = p.split("/");
    parts.forEach((name, i) => {
      const dir = parts.slice(0, i).join("/");
      const last = i === parts.length - 1;
      at(dir).set(name, { name, dir: !last, size: last ? Buffer.byteLength(t) : 0 });
    });
  }
  return Object.fromEntries(
    [...out].map(([dir, m]) => [dir, [...m.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))]),
  );
}

function doc(path: string, kind: DocItem["kind"], text: string, minsAgo: number, base: number, o: { date?: string; summary?: string } = {}): [DocItem, string] {
  const title = /^# (.+)$/m.exec(text)?.[1] ?? null;
  return [
    { path, kind, size: Buffer.byteLength(text), mtime: new Date(base - minsAgo * 60_000).toISOString(), date: o.date ?? null, title, summary: o.summary ?? null, mime: "text/markdown", binary: false },
    text,
  ];
}

export function demoRelay(base: number, tz: string = DEFAULT_TIME_ZONE): DemoRelayFixture {
  const today = localDay(base, tz);
  const ottoDocs = [
    doc("CURRENT.md", "state", CURRENT_MD, 30, base),
    doc("docs/record-drafts.md", "notes", DESIGN_MD, 50, base),
    doc(`worklog/${today}.md`, "worklog", WORKLOG_MD, 5, base, { date: today, summary: "오늘 화면 등장 움직임을 rise 한 가지로 맞췄다." }),
    doc("NOTES.md", "notes", NOTES_MD, 240, base),
    doc("CLAUDE.md", "rule", "# 작업 규칙\n\n- 문서는 한국어, 식별자는 영어.\n- 시험이 통과한 것만 올린다.\n", 600, base),
    doc("README.md", "other", README_MD, 2000, base),
    doc("worklog/2026-12-08.md", "worklog", "# 지금 선 그리기\n\n## 한 줄 답\n지금 시각에 인주 1px 선을 걸고 분마다 옮긴다.\n\n## 무엇을 했나\n- 하루 줄에 지금 선을 넣음\n- 지난 일은 ink-3 로 가라앉힘\n", 1500, base, { date: "2026-12-08", summary: "지금 시각에 인주 1px 선을 걸었다." }),
    doc("worklog/2026-12-05.md", "worklog", "# 숫자 글꼴 맞추기\n\n## 한 줄 답\n숫자는 어디서나 tabular-nums 로 맞췄다.\n", 5800, base, { date: "2026-12-05", summary: "숫자는 어디서나 tabular-nums." }),
    doc("research/2026-12-06-글꼴/계획.md", "research", RESEARCH_PLAN, 4300, base, { date: "2026-12-06" }),
    doc("research/2026-12-06-글꼴/측정.md", "research", "# 측정\n\n| 글꼴 | 조각 | 바이트 |\n|---|---|---|\n| Noto Serif KR | 10 | 382,124 |\n| Newsreader | 1 | 132,000 |\n| Wanted Sans | 14 | 297,520 |\n", 4200, base, { date: "2026-12-06" }),
  ];
  // 문서 목록 밖 파일(「모든 파일」에서 열림 — JSON·코드도 글 보기)
  const ottoTexts: Record<string, string> = { ...Object.fromEntries(ottoDocs.map(([d, t]) => [d.path, t])), ...CODE_FILES };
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
      [OTTO_REPO]: { items: ottoDocs.map(([d]) => d), texts: ottoTexts },
      [CREW_REPO]: { items: crewDocs.map(([d]) => d), texts: Object.fromEntries(crewDocs.map(([d, t]) => [d.path, t])) },
    },
    memos: {
      [OTTO_REPO]: {
        "다음에 할 일.md": "# 다음에 할 일\n\n- [x] 기록 화면 시안 두 개 만들기\n- [ ] 타임라인형으로 갈지 정하기\n- [ ] 지금 선 움직임 다듬기\n- [ ] 어두운 테마 대비 다시 재기\n\n> 저녁판으로 넘어갈 때 종이가 먹지로 바뀌는 순간을 한 번 더 본다.\n",
        "회의 메모.md": "# 회의 메모 — 12월 9일\n\n오늘 화면은 **하루를 읽는** 느낌이 먼저다. 숫자는 크게 하나만.\n\n## 정한 것\n- 카드 그림자를 없앤다\n- 줄마다 30ms 차로 들어온다\n",
        "링크 모음.md": "# 링크 모음\n\n- 글꼴 견본: research/2026-12-06-글꼴/계획.md\n- 색 대비 계산은 node 로 다시 잰다\n",
      },
    },
    // 「모든 파일」: 글이 있는 파일로만 폴더를 엮는다 — 목록에 보이는 파일은 모두 열린다
    dirs: { [OTTO_REPO]: dirsOf(ottoTexts) },
    liveEdits: { [OTTO_REPO]: { [`worklog/${today}.md`]: "- (세션이 방금 덧붙임) 저녁판 대비를 다시 쟀다\n" } },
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
