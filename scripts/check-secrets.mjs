// 커밋 전 비밀값 점검: git 에 올라갈(스테이징된) 파일에서 토큰처럼 보이는 문자열을 찾는다.
// 사용: pnpm check-secrets  (커밋 직전에 실행)
import { execFileSync } from "node:child_process";

const files = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

const patterns = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/, "Anthropic 키/토큰"],
  [/^CLAUDE_CODE_OAUTH_TOKEN[ \t]*=[ \t]*[^\s#]+/m, "CLAUDE_CODE_OAUTH_TOKEN 값"],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, "Google OAuth client secret"],
  [/1\/\/0[A-Za-z0-9_-]{20,}/, "Google refresh token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "개인 키"],
  [/"AccountTag"\s*:/, "cloudflared 터널 자격 증명"],
];

let bad = 0;
for (const f of files) {
  if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example")) {
    console.error(`✗ ${f}: .env 파일은 커밋 금지`);
    bad++;
    continue;
  }
  let text;
  try {
    text = execFileSync("git", ["show", `:${f}`], { encoding: "utf8", maxBuffer: 1 << 26 });
  } catch {
    continue;
  }
  for (const [re, label] of patterns) {
    if (re.test(text)) {
      console.error(`✗ ${f}: ${label} 의심`);
      bad++;
    }
  }
}
if (bad) process.exit(1);
console.log(`✓ 스테이징된 파일 ${files.length}개 — 비밀값 의심 없음`);
