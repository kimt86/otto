// 본문 편집기(U37a — 모모 nanalog/editor.tsx 를 옮김. 나날로그 doc/Editor.tsx 를 모모 쪽으로 지은 것). 문단 하나 = 글상자 하나.
// Enter 새 문단(목록이면 목록을 잇는다) · 맨 앞 Backspace 앞 문단에 붙이기 · 끝 Delete 뒤 문단 붙이기 · Shift+Enter 문단 안 줄바꿈 · ↑↓ 문단 넘나들기.
// 사진 넣기(지금 문단 뒤에)·빼기. 표·코드는 🔒 잠긴 블록(표는 표로 보이되 마크다운 원문 그대로 둔다).
// 제목·목록 같은 문단 서식은 보이고 지키되 여기서 바꾸지 않는다(블록의 style·bullet 을 그대로 둔다 — 마크다운으로 쓸 때 #·- 로).
// 바꾼 것: 블록은 마크다운에서 온다(doc-blocks.ts), 잠긴 블록 안내는 「구글 문서에서」 대신 「마크다운 원문 그대로 둬요」.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { NORMAL, textBlock, type Block } from "./doc-blocks.ts";
import { Photo, TableView } from "./viewer.tsx";
import { DictateButton } from "../dictate-button.tsx";

export interface Item {
  key: string;
  block: Block;
}

let seq = 0;
export const toItems = (blocks: Block[]): Item[] => blocks.map((block) => ({ key: `b${seq++}`, block }));
export const fromItems = (items: Item[]): Block[] => items.map((i) => i.block);

const STYLE_CLASS: Record<string, string> = { TITLE: "nle-title", SUBTITLE: "nle-subtitle", HEADING_1: "nle-h1", HEADING_2: "nle-h2", HEADING_3: "nle-h3" };

type Focus = { key: string; at: number } | null;

/** 키 하나에 대한 문단 바꾸기 — 순수 함수(시험). 바뀌지 않으면 null */
export function editKey(items: Item[], idx: number, key: string, shift: boolean, s: number, t: number, value: string): { items: Item[]; focus: Focus } | null {
  const item = items[idx];
  if (!item || item.block.kind !== "text") return null;
  const b = item.block;
  if (key === "Enter" && !shift) {
    const next: Item = { key: `b${seq++}`, block: textBlock(value.slice(t), b.bullet ? b.style : NORMAL, b.bullet) };
    const out = [...items];
    out.splice(idx, 1, { ...item, block: { ...b, text: value.slice(0, s) } }, next);
    return { items: out, focus: { key: next.key, at: 0 } };
  }
  if (key === "Backspace" && s === 0 && t === 0 && idx > 0) {
    const prev = items[idx - 1]!;
    if (prev.block.kind !== "text") return null;
    const at = prev.block.text.length;
    const out = [...items];
    out.splice(idx - 1, 2, { ...prev, block: { ...prev.block, text: prev.block.text + value } });
    return { items: out, focus: { key: prev.key, at } };
  }
  if (key === "Delete" && s === value.length && t === s && idx < items.length - 1) {
    const next = items[idx + 1]!;
    if (next.block.kind !== "text") return null;
    const out = [...items];
    out.splice(idx, 2, { ...item, block: { ...b, text: value + next.block.text } });
    return { items: out, focus: { key: item.key, at: s } };
  }
  return null;
}

