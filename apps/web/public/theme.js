// 첫 그리기 전에 테마를 정한다(깜빡임 방지). src/ui/theme.ts 와 같은 규칙 — 인라인 script 는 CSP 에 걸려 파일로 둔다.
// 밝은(종이 #F5F2EA)·어두운(먹지 #151411) 두 벌 + 시스템 따름(docs/design.md §2.1). 값은 design/tokens.css 와 같다(시험이 본다).
(function () {
  var BG = ["#F5F2EA", "#151411"];
  var v = null;
  try {
    v = localStorage.getItem("otto.theme");
  } catch (e) {
    v = null;
  }
  var root = document.documentElement;
  // 글자 크기 보통/크게(src/ui/theme.ts TEXT_SIZE_KEY)
  try {
    if (localStorage.getItem("otto.textSize") === "large") root.setAttribute("data-text-size", "large");
  } catch (e) {}
  if (v !== "light" && v !== "dark") v = null;
  if (v) root.setAttribute("data-theme", v);
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) {
    var dark = v ? v === "dark" : (metas[i].getAttribute("media") || "").indexOf("dark") >= 0;
    metas[i].setAttribute("content", BG[dark ? 1 : 0]);
  }
})();
