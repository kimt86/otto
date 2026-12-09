// 시험 전용 아주 작은 DOM — react-dom/client 로 그리고 효과(useEffect)·초점(focus·activeElement)을 보는 데만 쓴다.
// 저장소에 jsdom·happy-dom 이 없어(새 의존성 없이) 필요한 만큼만 흉내 낸다. 화면 코드에서는 쓰지 않는다.
type Listener = (e: unknown) => void;

class MiniEvents {
  private ls = new Map<string, Set<Listener>>();
  addEventListener(t: string, f: Listener) {
    (this.ls.get(t) ?? this.ls.set(t, new Set()).get(t)!).add(f);
  }
  removeEventListener(t: string, f: Listener) {
    this.ls.get(t)?.delete(f);
  }
  dispatchEvent(e: { type: string }) {
    for (const f of this.ls.get(e.type) ?? []) f(e);
    return true;
  }
}

class MiniNode extends MiniEvents {
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  nodeType: number;
  nodeName: string;
  ownerDocument: MiniDocument;
  constructor(nodeType: number, nodeName: string, ownerDocument: MiniDocument) {
    super();
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
  }
  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MiniNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): MiniNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes[p.childNodes.indexOf(this) + 1] ?? null) : null;
  }
  get parentElement() {
    return this.parentNode;
  }
  appendChild<T extends MiniNode>(c: T): T {
    c.parentNode?.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  insertBefore<T extends MiniNode>(c: T, ref: MiniNode | null): T {
    if (!ref) return this.appendChild(c);
    c.parentNode?.removeChild(c);
    c.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, c);
    return c;
  }
  removeChild<T extends MiniNode>(c: T): T {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  contains(n: unknown): boolean {
    for (let x = n as MiniNode | null; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    this.childNodes = [];
    if (v) this.appendChild(new MiniText(v, this.ownerDocument));
  }
}

class MiniText extends MiniNode {
  data: string;
  constructor(data: string, doc: MiniDocument) {
    super(3, "#text", doc);
    this.data = data;
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v: string) {
    this.data = v;
  }
  override get textContent() {
    return this.data;
  }
  override set textContent(v: string) {
    this.data = v;
  }
}

export class MiniElement extends MiniNode {
  attrs = new Map<string, string>();
  style: Record<string, string> & { setProperty: (k: string, v: string) => void; removeProperty: (k: string) => void } = Object.assign(Object.create(null), {
    setProperty(this: Record<string, string>, k: string, v: string) {
      this[k] = v;
    },
    removeProperty(this: Record<string, string>, k: string) {
      delete this[k];
    },
  });
  dataset: Record<string, string> = {};
  value = "";
  tagName: string;
  namespaceURI: string;
  constructor(tagName: string, doc: MiniDocument, namespaceURI = "http://www.w3.org/1999/xhtml") {
    super(1, tagName.toUpperCase(), doc);
    this.tagName = tagName.toUpperCase();
    this.namespaceURI = namespaceURI;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  get className() {
    return this.attrs.get("class") ?? "";
  }
  set className(v: string) {
    this.attrs.set("class", v);
  }
  focus() {
    const d = this.ownerDocument;
    if (d.activeElement === this) return;
    d.activeElement = this;
    d.focusLog.push(this.className || this.tagName);
  }
  blur() {
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }
  scrollIntoView() {}
  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

export class MiniDocument extends MiniNode {
  documentElement: MiniElement;
  body: MiniElement;
  activeElement: MiniElement;
  /** 초점이 간 차례(class 이름) */
  focusLog: string[] = [];
  defaultView: unknown = null;
  constructor() {
    super(9, "#document", null as unknown as MiniDocument);
    this.ownerDocument = this;
    this.documentElement = new MiniElement("html", this);
    this.body = new MiniElement("body", this);
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(t: string) {
    return new MiniElement(t, this);
  }
  createElementNS(ns: string, t: string) {
    return new MiniElement(t, this, ns);
  }
  createTextNode(s: string) {
    return new MiniText(s, this);
  }
  createComment(s: string) {
    return new MiniText(s, this);
  }
}

/** 전역 document·window 를 작은 DOM 으로 바꾼다. 되돌리는 함수를 준다 */
export function installMiniDom(): { doc: MiniDocument; restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, HTMLElement: g.HTMLElement, IS: g.IS_REACT_ACT_ENVIRONMENT };
  const doc = new MiniDocument();
  const win = Object.assign(new MiniEvents(), { document: doc, innerHeight: 844, innerWidth: 390, event: undefined, getComputedStyle: () => ({}), HTMLIFrameElement: class {}, HTMLElement: MiniElement });
  doc.defaultView = win;
  g.document = doc;
  g.window = win;
  g.HTMLElement = MiniElement;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  return {
    doc,
    restore: () => {
      g.document = saved.document;
      g.window = saved.window;
      g.HTMLElement = saved.HTMLElement;
      g.IS_REACT_ACT_ENVIRONMENT = saved.IS;
    },
  };
}
