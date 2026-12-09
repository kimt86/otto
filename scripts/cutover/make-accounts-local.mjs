// C3-1: 실제 Claude 계정 목록 config/accounts.local.json(커밋 금지 — .gitignore)을 모모 config/accounts.json(읽기만)에서 만든다.
// id·email·auto 는 그대로, keychain 이름만 momo.claude-oauth-token → otto-claude-oauth-token, momo.claude-token.<id> → otto-claude-token-<id>.
// 이미 있으면 쓰지 않는다. 실제 id·메일은 출력하지 않는다.
// 쓰는 법: node scripts/cutover/make-accounts-local.mjs ~/Projects/momo/config/accounts.json config/accounts.local.json
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const [src, dst] = process.argv.slice(2);
if (existsSync(dst)) { console.log("이미 있음 — 안 씀"); process.exit(1); }
const m = JSON.parse(readFileSync(src, "utf8"));
const kc = (k, id) => k === "momo.claude-oauth-token" ? "otto-claude-oauth-token" : k === `momo.claude-token.${id}` ? `otto-claude-token-${id}` : (() => { throw new Error("모르는 keychain 이름 꼴"); })();
const accounts = (m.accounts ?? []).map((a) => ({ id: a.id, email: a.email, keychain: kc(a.keychain, a.id) }));
const out = { _설명: "실제 Claude 계정 목록(커밋 금지 — .gitignore). ~/Projects/momo/config/accounts.json 에서 만듦(C3-1): id·email·auto 그대로, keychain 이름만 otto-*. 형식은 config/accounts.json 과 같다.", ...(m.auto ? { auto: { primary: m.auto.primary, fallback: m.auto.fallback } } : {}), accounts };
writeFileSync(dst, JSON.stringify(out, null, 2) + "\n", { mode: 0o600 });
console.log(`계정 ${accounts.length}개, auto ${m.auto ? "있음" : "없음"}, keychain 이름 꼴: ${accounts.map((a) => a.keychain.replace(a.id, "<id>")).join(" · ")}`);
console.log("auto 키:", Object.keys(m.auto ?? {}).join(","), "· 모모 최상위 키:", Object.keys(m).join(","));
