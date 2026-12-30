// TOML 글 끝에 hook 을 표([[hooks.<이벤트>]])로 더하고 빼는 순수 함수. 나머지 글자는 건드리지 않는다.
// Codex 가 이 파일을 스스로 고치기도 한다(허락 기록 [hooks.state]) → 우리 표시 줄 사이를 통째로 지우지 않고, 우리가 쓴 덩어리만 글자 그대로 찾아 지운다.
import { isDeepStrictEqual } from "node:util";
import { parse } from "smol-toml";
import { isObj } from "./common.ts";
import { EditError } from "./edit-json.ts";

const OPEN = "# >>> otto-signals";
const OPEN_NL = "# >>> otto-signals (+newline)";
const CLOSE = "# <<< otto-signals";

export function tomlValue(text: string): Record<string, unknown> {
  try {
    return plain(parse(text)) as Record<string, unknown>;
  } catch {
    throw new EditError("broken", "not TOML");
  }
}

/** smol-toml 은 원형(prototype) 없는 객체를 준다 → 견줄 수 있게 보통 객체로 */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  if (!isObj(v) || v instanceof Date) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
}

type Hook = { type: string; command: string; timeout: number };
type Entry = { path: readonly string[]; value: unknown };

function chunk(e: Entry, eol: string): string {
  const h = (e.value as { hooks: [Hook] }).hooks[0];
  // JSON 문자열은 TOML 기본 문자열로도 같은 뜻이다(우리 명령은 ASCII 뿐)
  return [`[[${e.path.join(".")}]]`, `[[${e.path.join(".")}.hooks]]`, `type = ${JSON.stringify(h.type)}`, `command = ${JSON.stringify(h.command)}`, `timeout = ${h.timeout}`, ""].join(eol);
}

export function addToml(text: string, entries: readonly Entry[]): string {
  tomlValue(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const nl = text !== "" && !text.endsWith("\n");
  const out = `${text}${nl ? eol : ""}${nl ? OPEN_NL : OPEN}${eol}${entries.map((e) => chunk(e, eol)).join("")}${CLOSE}${eol}`;
  // 사용자가 hooks = {…} 나 hooks.Stop = […] 로 적어 두었으면 표를 더할 수 없다
  try {
    parse(out);
  } catch {
    throw new EditError("conflict", "hooks");
  }
  return out;
}

export function removeToml(text: string, entries: readonly Entry[], ours: (v: unknown) => boolean): string {
  const before = tomlValue(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let out = text;
  for (const e of entries) {
    const list = at(before, e.path);
    if (!Array.isArray(list)) continue;
    for (const v of list) if (ours(v)) out = out.replace(chunk({ path: e.path, value: v }, eol), () => "");
  }
  if (out === text) return text;
  out = out.replace(`${eol}${OPEN_NL}${eol}`, () => "\u0000").replace(`${OPEN}${eol}`, () => "").replace(`${CLOSE}${eol}`, () => "");
  // 뺀 뒤에 사용자의 글이 이어지면 줄을 붙이지 않는다
  out = out.endsWith("\u0000") ? out.slice(0, -1) : out.replace("\u0000", () => eol);
  return out;
}

export function at(v: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), v);
}

export const same = isDeepStrictEqual;
