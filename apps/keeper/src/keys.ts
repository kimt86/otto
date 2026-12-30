// 키 이름 → 터미널이 보내는 바이트. 이름은 herdr send_keys 와 같은 것(enter·esc·up …)이고 대소문자를 가리지 않는다.
const CURSOR: Record<string, string> = { up: "A", down: "B", right: "C", left: "D", home: "H", end: "F" };
const TILDE: Record<string, number> = { insert: 2, delete: 3, pageup: 5, pagedown: 6, f5: 15, f6: 17, f7: 18, f8: 19, f9: 20, f10: 21, f11: 23, f12: 24 };
const SS3: Record<string, string> = { f1: "P", f2: "Q", f3: "R", f4: "S" };
const PLAIN: Record<string, string> = { enter: "\r", return: "\r", esc: "\x1b", escape: "\x1b", tab: "\t", backspace: "\x7f", space: " " };
const MODS: Record<string, number> = { shift: 1, alt: 2, option: 2, meta: 2, ctrl: 4, control: 4 };

/** 모르는 이름이면 null. app: 커서 키 응용 모드(DECCKM) */
export function keyBytes(key: string, app: boolean): string | null {
  if ([...key].length === 1) return key;
  let rest = key.toLowerCase();
  let mod = 0;
  for (;;) {
    const m = /^([a-z]+)[+-](.+)$/.exec(rest);
    const bit = m ? MODS[m[1]!] : undefined;
    if (!m || bit === undefined) break;
    mod |= bit;
    rest = m[2]!;
  }
  if (rest in CURSOR) return mod ? `\x1b[1;${mod + 1}${CURSOR[rest]}` : `\x1b${app ? "O" : "["}${CURSOR[rest]}`;
  if (rest in TILDE) return `\x1b[${TILDE[rest]}${mod ? `;${mod + 1}` : ""}~`;
  if (rest in SS3) return mod ? `\x1b[1;${mod + 1}${SS3[rest]}` : `\x1bO${SS3[rest]}`;
  if (rest === "tab" && mod & 1) return `${mod & 2 ? "\x1b" : ""}\x1b[Z`;
  let s: string | undefined = PLAIN[rest];
  if (s === undefined) {
    if (!mod || [...rest].length !== 1) return null;
    s = mod & 1 ? rest.toUpperCase() : rest;
  }
  if (mod & 4) {
    if (s === " " || s === "@") s = "\0";
    else if (/^[a-zA-Z[\\\]^_]$/.test(s)) s = String.fromCharCode(s.toUpperCase().charCodeAt(0) & 0x1f);
    else if (s !== "\r" && s !== "\x1b") return null;
  }
  return mod & 2 ? `\x1b${s}` : s;
}

/** 하나라도 모르면 던지지 않고 그 이름을 돌려준다(아무것도 쓰지 않게) */
export function keysToBytes(keys: readonly string[], app: boolean): { bytes: string } | { bad: string } {
  let bytes = "";
  for (const k of keys) {
    const b = keyBytes(k, app);
    if (b === null) return { bad: k };
    bytes += b;
  }
  return { bytes };
}
