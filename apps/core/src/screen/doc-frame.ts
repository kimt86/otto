// 대화 안 문서의 틀(O-77) — 저장된 HTML 을 앱 안 iframe 에 띄울 응답을 만든다. i18n-ignore-file — 코드와 머리말뿐
//
// 두 겹이다. 응답 쪽(껍데기)은 우리 코드만 있고, 문서는 그 안 srcdoc iframe 에 든다.
//   까닭: 문서가 스스로 다른 주소로 옮겨 가는 것(location = "https://…?자료")은 문서 자신의 CSP 가 아니라 그것을 품은 쪽의 frame-src 가 막는다.
//   앱의 frame-src 에는 'self'·유튜브·파일 보기 출처가 있어 그쪽으로는 옮겨 갈 수 있다. 껍데기의 frame-src 'none' 은 모든 주소를 막는다
//   (srcdoc 은 주소를 읽지 않아 뜬다). 문서는 껍데기의 CSP 도 그대로 물려받는다.
// sandbox 는 allow-scripts 하나(두 겹 모두) — 출처가 없어 OTTO 쿠키·API·저장소에 닿지 못하고, 창 열기·폼·내려받기도 안 된다.
// WebRTC 는 CSP 로 못 막는다(webrtc 지시어를 Chromium 이 모른다 — 실제 브라우저에서 STUN 이 새는 것을 확인). 그래서 셋으로 막는다:
//   문서 코드가 돌기 전에 RTC* 생성자를 지운다 · 저장할 때 <iframe 을 받지 않는다(docs.ts) · 새 창틀에서 깨끗한 RTC* 를 얻는 길은
//   trusted types 로 닫는다(HTML 을 글로 넣는 모든 길이 아래 default 정책을 지나고, <iframe 이 든 글과 srcdoc 에 넣는 글은 버려진다).
import { DOC_STATE_MAX } from "./docs.ts";

export const DOC_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "webrtc 'block'",
  "require-trusted-types-for 'script'",
  "trusted-types default",
  "frame-ancestors 'self'",
  "sandbox allow-scripts",
].join("; ");

export const DOC_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": DOC_CSP,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  // 상태가 함께 실리므로 남기지 않는다
  "Cache-Control": "no-store",
  "X-DNS-Prefetch-Control": "off",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), display-capture=()",
};

/** 말하기 글 상한(웹 docs/doc-bridge.ts 와 같은 값) */
export const SAY_MAX = 500;

