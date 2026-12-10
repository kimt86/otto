// HTML 글자 편집 모드 응답(decisions O-24, 명세 docs/ref/teo-files-tab.md 6.4절 3번).
// 열쇠 보기 주소에 질의가 정확히 `otto-edit=1` 이면 core 가 원본에 두 가지만 끼워 보낸다:
//   (a) <head> 맨 앞(없으면 <html> 시작 태그 뒤, 없으면 doctype 뒤, 없으면 맨 앞 — BOM 뒤)에 칸 편집 스크립트 + 설정
//       { nonce, sha256, parentOrigin, texts(조각 글, 번호 차례), limits }
//   (b) 조각마다 바로 앞에 주석 `<!--otto-edit:<nonce>:<i>-->`
// 칸은 sandbox allow-scripts(불투명 출처)라 화면에 닿지 못한다. 칸 스크립트는 설정의 부모 출처로만 보내고 부모 창에서 온 것만 받는다.
// 칸 → 화면 메시지 검사·다시 적용은 @otto/shared/html-edit-msg(화면 쪽).
import { EDIT_MAX, EDIT_TEXT_MAX } from "@otto/shared/files";
import { headInsertAt, type HtmlPiece } from "@otto/shared/html-text";

export interface EditModeConfig {
  nonce: string;
  sha256: string;
  /** 칸이 메시지를 보낼 화면 출처(https://otto.akadia.app 등) */
  parentOrigin: string;
}

/** <script> 안에 넣을 JSON — `<`·U+2028·U+2029 를 \u 로 바꿔 `</script`·`<!--` 가 생기지 않게 */
export function scriptJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** 편집 모드 HTML: 원본 src 에 스크립트와 조각 앞 주석만 끼운다(뒤에서부터 — 앞 위치가 흔들리지 않게) */
export function editModeHtml(src: string, pieces: readonly HtmlPiece[], cfg: EditModeConfig): string {
  const conf = { nonce: cfg.nonce, sha256: cfg.sha256, parentOrigin: cfg.parentOrigin, texts: pieces.map((p) => p.text), limits: { max: EDIT_MAX, textMax: EDIT_TEXT_MAX } };
  const script = `<script>${EDIT_FRAME_JS}(${scriptJson(conf)});</script>`;
  const at = headInsertAt(src);
  const inserts: { at: number; text: string; order: number }[] = pieces.map((p) => ({ at: p.start, text: `<!--otto-edit:${cfg.nonce}:${p.i}-->`, order: 1 }));
  inserts.push({ at, text: script, order: 0 });
  // 같은 자리면 스크립트가 앞
  inserts.sort((a, b) => b.at - a.at || b.order - a.order);
  let out = src;
  for (const x of inserts) out = out.slice(0, x.at) + x.text + out.slice(x.at);
  return out;
}

/**
 * 칸 안 편집 스크립트(함수 식 — 뒤에 `(설정)` 을 붙여 부른다). 평범한 ES2020, 네트워크 없음.
 * - 주석 `otto-edit:<nonce>:<i>` 바로 뒤 글 노드가 지금 알고 있는 글(처음엔 texts[i])과 같을 때만 고칠 수 있다 — 덱 스크립트가 바꾸거나 만든 글은 못 고친다.
 * - window 잡기 단계에서 먼저 들어 편집 중 누름·키가 덱 스크립트로 가지 않게 한다.
 * - 누른 글 노드를 contenteditable="plaintext-only" span 으로 감싸 고치고(Enter 끝, Esc 이번 고침 취소, 바깥 누름·포커스 잃음 끝),
 *   끝나면 span 을 걷어 글 노드 하나로 되돌린다. 같은 주석이 여러 곳(덱이 복사)이면 모두 같이 바꾼다.
 * - 바뀐 조각은 Custom Highlight API 로 표시(DOM 구조는 그대로).
 */
