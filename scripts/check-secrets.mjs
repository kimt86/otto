// 커밋 전 비밀값·개인 정보 점검: git 에 올라갈(스테이징된) 파일과 커밋 메시지에서
// 토큰처럼 보이는 문자열, 개인 메일·휴대폰 번호, 개인 낱말(이름·계정 id 등)을 찾는다.
// 사용: pnpm check-secrets                 (스테이징된 파일)
//       node scripts/check-secrets.mjs --message <파일>   (커밋 메시지 — commit-msg hook)
//       node scripts/check-secrets.mjs --tracked          (추적 중인 모든 파일 — 공개 전 점검)
// 개인 낱말 목록은 저장소 밖에 둔다(목록 자체가 개인 정보): ~/.config/otto/private-words.txt
// (한 줄에 하나, # 은 주석. OTTO_PRIVATE_WORDS 로 경로를 바꿀 수 있다.) 없으면 그 검사만 건너뛴다.
// hook 켜기: git config core.hooksPath .githooks
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const secretPatterns = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/, "Anthropic 키/토큰"],
  [/^CLAUDE_CODE_OAUTH_TOKEN[ \t]*=[ \t]*[^\s#]+/m, "CLAUDE_CODE_OAUTH_TOKEN 값"],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, "Google OAuth client secret"],
  [/1\/\/0[A-Za-z0-9_-]{20,}/, "Google refresh token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "개인 키"],
  [/"AccountTag"\s*:/, "cloudflared 터널 자격 증명"],
];

// 시험 자료에 써도 되는 가짜 메일·번호.
const FAKE_MAIL = /^(me|you|other|user|owner|test|someone|a|b|friend)@/;
const FAKE_PHONE = /^01[016789]-?(1234|0000)-?(5678|0000)$/;
const MAIL_RE = /[A-Za-z0-9._%+-]+@(gmail|naver|daum|hanmail|kakao|icloud|nate)\.(com|net)/g;
const PHONE_RE = /(?<![0-9A-Za-z])01[016789]-[0-9]{3,4}-[0-9]{4}(?![0-9])/g;

function privateWords() {
  const path = process.env.OTTO_PRIVATE_WORDS || join(homedir(), ".config", "otto", "private-words.txt");
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

const words = privateWords();

/** text 에서 걸리는 것들의 이름을 돌려준다(값은 내지 않는다 — 로그에 개인 정보를 남기지 않게). */
export function findings(text) {
  const out = [];
  for (const [re, label] of secretPatterns) if (re.test(text)) out.push(`${label} 의심`);
  const mails = [...text.matchAll(MAIL_RE)].map((m) => m[0]).filter((m) => !FAKE_MAIL.test(m));
  if (mails.length) out.push(`개인 메일 주소 ${mails.length}곳(가짜는 me@·other@·user@ 등으로)`);
  const phones = [...text.matchAll(PHONE_RE)].map((m) => m[0]).filter((p) => !FAKE_PHONE.test(p));
  if (phones.length) out.push(`휴대폰 번호 ${phones.length}곳(가짜는 010-1234-5678)`);
  const hit = words.filter((w) => text.includes(w)).length;
  if (hit) out.push(`개인 낱말 ${hit}개(목록: ~/.config/otto/private-words.txt)`);
  return out;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 });
}

const args = process.argv.slice(2);
let bad = 0;

if (args[0] === "--message") {
  const msg = readFileSync(args[1], "utf8")
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n");
  for (const f of findings(msg)) {
    console.error(`✗ 커밋 메시지: ${f}`);
    bad++;
  }
  if (bad) process.exit(1);
  process.exit(0);
}

const tracked = args[0] === "--tracked";
// -z: 한글 이름 파일도 따옴표·이스케이프 없이 받는다.
const files = (tracked ? git(["ls-files", "-z"]) : git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACM"]))
  .split("\0")
  .filter(Boolean);

for (const f of files) {
  if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example")) {
    console.error(`✗ ${f}: .env 파일은 커밋 금지`);
    bad++;
    continue;
  }
  let text;
  try {
    text = tracked ? readFileSync(f, "utf8") : git(["show", `:${f}`]);
  } catch {
    continue;
  }
  for (const label of findings(text)) {
    console.error(`✗ ${f}: ${label}`);
    bad++;
  }
}
if (bad) process.exit(1);
console.log(
  `✓ ${tracked ? "추적 중인" : "스테이징된"} 파일 ${files.length}개 — 비밀값·개인 정보 의심 없음` +
    (words.length ? "" : " (개인 낱말 목록 없음 — 그 검사는 건너뜀)"),
);