const CSS = `
:root{--paper:#F5F2EA;--raised:#FCFAF5;--sunk:#ECE8DD;--ink:#1B1915;--ink-2:#575249;--ink-3:#6E685D;--rule:#DDD7C9;--seal:#B4391E;--on-seal:#FFFFFF;--seal-wash:#F1DFD6;--pine:#2F5D4A;
--serif:"Newsreader","Noto Serif KR","AppleMyungjo","Nanum Myeongjo",Georgia,serif;--sans:"Wanted Sans",-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;color-scheme:light}
:root[data-daylight="night"]{--paper:#151411;--raised:#25221D;--sunk:#0E0D0B;--ink:#ECE7DB;--ink-2:#A9A294;--ink-3:#958F82;--rule:#34302A;--seal:#EC7653;--on-seal:#151411;--seal-wash:#3A221A;--pine:#86BBA0;color-scheme:dark}
*{box-sizing:border-box}
html{background:var(--raised);-webkit-text-size-adjust:100%}
body{margin:0;padding:20px;background:var(--raised);color:var(--ink);font:400 15px/1.6 var(--sans);word-break:keep-all;overflow-wrap:anywhere;font-variant-numeric:tabular-nums lining-nums}
h1,h2,h3{margin:0 0 8px;font-family:var(--serif);font-weight:500;line-height:1.35;text-wrap:balance}
h1{font-size:24px}h2{font-size:19px;margin-top:24px}h3{font-size:16px;margin-top:16px}
p,ul,ol{margin:0 0 12px}ul,ol{padding-left:20px}a{color:var(--seal)}hr{border:0;border-top:1px solid var(--rule);margin:20px 0}
small,.note{color:var(--ink-3);font-size:13px}
table{width:100%;border-collapse:collapse;margin:0 0 16px}
th,td{padding:10px 12px 10px 0;border-bottom:1px solid var(--rule);text-align:left;vertical-align:top}
th{color:var(--ink-3);font-size:12px;font-weight:600}td.num,th.num{text-align:right;white-space:nowrap}
button,input,select,textarea{font:inherit;color:inherit}
button{min-height:44px;padding:8px 14px;border:1px solid var(--rule);border-radius:4px;background:var(--paper);cursor:pointer}
button:hover{border-color:var(--ink-3)}
button.main{border-color:var(--seal);background:var(--seal);color:var(--on-seal)}
button[aria-pressed="true"]{border-color:var(--seal);background:var(--seal-wash)}
input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea{min-height:44px;padding:8px 10px;border:1px solid var(--rule);border-radius:4px;background:var(--paper)}
input[type=checkbox],input[type=radio],input[type=range]{accent-color:var(--seal)}
input[type=checkbox],input[type=radio]{width:18px;height:18px;margin:0 8px 0 0;vertical-align:-3px}
label{display:inline-flex;align-items:center;min-height:44px;cursor:pointer}
:focus-visible{outline:2px solid var(--seal);outline-offset:2px}
.bar{height:8px;border-radius:4px;background:var(--sunk);overflow:hidden}.bar>*{display:block;height:100%;background:var(--seal)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.grow{flex:1;min-width:0}
.big{font-family:var(--serif);font-size:30px;line-height:1.2}.seal{color:var(--seal)}.pine{color:var(--pine)}.muted{color:var(--ink-3)}
img,svg,canvas{max-width:100%}
@media (max-width:480px){body{padding:16px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

/**
 * 문서 안에 넣는 다리: 높이 알림 · 상태 저장 · 말하기.
 *  otto.state(저장된 것) · otto.save(객체) · otto.say("글") · data-say="글" 단추 · data-keep="이름" 입력(값이 저절로 저장·복원)
 */
const BRIDGE = `(function(){
Object.getOwnPropertyNames(window).forEach(function(k){if(/^(webkit|moz)?RTC/.test(k)){try{delete window[k]}catch(e){}if(k in window)Object.defineProperty(window,k,{value:undefined})}});
if(window.trustedTypes)trustedTypes.createPolicy("default",{createHTML:function(s,t,sink){return /<ifram[e]/i.test(s)||/srcdoc/i.test(sink||"")?"":s},createScript:function(s){return s},createScriptURL:function(s){return s}});
var up=function(m){parent.postMessage(m,"*")},st=__STATE__||{};
var otto={state:st,save:function(o){if(!o||typeof o!=="object"||Array.isArray(o))return;for(var k in o)st[k]=o[k];var s=JSON.stringify(st);if(s.length<=${DOC_STATE_MAX})up({otto:"state",state:JSON.parse(s)})},say:function(t){up({otto:"say",text:String(t).slice(0,${SAY_MAX})})}};
Object.defineProperty(window,"otto",{value:otto});
var last=0,tell=function(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h&&h!==last){last=h;up({otto:"height",height:h})}};
addEventListener("message",function(e){if(e.source!==parent)return;var d=e.data;if(d&&d.otto==="daylight"&&(d.value==="day"||d.value==="night")){document.documentElement.dataset.daylight=d.value;dispatchEvent(new CustomEvent("otto:daylight",{detail:d.value}))}});
document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("[data-say]"):null;if(b)otto.say(b.getAttribute("data-say"))});
var box=function(x){return x.type==="checkbox"},radio=function(x){return x.type==="radio"};
document.addEventListener("input",function(e){var x=e.target,k=x&&x.getAttribute&&x.getAttribute("data-keep");if(!k)return;var o={};o[k]=box(x)?x.checked:x.value;otto.save(o)});
document.addEventListener("DOMContentLoaded",function(){document.querySelectorAll("[data-keep]").forEach(function(x){var v=st[x.getAttribute("data-keep")];if(v===undefined)return;if(box(x))x.checked=!!v;else if(radio(x))x.checked=x.value===String(v);else x.value=String(v)});tell();new ResizeObserver(tell).observe(document.documentElement)});
addEventListener("load",tell);
})();`;

/** 껍데기: 문서와 앱 사이에서 정해진 꼴의 말만 다시 만들어 넘긴다 */
const RELAY = `(function(){var f=document.getElementById("d");addEventListener("message",function(e){var d=e.data;if(!d||typeof d!=="object")return;
if(e.source===f.contentWindow){if(d.otto==="height"&&typeof d.height==="number")parent.postMessage({otto:"height",height:d.height},"*");else if(d.otto==="say"&&typeof d.text==="string")parent.postMessage({otto:"say",text:d.text},"*");else if(d.otto==="state"&&d.state&&typeof d.state==="object")parent.postMessage({otto:"state",state:d.state},"*")}
else if(e.source===parent&&d.otto==="daylight")f.contentWindow.postMessage({otto:"daylight",value:d.value},"*")})})();`;

/** script 안에 넣어도 되는 JSON(「</script>」·줄 갈림 글자 막기) */
const inScript = (v: unknown) => JSON.stringify(v ?? null).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export interface FrameOptions {
  html: string;
  state: unknown;
  title: string;
  daylight: "day" | "night";
}

export function docFrame(o: FrameOptions): string {
  // 문서 앞에 머리를 먼저 놓는다. 뒤따라오는 문서의 <!doctype>·<html>·<head> 는 HTML 읽기 규칙대로 여기에 합쳐진다
  const inner = `<!doctype html><html lang="ko" data-daylight="${o.daylight}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="x-dns-prefetch-control" content="off"><style>${CSS}</style><script>${BRIDGE.replace("__STATE__", () => inScript(o.state))}</script>${o.html.replace(/<(?=iframe)/gi, "&lt;")}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${attr(o.title).replace(/</g, "&lt;")}</title><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe id="d" sandbox="allow-scripts" title="${attr(o.title)}" srcdoc="${attr(inner)}"></iframe><script>${RELAY}</script></body></html>`;
}