export const EDIT_FRAME_JS = String.raw`(function (CFG) {
  "use strict";
  var T = "otto-edit";
  var PREFIX = T + ":" + CFG.nonce + ":";
  var texts = CFG.texts;
  var limits = CFG.limits || { max: 200, textMax: 20000 };
  var cur = texts.slice();
  var editing = null;
  function post(m) {
    m.type = T;
    m.v = 1;
    try { window.parent.postMessage(m, CFG.parentOrigin); } catch (e) {}
  }
  function slotOf(node) {
    if (!node || node.nodeType !== 3) return -1;
    var c = node.previousSibling;
    if (!c || c.nodeType !== 8 || c.data.indexOf(PREFIX) !== 0) return -1;
    var i = Number(c.data.slice(PREFIX.length));
    if (!(i >= 0) || i !== Math.floor(i) || i >= texts.length) return -1;
    return node.data === cur[i] ? i : -1;
  }
  function nodesOf(i) {
    var out = [];
    var w = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    var c;
    var mark = PREFIX + i;
    while ((c = w.nextNode())) {
      if (c.data !== mark) continue;
      var t = c.nextSibling;
      if (t && t.nodeType === 3 && t.data === cur[i]) out.push(t);
    }
    return out;
  }
  function changed() {
    var out = [];
    for (var i = 0; i < texts.length; i++) if (cur[i] !== texts[i]) out.push({ i: i, old: texts[i], text: cur[i] });
    return out;
  }
  function paint() {
    if (!(window.CSS && CSS.highlights && typeof Highlight === "function")) return;
    var h = new Highlight();
    for (var i = 0; i < texts.length; i++) {
      if (cur[i] === texts[i]) continue;
      var ns = nodesOf(i);
      for (var k = 0; k < ns.length; k++) {
        var r = document.createRange();
        r.selectNodeContents(ns[k]);
        h.add(r);
      }
    }
    CSS.highlights.set(T, h);
  }
  function setText(i, text) {
    var ns = nodesOf(i);
    for (var k = 0; k < ns.length; k++) ns[k].data = text;
    cur[i] = text;
  }
  function sendEdits(flush) {
    var m = { kind: "edits", edits: changed(), hash: location.hash };
    if (flush !== undefined) m.flush = flush;
    post(m);
  }
  function hitText(x, y) {
    var node = null, off = 0;
    if (document.caretPositionFromPoint) {
      var p = document.caretPositionFromPoint(x, y);
      if (p) { node = p.offsetNode; off = p.offset; }
    } else if (document.caretRangeFromPoint) {
      var r = document.caretRangeFromPoint(x, y);
      if (r) { node = r.startContainer; off = r.startOffset; }
    }
    if (!node || node.nodeType !== 3) return null;
    var rr = document.createRange();
    rr.selectNodeContents(node);
    var rects = rr.getClientRects();
    for (var k = 0; k < rects.length; k++) {
      var b = rects[k];
      if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return { node: node, off: off };
    }
    return null;
  }
  function start(node, i, off) {
    var span = document.createElement("span");
    span.setAttribute("contenteditable", "plaintext-only");
    span.setAttribute("data-otto-edit", "");
    span.setAttribute("spellcheck", "false");
    node.parentNode.insertBefore(span, node);
    span.appendChild(node);
    editing = { i: i, span: span, before: cur[i] };
    span.focus();
    try {
      var sel = window.getSelection();
      var r = document.createRange();
      r.setStart(node, Math.min(off, node.data.length));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) {}
  }
  function finish(cancel) {
    if (!editing) return false;
    var e = editing;
    editing = null;
    var text = cancel ? e.before : (e.span.textContent || "").replace(/\r\n?/g, "\n");
    var tooMany = cur[e.i] === texts[e.i] && text !== texts[e.i] && changed().length >= limits.max;
    if (text.length > limits.textMax || tooMany) text = e.before;
    var t = document.createTextNode(e.before);
    if (e.span.parentNode) e.span.parentNode.replaceChild(t, e.span);
    var was = cur[e.i];
    if (text !== was) setText(e.i, text);
    paint();
    if (text !== was) sendEdits();
    return true;
  }
  function inSpan(t) {
    return !!(editing && t && t.nodeType && editing.span.contains(t));
  }
  function swallow(ev) {
    ev.stopImmediatePropagation();
  }
  function onPointer(ev) {
    if (editing) {
      if (inSpan(ev.target)) { swallow(ev); return; }
      swallow(ev);
      ev.preventDefault();
      if (ev.type === "pointerdown" || ev.type === "mousedown") finish(false);
      return;
    }
    var hit = hitText(ev.clientX, ev.clientY);
    if (!hit) return;
    var i = slotOf(hit.node);
    if (i < 0) return;
    swallow(ev);
    ev.preventDefault();
    if (ev.type === "click") start(hit.node, i, hit.off);
  }
  ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "touchstart", "touchend"].forEach(function (k) {
    window.addEventListener(k, onPointer, { capture: true, passive: false });
  });
  function isSave(ev) {
    return (ev.metaKey || ev.ctrlKey) && !ev.altKey && (ev.key === "s" || ev.key === "S");
  }
  function onKey(ev) {
    if (ev.type === "keydown" && isSave(ev)) {
      ev.preventDefault();
      swallow(ev);
      finish(false);
      post({ kind: "save" });
      return;
    }
    if (!editing) return;
    swallow(ev);
    if (ev.type !== "keydown" || ev.isComposing) return;
    if (ev.key === "Enter") { ev.preventDefault(); finish(false); }
    else if (ev.key === "Escape") { ev.preventDefault(); finish(true); }
  }
  ["keydown", "keypress", "keyup"].forEach(function (k) {
    window.addEventListener(k, onKey, { capture: true });
  });
  window.addEventListener("focusout", function (ev) {
    if (editing && ev.target === editing.span) finish(false);
  }, true);
  window.addEventListener("hashchange", function () {
    post({ kind: "nav", hash: location.hash });
  });
  window.addEventListener("message", function (ev) {
    if (ev.source !== window.parent) return;
    var d = ev.data;
    if (!d || typeof d !== "object" || d.type !== T || d.v !== 1) return;
    if (d.kind === "revert") {
      finish(true);
      for (var i = 0; i < texts.length; i++) if (cur[i] !== texts[i]) setText(i, texts[i]);
      paint();
      sendEdits();
    } else if (d.kind === "set" && Array.isArray(d.edits) && d.edits.length <= limits.max) {
      finish(true);
      for (var k = 0; k < d.edits.length; k++) {
        var e = d.edits[k];
        if (!e || typeof e.text !== "string" || e.text.length > limits.textMax) continue;
        var n = e.i;
        if (typeof n !== "number" || n < 0 || n >= texts.length || n !== Math.floor(n)) continue;
        if (nodesOf(n).length) setText(n, e.text);
      }
      paint();
      sendEdits();
    } else if (d.kind === "flush" && typeof d.id === "string" && d.id.length <= 100) {
      finish(false);
      sendEdits(d.id);
    }
  });
  function ready() {
    var st = document.createElement("style");
    st.textContent = "::highlight(otto-edit){background-color:rgba(180,57,30,.16);text-decoration:underline;text-decoration-color:rgba(180,57,30,.7)}" +
      "[data-otto-edit]{outline:2px solid rgba(180,57,30,.85);outline-offset:2px;border-radius:2px;white-space:pre-wrap}";
    (document.head || document.documentElement).appendChild(st);
    post({ kind: "ready", sha256: CFG.sha256, count: texts.length, hash: location.hash });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})`;
