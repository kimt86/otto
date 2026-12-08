// 비밀 보관함 화면의 데이터 흐름(U39 — 모모 nanalog/lib/vault/vault.ts + vault-app.tsx 의 셈을 OTTO API 로).
// 화면 밖 함수로 떼어 가짜 API 로 시험한다(apps/web 시험에는 DOM 이 없다 — 단추 일은 이 함수들을 바로 부른다).
// 안전 규칙: 목록은 값 없이 오고(GET /api/vault), 값은 사용자가 「보기」를 누를 때만 POST /api/vault/:id/reveal 로 받는다(부를 때마다 감사 vault.read).
//   찾기는 이름·태그만(값·계정·메모는 목록에 오지 않는다), 값은 주소·console·오류 글에 싣지 않는다.
import { VaultUnavailableError, vaultApi, type VaultApi, type VaultInputBody, type VaultKind, type VaultMeta, type VaultSecretItem } from "../extra-api.ts";

export const MASK = "••••••••";
/** 「보기」는 이 시간 뒤 다시 가린다 */
export const REVEAL_MS = 20_000;
export const COPIED_MS = 2_000;

export type VaultLoad = { phase: "ready"; items: VaultMeta[] } | { phase: "unavailable"; reason: string; message: string; guide: string };

/** 열쇠 없음(503) 안내 — 서버 글(message)이 까닭, 여기는 사용자가 할 일 */
export function unavailableGuide(reason: string): string {
  switch (reason) {
    case "no_key":
      return "맥 터미널에서 `node scripts/vault-key.mjs` 로 열쇠를 만들거나, 이미 복구 문구가 있으면 `node scripts/vault-key.mjs --import` 로 되살리세요. 열쇠가 생기면 다시 열어 보세요.";
    case "bad_key":
    case "wrong_key":
      return "Keychain 의 보관함 열쇠가 처음 만든 열쇠와 달라요. 그 열쇠의 복구 문구로 `node scripts/vault-key.mjs --import` 를 해 주세요.";
    case "decrypt_failed":
      return "저장된 값을 열지 못했어요. 열쇠가 바뀌었거나 보관함 파일이 상했을 수 있어요 — 복구 문구와 백업을 확인해 주세요.";
    default:
      return "맥의 Keychain(otto-vault-key)에서 열쇠를 읽지 못했어요. 맥 잠금과 Keychain 접근을 확인한 뒤 다시 열어 보세요.";
  }
}

/** 목록 읽기 — 열쇠 없음(503)은 오류가 아니라 안내 상태 */
export async function loadVault(api: Pick<VaultApi, "list"> = vaultApi): Promise<VaultLoad> {
  try {
    return { phase: "ready", items: (await api.list()).items };
  } catch (e) {
    if (e instanceof VaultUnavailableError) return { phase: "unavailable", reason: e.reason, message: e.message, guide: unavailableGuide(e.reason) };
    throw e;
  }
}

/** 「보기」 — 값 읽기 API 를 부른다(감사 로그가 남는다) */
export async function revealSecret(id: number, api: Pick<VaultApi, "reveal"> = vaultApi): Promise<VaultSecretItem> {
  return (await api.reveal(id)).item;
}

export const tagsOf = (items: VaultMeta[]): string[] => [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, "ko"));

/** 찾기(이름·태그만 — 값은 목록에 없다) · 태그 거르기 · 이름순 */
export function filterItems(items: VaultMeta[], q: string, tag: string | null): VaultMeta[] {
  const needle = q.trim().toLowerCase();
  return items
    .filter((i) => (!tag || i.tags.includes(tag)) && (!needle || [i.title, ...i.tags].some((s) => s.toLowerCase().includes(needle))))
    .sort((a, b) => a.title.localeCompare(b.title, "ko"));
}

/** 입력 판의 칸들(글자 그대로) */
export interface SecretFields {
  title: string;
  kind: VaultKind;
  account: string;
  value: string;
  note: string;
  tags: string[];
  date: string;
}

/** 있던 비밀(값을 읽은 것) → 입력 판 처음 값. 새 비밀은 적은 날 = 오늘 */
export function fieldsOf(item: VaultSecretItem | null, today: string): SecretFields {
  if (!item) return { title: "", kind: "password", account: "", value: "", note: "", tags: [], date: today };
  return { title: item.title, kind: item.kind, account: item.account, value: item.value, note: item.note, tags: item.tags, date: item.date ?? "" };
}

/** 검사 — 까닭 글 목록(비면 통과). 새 비밀은 값도 꼭 */
export function validateSecret(f: SecretFields, isNew: boolean): string[] {
  const errs: string[] = [];
  if (!f.title.trim()) errs.push("이름(서비스)을 적어 주세요");
  if (isNew && !f.value) errs.push("값을 적어 주세요");
  if (f.date && !/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errs.push("적은 날은 날짜로 적어 주세요");
  return errs;
}

/** 바뀐 칸만(값·계정·메모도 바뀐 것만 — 안 바뀐 비밀을 다시 보내지 않는다) */
export function changedFields(before: SecretFields, after: SecretFields): VaultInputBody {
  const out: VaultInputBody = {};
  if (after.title.trim() !== before.title) out.title = after.title.trim();
  if (after.kind !== before.kind) out.kind = after.kind;
  if (after.account !== before.account) out.account = after.account;
  if (after.value !== before.value) out.value = after.value;
  if (after.note !== before.note) out.note = after.note;
  if (after.tags.join("\n") !== before.tags.join("\n")) out.tags = after.tags;
  if (after.date !== before.date) out.date = after.date || null;
  return out;
}

/** 저장 — 새 비밀은 POST 한 번, 있던 비밀은 바뀐 칸만 PATCH(바뀐 게 없으면 서버에 가지 않는다). 까닭 글(검사 실패)을 돌려주고, 저장했으면 null */
export async function saveSecret(item: VaultSecretItem | null, f: SecretFields, api: Pick<VaultApi, "create" | "patch"> = vaultApi): Promise<string[] | null> {
  const errs = validateSecret(f, !item);
  if (errs.length) return errs;
  if (!item) {
    await api.create({ title: f.title.trim(), kind: f.kind, account: f.account, value: f.value, note: f.note, tags: f.tags, ...(f.date ? { date: f.date } : {}) });
    return null;
  }
  const patch = changedFields(fieldsOf(item, ""), f);
  if (Object.keys(patch).length) await api.patch(item.id, patch);
  return null;
}