export function Editor({ items, onChange, onAddPhoto, disabled = false }: { items: Item[]; onChange: (items: Item[]) => void; onAddPhoto: (file: File, after: string | null) => void; disabled?: boolean }) {
  const [focus, setFocus] = useState<Focus>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const fileInput = useRef<HTMLInputElement>(null);

  // 빈 본문도 쓸 자리 하나는 있게
  useEffect(() => {
    if (!items.length) onChange(toItems([textBlock()]));
  }, [items, onChange]);

  useLayoutEffect(() => {
    if (!focus) return;
    const el = refs.current.get(focus.key);
    if (el) {
      el.focus();
      el.setSelectionRange(focus.at, focus.at);
    }
    setFocus(null);
  }, [focus]);

  const setText = (key: string, text: string) => onChange(items.map((i) => (i.key === key && i.block.kind === "text" ? { ...i, block: { ...i.block, text } } : i)));

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, idx: number) => {
    if (e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const { selectionStart: s, selectionEnd: t, value } = el;
    const r = editKey(items, idx, e.key, e.shiftKey, s, t, value);
    if (r) {
      e.preventDefault();
      onChange(r.items);
      setFocus(r.focus);
      return;
    }
    if (e.key === "ArrowUp" && s === 0) {
      const prev = items.slice(0, idx).reverse().find((i) => i.block.kind === "text");
      if (prev && prev.block.kind === "text") {
        e.preventDefault();
        setFocus({ key: prev.key, at: prev.block.text.length });
      }
    } else if (e.key === "ArrowDown" && t === value.length) {
      const next = items.slice(idx + 1).find((i) => i.block.kind === "text");
      if (next) {
        e.preventDefault();
        setFocus({ key: next.key, at: 0 });
      }
    }
  };

  const remove = (key: string) => onChange(items.filter((i) => i.key !== key));

  return (
    <div className="nle">
      <div className="nle-tools">
        <Button size="sm" icon="image" disabled={disabled} onClick={() => fileInput.current?.click()}>
          사진 넣기
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            for (const f of Array.from(e.target.files ?? [])) onAddPhoto(f, current);
            e.target.value = "";
          }}
        />
        {/* 받아쓰기: 마지막으로 커서가 있던 문단(없으면 마지막 문단)에 */}
        <DictateButton target={() => (current ? refs.current.get(current) : undefined) ?? [...refs.current.values()].at(-1) ?? null} size="sm" disabled={disabled} />
        <span className="nle-hint">Enter 새 문단, Shift+Enter 줄바꿈</span>
      </div>
      {items.map((item, idx) => {
        const b = item.block;
        if (b.kind === "text")
          return (
            <div key={item.key} className={`nle-para ${STYLE_CLASS[b.style] ?? ""}${b.bullet ? " nle-para--bullet" : ""}`}>
              <AutoText
                setRef={(el) => {
                  if (el) refs.current.set(item.key, el);
                  else refs.current.delete(item.key);
                }}
                value={b.text}
                disabled={disabled}
                placeholder={items.length === 1 ? "떠오른 것을 적어 보세요" : ""}
                onFocus={() => setCurrent(item.key)}
                onChange={(v) => setText(item.key, v)}
                onKeyDown={(e) => onKeyDown(e, idx)}
              />
            </div>
          );
        if (b.kind === "image")
          return (
            <figure key={item.key} className="nle-photo" onClick={() => setCurrent(item.key)}>
              <Photo b={b} />
              <Button size="sm" variant="ghost" icon="x" disabled={disabled} onClick={() => remove(item.key)}>
                사진 빼기
              </Button>
            </figure>
          );
        return (
          <div key={item.key} className="nle-locked" title="앱이 고치지 않는 요소 — 마크다운 원문 그대로 둬요">
            {b.rows ? <TableView rows={b.rows} /> : <span className="nle-locked__label">🔒 {b.label}</span>}
            {!b.rows && b.preview && <span className="nle-locked__preview">{b.preview}</span>}
            <span className="nle-locked__hint">{b.rows ? "🔒 표는 원문 그대로 둬요" : "원문 그대로 둬요"}</span>
          </div>
        );
      })}
    </div>
  );
}

/** 내용만큼 늘어나는 글상자(높이는 CSSOM 으로 — CSP) */
function AutoText(props: {
  setRef: (el: HTMLTextAreaElement | null) => void;
  value: string;
  disabled: boolean;
  placeholder: string;
  onFocus: () => void;
  onChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return (
    <textarea
      ref={(el) => {
        own.current = el;
        props.setRef(el);
      }}
      rows={1}
      value={props.value}
      disabled={props.disabled}
      placeholder={props.placeholder}
      onFocus={props.onFocus}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={props.onKeyDown}
    />
  );
}
