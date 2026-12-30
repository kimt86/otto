// 주석 있는 JSON 글에 칸 하나를 더하고 빼는 순수 함수. 나머지 글자는 하나도 건드리지 않는다(다시 찍어 내지 않는다).
import { parseTree, type Node, type ParseError } from "jsonc-parser";

export class EditError extends Error {
  /** broken 읽을 수 없는 파일 · conflict 넣을 자리에 다른 모양이 있음 */
  readonly code: "broken" | "conflict";
  constructor(code: "broken" | "conflict", detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

/** 겹친 이름이 있으면 CLI 마다 다르게 읽는다 → 고치지 않는다 */
function noDuplicates(n: Node): void {
  if (n.type === "object") {
    const names = (n.children ?? []).map((p) => String(p.children![0]!.value));
    if (new Set(names).size !== names.length) throw new EditError("conflict", "duplicate key");
  }
  for (const c of n.children ?? []) noDuplicates(c);
}

export function jsonTree(text: string, strict: boolean): Node {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: !strict, disallowComments: strict });
  if (errors.length || !root || root.type !== "object") throw new EditError("broken", "not a JSON object");
  noDuplicates(root);
  return root;
}

const end = (n: Node) => n.offset + n.length;
const childOf = (obj: Node, key: string): Node | undefined => obj.children?.find((p) => p.children![0]!.value === key)?.children![1];

/** 파일이 쓰는 줄바꿈과 들여쓰기(첫 들여쓴 줄에서) */
function style(text: string): { eol: string; unit: string } {
  return { eol: text.includes("\r\n") ? "\r\n" : "\n", unit: /\n([ \t]+)\S/.exec(text)?.[1] ?? "  " };
}

/** 묶음(객체·배열)의 끝에 하나를 더한 글 */
function append(text: string, box: Node, depth: number, piece: string): string {
  const { eol, unit } = style(text);
  const pad = eol + unit.repeat(depth + 1);
  const body = piece.replaceAll("\n", pad);
  const lastChild = box.children?.at(-1);
  if (lastChild) return `${text.slice(0, end(lastChild))},${pad}${body}${text.slice(end(lastChild))}`;
  const open = box.offset + 1;
  const rest = text.slice(open, end(box) - 1);
  return `${text.slice(0, open)}${pad}${body}${rest.includes("\n") ? "" : eol + unit.repeat(depth)}${text.slice(open)}`;
}

const print = (value: unknown, unit: string) => JSON.stringify(value, null, unit);

/** path 의 배열 끝에 value 를 더하거나(item), path 를 그 이름의 칸으로 더한다(key). 없는 윗칸은 만든다 */
export function addJson(text: string, path: readonly string[], value: unknown, as: "item" | "key", strict: boolean): string {
  const { unit } = style(text);
  let node = jsonTree(text, strict);
  for (let i = 0; i < path.length; i++) {
    if (node.type !== "object") throw new EditError("conflict", path.slice(0, i).join("."));
    const next = childOf(node, path[i]!);
    if (!next) {
      const inner = path.slice(i + 1).reduceRight<unknown>((v, k) => ({ [k]: v }), as === "item" ? [value] : value);
      return append(text, node, i, `${JSON.stringify(path[i])}: ${print(inner, unit)}`);
    }
    node = next;
  }
  if (as === "key" || node.type !== "array") throw new EditError("conflict", path.join("."));
  return append(text, node, path.length, print(value, unit));
}

