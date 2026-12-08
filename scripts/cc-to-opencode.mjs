#!/usr/bin/env node
// Claude Code 세션 → opencode 로 옮겨 이어 하기(2026-11-04 사용자 「opencode 모드로 바꾸고 명령하면 그 세션 내용을 옮기고 명령을 전달」 — 1단계 시험 스크립트).
// Claude Code 기록(~/.claude/projects/*/<세션 ID>.jsonl)을 읽어 「앞 대화」 글 하나로 정리하고, opencode serve 의 HTTP 입구로
//   1) 새 세션(그 세션의 작업 폴더, 고른 모델) → 2) 앞 대화를 synthetic 으로 넣기(resume:false — 모델은 안 부름) → 3) 명령 보내기.
// 그대로 옮기지 못하는 것: thinking, 도구 결과 원문(앞부분만), 첨부 그림. 마지막 압축(compact_boundary) 뒤부터만 — 그 앞은 압축 요약 줄로.
// opencode API 는 2.2.5 실측(GET /openapi.json, 서버가 스스로 「Experimental」이라 적음 — 판이 바뀌면 깨질 수 있다).
//   node scripts/cc-to-opencode.mjs <세션 ID> [--model openrouter/deepseek/deepseek-v4.1-flash] [--safe] [--dry] [--wait] "명령"
//   서버 주소 OPENCODE_URL(기본 http://127.0.0.1:4096), 암호 OPENCODE_SERVER_PASSWORD 또는 --pass-file <파일>(사용자 이름 opencode)
//   --safe: 읽기만 허용, 쉘·고치기 등은 물어봄(ask — 답은 POST /api/session/<id>/permission/<요청>/reply)
//   --dry: 서버에 안 보내고 옮길 글의 크기·앞부분만 보여 준다. 명령을 비우면 앞 대화만 넣는다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
// 기록 → 넘길 글은 core 와 같은 함수를 쓴다(apps/core/src/cc/opencode-handoff.ts — 11-04 core 로 옮김)
import { DEFAULT_MODEL, MAX_CHARS, SAFE_PERMISSIONS, findTranscript, handoffText, modelRef, readTurns } from "../apps/core/src/cc/opencode-handoff.ts";

export { DEFAULT_MODEL, MAX_CHARS, SAFE_PERMISSIONS, findTranscript, handoffText, modelRef, readTurns };

const fail = (m) => {
  throw new Error(m);
};

/** opencode serve 에 보내기 */
export async function migrate({ url, password, model, sessionId, file, command, wait, permissions, fetchImpl = fetch }) {
  const { cwd, turns } = readTurns(readFileSync(file, "utf8").split("\n"));
  if (!turns.length) fail("옮길 대화가 없습니다");
  const text = handoffText({ cwd, turns }, sessionId);
  const auth = password ? { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}` } : {};
  const call = async (p, body) => {
    const r = await fetchImpl(`${url}${p}`, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify(body ?? {}) });
    const t = await r.text();
    if (!r.ok) fail(`opencode ${p} ${r.status}: ${t.slice(0, 300)}`);
    return t ? JSON.parse(t) : null;
  };
  const created = await call("/api/session", {
    title: `Claude Code ${sessionId.slice(0, 8)} 이어서`,
    model: modelRef(model),
    ...(cwd ? { location: { directory: cwd } } : {}),
    metadata: { from: "claude-code", claudeSessionId: sessionId },
    ...(permissions ? { permissions } : {}),
  });
  const ocId = created?.data?.id ?? created?.id;
  if (!ocId) fail(`세션 ID 를 못 받았습니다: ${JSON.stringify(created).slice(0, 200)}`);
  await call(`/api/session/${ocId}/synthetic`, { text, resume: false, metadata: { kind: "claude-code-handoff" } });
  if (command?.trim()) await call(`/api/session/${ocId}/prompt`, { text: command.trim() });
  if (command?.trim() && wait) await call(`/api/experimental/session/${ocId}/wait`, {});
  return { ocId, cwd, chars: text.length, turns: turns.length };
}

function parse(argv) {
  const o = { model: DEFAULT_MODEL, dry: false, wait: false, safe: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry") o.dry = true;
    else if (argv[i] === "--wait") o.wait = true;
    else if (argv[i] === "--safe") o.safe = true;
    else if (argv[i] === "--model" || argv[i] === "--pass-file") {
      if (argv[i + 1] === undefined) fail(`${argv[i]} 뒤에 값이 필요합니다`);
      o[argv[i] === "--model" ? "model" : "passFile"] = argv[++i];
    } else rest.push(argv[i]);
  }
  return { o, rest };
}

async function main() {
  const { o, rest } = parse(process.argv.slice(2));
  const [sessionId, ...cmd] = rest;
  if (!sessionId) {
    console.log('쓰는 법: cc-to-opencode.mjs <Claude 세션 ID> [--model provider/model] [--safe] [--dry] [--wait] [--pass-file 파일] "명령"');
    return;
  }
  const file = findTranscript(sessionId);
  if (o.dry) {
    const t = readTurns(readFileSync(file, "utf8").split("\n"));
    const text = handoffText(t, sessionId);
    console.log(`기록 ${file}\n작업 폴더 ${t.cwd}\n칸 ${t.turns.length}개 · 글 ${text.length}자\n--- 앞부분 ---\n${text.slice(0, 1500)}`);
    return;
  }
  const password = o.passFile ? readFileSync(o.passFile, "utf8").trim() : process.env.OPENCODE_SERVER_PASSWORD;
  const url = (process.env.OPENCODE_URL ?? "http://127.0.0.1:4096").replace(/\/+$/, "");
  const r = await migrate({ url, password, model: o.model, sessionId, file, command: cmd.join(" "), wait: o.wait, ...(o.safe ? { permissions: SAFE_PERMISSIONS } : {}) });
  console.log(`옮겼습니다: opencode 세션 ${r.ocId} · 칸 ${r.turns}개 · 글 ${r.chars}자 · 작업 폴더 ${r.cwd}\n이어 보기: opencode attach ${url} --session ${r.ocId}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`실패: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
