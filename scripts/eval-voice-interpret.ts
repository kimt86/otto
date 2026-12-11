// 음성 조작 말 풀기 평가(O-37 V3, CI 에서 돌리지 않음 — 실제 모델 호출 12번).
// 미리 보기 오늘 화면(넓은 1440, seed.ts 가짜 데이터)에서 뽑은 누를 것 57개(scripts/preview/voice-targets-today.json)에
// 규칙이 못 읽는 말 12마디를 풀게 하고 정답(여럿이면 그 가운데 하나)과 걸린 시간을 센다.
//   node scripts/eval-voice-interpret.ts [--model haiku]
// 열쇠: 환경의 CLAUDE_CODE_OAUTH_TOKEN, 없으면 Claude Code 로그인(값은 출력·저장하지 않는다). 데이터는 읽지 않는다.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { askOnce } from "../apps/core/src/agent/ask.ts";
import { OpenAsk } from "../apps/core/src/agent/open-ask.ts";
import { interpret, SYSTEM } from "../apps/core/src/voice/interpret.ts";
const model = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1]! : "haiku";
const cwd = mkdtempSync(path.join(tmpdir(), "otto-voice-eval-"));
// --open N: 열어 둔 세션(OpenAsk, N 번 묻고 새 세션)으로 — 첫 물음 전에 warm 하고 기다린다
const openN = process.argv.includes("--open") ? Number(process.argv[process.argv.indexOf("--open") + 1]) : 0;
const open = openN ? new OpenAsk({ model, cwd, env: { ...process.env }, system: SYSTEM, maxAsks: openN, effort: "low", warmPrompt: '말: "준비"\n{"do":"none"} 로만 답하세요' }) : null;
if (open) await open.ask('말: "준비"\n{"do":"none"} 로만 답하세요', 30_000).catch(() => "");
const targets = JSON.parse(readFileSync(new URL("./preview/voice-targets-today.json", import.meta.url), "utf8")) as { i: number; label: string }[];
const ok = (...xs: string[]) => xs;
const CASES: [string, string[]][] = [
  ["러닝 크루 거 열어 봐", ok("click:8", "click:47", "choose:8,47", "choose:47,8")],
  ["이사 준비 프로젝트 보여줘", ok("click:9", "click:48", "choose:9,48", "choose:48,9")],
  ["가족 사진 열어", ok("click:11")],
  ["알림 확인할래", ok("go:알림함", "click:14")],
  ["영양제 먹었어", ok("click:28", "click:29")],
  ["사용량 보여 줘", ok("click:15")],
  ["내일 세 시 치과 넣어 줘", ok("none")],
  ["오늘 날씨 어때", ok("none")],
  ["좀 더 밑으로", ok("scroll:down")],
  ["아까 화면으로", ok("back")],
  ["밀린 거 정리해 달라고 해", ok("click:53", "none")],
  ["목표 전부 다 보고 싶어", ok("click:44", "go:계획", "choose:41,42,43,44")],
];
let right = 0;
const ms: number[] = [];
for (const [text, want] of CASES) {
  const t0 = Date.now();
  let got = "error";
  try {
    const r = await interpret({ text, where: "#/today", targets }, (s, p) => (open ? open.ask(p, 30_000) : askOnce({ model, cwd, env: { ...process.env }, timeoutMs: 30_000, effort: "low" }, s, p)));
    got = r.do === "go" ? `go:${r.place}` : r.do === "click" ? `click:${r.i}` : r.do === "scroll" ? `scroll:${r.how}` : r.do === "none" ? "none" : r.do === "choose" ? `choose:${r.is.join(",")}` : r.do;
  } catch (e) {
    got = `error:${String(e).slice(0, 60)}`;
  }
  const d = Date.now() - t0;
  ms.push(d);
  const pass = want.includes(got);
  if (pass) right++;
  console.log(`${pass ? "O" : "X"} ${d}ms ${JSON.stringify(text)} → ${got} (정답 ${want.join("|")})`);
}
ms.sort((a, b) => a - b);
open?.close();
console.log(`${open ? `열어 둔 세션(${openN}번마다 새로)` : "askOnce"} · 맞음 ${right}/${CASES.length}, 시간 중앙값 ${ms[Math.floor(ms.length / 2)]}ms, 최대 ${ms.at(-1)}ms`);