/** 묶음에서 n 번째를 뺀 글. 앞의 쉼표까지(첫째면 뒤의 쉼표까지) 함께 뺀다. 사이에 있던 사용자의 주석은 남긴다 */
function cut(text: string, box: Node, i: number): string {
  const kids = box.children!;
  const me = kids[i]!;
  const prev = kids[i - 1];
  const next = kids[i + 1];
  if (prev) {
    const gap = text.slice(end(prev), me.offset);
    // 쉼표와 빈칸만 있으면 통째로, 주석이 끼었으면 쉼표 하나만
    if (/^\s*,\s*$/.test(gap)) return text.slice(0, end(prev)) + text.slice(end(me));
    const comma = commaAt(text, end(prev), me.offset);
    return text.slice(0, comma) + text.slice(comma + 1, me.offset).trimEnd() + text.slice(end(me));
  }
  if (next) {
    const gap = text.slice(end(me), next.offset);
    if (/^\s*,\s*$/.test(gap)) return text.slice(0, me.offset) + text.slice(next.offset);
    const comma = commaAt(text, end(me), next.offset);
    return text.slice(0, me.offset) + text.slice(end(me), comma) + text.slice(comma + 1);
  }
  const open = box.offset + 1;
  const close = end(box) - 1;
  let before = text.slice(open, me.offset);
  let after = text.slice(end(me), close).replace(/^\s*,/, "");
  if (!before.trim()) before = "";
  if (!before && !after.trim()) after = "";
  return text.slice(0, open) + before + after + text.slice(close);
}

/** from 부터 주석을 건너뛰며 찾은 쉼표 자리 */
function commaAt(text: string, from: number, to: number): number {
  for (let i = from; i < to; i++) {
    if (text.startsWith("//", i)) i = text.indexOf("\n", i);
    else if (text.startsWith("/*", i)) i = text.indexOf("*/", i) + 1;
    else if (text[i] === ",") return i;
  }
  throw new EditError("broken", "comma not found");
}

/**
 * path 자리에서 우리 것을 모두 뺀 글(없으면 그대로). 우리 것을 빼서 비게 된 윗칸도 뺀다.
 * keep: 비어도 남길 윗칸(원래부터 있던 것) — 「hooks」「hooks.Stop」 꼴
 */
export function removeJson(text: string, path: readonly string[], as: "item" | "key", ours: (v: unknown) => boolean, strict: boolean, keep: ReadonlySet<string> = new Set()): string {
  let out = text;
  /** path 앞 d 칸까지의 묶음들(맨 위 포함). 없으면 null */
  const walk = (d: number): Node[] | null => {
    const boxes: Node[] = [jsonTree(out, strict)];
    for (const k of path.slice(0, d)) {
      const box = boxes.at(-1)!;
      const next = box.type === "object" ? childOf(box, k) : undefined;
      if (!next) return null;
      boxes.push(next);
    }
    return boxes;
  };
  const cutKey = (boxes: Node[]) => {
    const parent = boxes.at(-2)!;
    out = cut(out, parent, parent.children!.findIndex((p) => p.children![1] === boxes.at(-1)));
  };
  if (as === "key") {
    const boxes = walk(path.length);
    if (boxes && ours(valueOf(boxes.at(-1)!))) cutKey(boxes);
    return out;
  }
  for (;;) {
    const box = walk(path.length)?.at(-1);
    const i = box?.type === "array" ? (box.children ?? []).findIndex((c) => ours(valueOf(c))) : -1;
    if (i < 0) break;
    out = cut(out, box!, i);
  }
  if (out === text) return text;
  // 비게 된 윗칸을 안쪽부터(주석이 남아 있으면 사용자의 것이라 둔다)
  for (let d = path.length; d > 0; d--) {
    const boxes = walk(d);
    const box = boxes?.at(-1);
    if (!boxes || !box || box.children?.length || out.slice(box.offset + 1, end(box) - 1).trim() || keep.has(path.slice(0, d).join("."))) break;
    cutKey(boxes);
  }
  return out;
}

/** 노드 → 값(getNodeValue 와 같지만 __proto__ 같은 이름도 제 칸으로) */
export function valueOf(n: Node): unknown {
  if (n.type === "array") return (n.children ?? []).map(valueOf);
  if (n.type === "object") return Object.fromEntries((n.children ?? []).map((p) => [p.children![0]!.value as string, valueOf(p.children![1]!)]));
  return n.value as unknown;
}
