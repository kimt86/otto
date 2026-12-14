// 날씨 아이콘 띠를 PNG 로(폰 WebView 캔버스) — 0.1.26 의 그림 보내기처럼 캔버스 → PNG 를 updateImageRawData 로 보낸다.
// SDK(호스트)가 PNG 를 회색 16단계로 바꾼다(흰색이 가장 밝은 초록). 모양 계산은 icon.ts(순수), 여기는 바꾸기만.
// 시험(main.test.ts)은 이 파일을 흉내로 바꿔 PNG 대신 이름표 글자를 보낸다(노드에 캔버스가 없다).
import { bandPixels, parseBandKey } from "./icon.ts";

/** 띠(w×h)에 열쇠(icon.ts bandKey — 「kind@x[@y]|…」)의 그림들을 그린 PNG. 빈 열쇠면 까만 그림(아이콘 지우기) */
export async function drawIconBand(key: string, w: number, h: number): Promise<Uint8Array> {
  const px = bandPixels(parseBandKey(key), w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const img = g.createImageData(w, h);
  for (let i = 0; i < px.length; i++) {
    const v = px[i]! * 17; // 0~15 → 0~255
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob 실패"))), "image/png")); // i18n-ignore — 개발자 오류 글(화면에 안 나감)
  return new Uint8Array(await blob.arrayBuffer());
}
