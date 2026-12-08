// 첫 그리기 전에 테마와 색 테마를 정한다(깜빡임 방지). src/ui/theme.ts · src/ui/color-theme.ts 와 같은 규칙 — 인라인 script 는 CSP 에 걸려 파일로 둔다.
// 색 테마(2026-12-03): localStorage["otto.colorTheme"], 없거나 모르는 값이면 별색(spot). BG 는 테마별 앱 바탕 [밝은, 어두운] — color-theme.ts 와 같은 값(시험이 본다).
(function () {
  var BG = {
    sand: ["#e6e0d4", "#1e1c19"],
    ink: ["#eef1f6", "#131722"],
    plum: ["#efe1e3", "#261c24"],
    spot: ["#ebebeb", "#2a2a2a"],
    aqua: ["#d3e7ea", "#0f2b31"],
  };
  var v = null;
  var c = null;
  try {
    v = localStorage.getItem("otto.theme");
    c = localStorage.getItem("otto.colorTheme");
  } catch (e) {
    v = null;
  }
  if (!c || !BG[c]) c = "spot";
  var root = document.documentElement;
  root.setAttribute("data-color-theme", c);
  if (v !== "light" && v !== "dark") v = null;
  if (v) root.setAttribute("data-theme", v);
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) {
    var dark = v ? v === "dark" : (metas[i].getAttribute("media") || "").indexOf("dark") >= 0;
    metas[i].setAttribute("content", BG[c][dark ? 1 : 0]);
  }
})();
