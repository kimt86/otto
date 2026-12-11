#!/usr/bin/env python3
"""OTTO 아이콘 PNG 를 원본 SVG(docs/brand/)에서 굽는다 — headless Chrome 캔버스(O-35).

쓰는 법: python3 docs/brand/render.py   (저장소 어디서든)
결과: apps/web/public/icons/ 의 PNG 들. 그림을 바꾸면 vite.config.ts·index.html·push-sw.js 의 ?v= 도 바꾼다.
"""
import base64
import json
import os
import shutil
import subprocess
import sys
import struct
import tempfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "apps", "web", "public", "icons")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# 종이 바탕 아이콘은 알파 채널 없이 RGB 로 낸다(iOS 는 투명을 검게 채운다 — 모든 칸이 불투명인지 확인하고 뺀다)
OPAQUE = {"icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"}

# (파일 이름, 원본 SVG, 한 변 px)
JOBS = [
    ("favicon-16.png", "otto-mark-light.svg", 16),  # 투명 바탕 — SVG 파비콘을 못 읽는 브라우저용
    ("favicon-32.png", "otto-mark-light.svg", 32),
    ("icon-180.png", "otto-mark-app.svg", 180),  # apple-touch-icon — 종이 바탕, 투명 없음
    ("icon-192.png", "otto-mark-app.svg", 192),
    ("icon-512.png", "otto-mark-app.svg", 512),
    ("icon-maskable-512.png", "otto-mark-app.svg", 512),  # 표식이 가운데 60% 안 → 안전 영역(지름 80%) 안
    ("badge-96.png", "otto-badge.svg", 96),  # 안드로이드 알림 배지 — 흰 실루엣, 투명 바탕
]


def _chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def rgba_to_rgb(png: bytes) -> bytes:
    """캔버스가 낸 8비트 RGBA PNG(비월 없음)를 RGB PNG 로. 반투명 칸이 있으면 멈춘다"""
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w = 8, b"", 0
    while pos < len(png):
        (n,) = struct.unpack(">I", png[pos : pos + 4])
        kind, data = png[pos + 4 : pos + 8], png[pos + 8 : pos + 8 + n]
        if kind == b"IHDR":
            w, h, depth, color, _, _, lace = struct.unpack(">IIBBBBB", data)
            assert depth == 8 and color == 6 and lace == 0, "RGBA 8비트만"
        elif kind == b"IDAT":
            idat += data
        pos += 12 + n
    raw, bpp, stride = zlib.decompress(idat), 4, w * 4
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(h):
        f, line = raw[i], bytearray(raw[i + 1 : i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b, c = prev[x], prev[x - bpp] if x >= bpp else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    out = bytearray()
    for line in rows:
        assert all(v == 255 for v in line[3::4]), "투명한 칸이 있다"
        out += b"\x00" + bytes(v for k, v in enumerate(line) if k % 4 != 3)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(bytes(out), 9)) + _chunk(b"IEND", b"")


def main() -> int:
    svgs = {name: open(os.path.join(HERE, name), encoding="utf-8").read() for _, name, _ in JOBS}
    page = """<!doctype html><meta charset="utf-8"><body><pre id="o"></pre><script>
const jobs = %s, svgs = %s, out = {};
(async () => {
  for (const [file, src, n] of jobs) {
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgs[src]);
    await img.decode();
    const c = document.createElement("canvas"); c.width = n; c.height = n;
    c.getContext("2d").drawImage(img, 0, 0, n, n);
    out[file] = c.toDataURL("image/png").split(",")[1];
  }
  document.getElementById("o").textContent = "OUT" + JSON.stringify(out) + "END";
})();
</script>""" % (json.dumps(JOBS), json.dumps(svgs))
    tmp = tempfile.mkdtemp(prefix="otto-icons-")
    try:
        html = os.path.join(tmp, "p.html")
        open(html, "w", encoding="utf-8").write(page)
        dom = subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", f"--user-data-dir={tmp}/c", "--virtual-time-budget=5000", "--dump-dom", "file://" + html],
            capture_output=True, text=True, timeout=60,
        ).stdout
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    start, end = dom.find('<pre id="o">OUT'), dom.rfind("END</pre>")
    if start < 0 or end < 0:
        print("Chrome 결과가 없다", file=sys.stderr)
        return 1
    out = json.loads(dom[start + len('<pre id="o">OUT') : end])
    os.makedirs(OUT, exist_ok=True)
    for file, b64 in out.items():
        png = base64.b64decode(b64)
        open(os.path.join(OUT, file), "wb").write(rgba_to_rgb(png) if file in OPAQUE else png)
        print(file)
    return 0


if __name__ == "__main__":
    sys.exit(main())
