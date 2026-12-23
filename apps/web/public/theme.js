// 첫 그리기 전에 테마를 정한다(깜빡임 방지). src/ui/theme.ts · src/ui/daylight.ts 와 같은 규칙 — 인라인 script 는 CSP 에 걸려 파일로 둔다.
// 밝은(종이 #E6E7E2)·어두운(먹지 #212428) 두 벌 + 시간 따라(기본, O-44) + 기기 따름(docs/design.md §2.1). 값은 design/tokens.css 와 같다(시험이 본다).
// 시간 따라: 주인 자리 해 고도(NOAA 식)로 --side·--dusk 를 단다. daylight.ts lightAt 과 같은 값인지 daylight.test.ts 가 본다.
// 자리는 웹이 써 둔 localStorage['otto.sun'](「위도,경도」 — daylight.ts rememberSunPlace), 없으면 서울. ?light= 의 시각은 localStorage['otto.tz'](주인 시간대) 벽시계.
(function () {
  var BG = ["#E6E7E2", "#212428"];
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
  if (v !== "light" && v !== "dark" && v !== "system") v = "time";
  if (v !== "system") root.setAttribute("data-theme", v);
  var side = -1;
  if (v === "time") {
    var light = lightAt(clock());
    side = light.side;
    root.style.setProperty("--side", String(light.side));
    root.style.setProperty("--dusk", String(light.dusk));
    root.setAttribute("data-daylight", light.side ? "day" : "night");
    root.setAttribute("data-daylight-tint", light.tint);
  }
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) {
    var dark = side >= 0 ? side === 0 : v !== "system" ? v === "dark" : (metas[i].getAttribute("media") || "").indexOf("dark") >= 0;
    metas[i].setAttribute("content", BG[dark ? 1 : 0]);
  }

  // 미리 보기 시각: ?light=18:40 · ?light=2026-06-21T19:40 · localStorage['otto.lightAt'] (daylight.ts parseLightAt)
  function clock() {
    var now = Date.now();
    var s = null;
    try {
      s = new URLSearchParams(location.search).get("light");
    } catch (e) {}
    if (!s) {
      try {
        s = localStorage.getItem("otto.lightAt");
      } catch (e) {}
    }
    if (!s) return now;
    var hm = /^(\d{1,2}):(\d{2})$/.exec(s);
    var full = /^(\d{4}-\d{2}-\d{2})T(\d{1,2}):(\d{2})$/.exec(s);
    var tz = null;
    try {
      tz = localStorage.getItem("otto.tz");
    } catch (e) {}
    var ymd = hm ? new Date(now + offsetAt(now, tz)).toISOString().slice(0, 10) : full ? full[1] : null;
    if (!ymd) return now;
    var h = hm ? hm[1] : full[2];
    var m = hm ? hm[2] : full[3];
    if (Number(h) > 23 || Number(m) > 59) return now;
    // 그 시간대 벽시계 → ms(두 번 맞춤 — @otto/shared/tz zonedMs 와 같은 식). 서울은 +9시간 고정
    var guess = Date.parse(ymd + "T" + (h.length < 2 ? "0" + h : h) + ":" + m + ":00Z");
    var at = guess - offsetAt(guess, tz);
    at = guess - offsetAt(at, tz);
    return isNaN(at) ? now : at;
  }

  // 그 순간 그 시간대의 UTC 와의 차이(ms) — @otto/shared/tz tzOffsetMs 와 같은 식. 없거나 서울이거나 모르는 이름이면 +9시간
  function offsetAt(ms, tz) {
    if (!tz || tz === "Asia/Seoul" || isNaN(ms)) return 9 * 3600000;
    try {
      var f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      var p = {};
      var xs = f.formatToParts(new Date(ms));
      for (var i = 0; i < xs.length; i++) if (xs[i].type !== "literal") p[xs[i].type] = Number(xs[i].value);
      return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
    } catch (e) {
      return 9 * 3600000;
    }
  }

  // 해를 볼 자리: localStorage['otto.sun'] = 「위도,경도」, 없거나 이상하면 서울(daylight.ts SEOUL)
  function place() {
    var s = null;
    try {
      s = localStorage.getItem("otto.sun");
    } catch (e) {}
    var x = s ? s.split(",") : [];
    var la = Number(x[0]);
    var lo = Number(x[1]);
    if (x.length === 2 && x[0] !== "" && x[1] !== "" && isFinite(la) && isFinite(lo) && la >= -90 && la <= 90 && lo >= -180 && lo <= 180) return [la, lo];
    return [37.5665, 126.978];
  }

  function lightAt(ms) {
    var D = Math.PI / 180;
    var where = place();
    var lat = where[0];
    var lon = where[1];
    var t = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
    var l0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
    var M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    var e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    var c = Math.sin(M * D) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M * D) * (0.019993 - 0.000101 * t) + Math.sin(3 * M * D) * 0.000289;
    var om = 125.04 - 1934.136 * t;
    var lam = l0 + c - 0.00569 - 0.00478 * Math.sin(om * D);
    var eps = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(om * D);
    var decl = Math.asin(Math.sin(eps * D) * Math.sin(lam * D));
    var y = Math.pow(Math.tan((eps / 2) * D), 2);
    var eqt = (4 / D) * (y * Math.sin(2 * l0 * D) - 2 * e * Math.sin(M * D) + 4 * e * y * Math.sin(M * D) * Math.cos(2 * l0 * D) - 0.5 * y * y * Math.sin(4 * l0 * D) - 1.25 * e * e * Math.sin(2 * M * D));
    var utc = (((ms / 60000) % 1440) + 1440) % 1440;
    var ha = ((((utc + eqt + 4 * lon) % 1440) + 1440) % 1440) / 4 - 180;
    var cz = Math.sin(lat * D) * Math.sin(decl) + Math.cos(lat * D) * Math.cos(decl) * Math.cos(ha * D);
    var elev = 90 - Math.acos(Math.max(-1, Math.min(1, cz))) / D;
    var u = Math.max(0, Math.min(1, (elev - -14) / (12 - -14)));
    var d = u * u * (3 - 2 * u);
    var s = d >= 0.5 ? 1 : 0;
    var raw = s ? 2 * (1 - d) : 2 * d;
    return { side: s, dusk: Math.round(raw * 10000) / 10000, tint: ha > 0 ? "dusk" : "dawn" };
  }
})();
