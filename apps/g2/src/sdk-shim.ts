// 서버 판(dist-remote/app.js) 빌드에서만 "@evenrealities/even_hub_sdk" 대신 쓰인다(vite.remote.config.ts alias).
// 껍데기(shell.ts)가 띄운 SDK 를 그대로 쓴다 — 두 벌의 SDK 가 한 브리지를 두고 다투지 않게. main.ts 가 쓰는 이름만 내보낸다.
import type * as Sdk from "@evenrealities/even_hub_sdk";

const S = (globalThis as { __momoSdk?: typeof Sdk }).__momoSdk;
if (!S) throw new Error("OTTO 껍데기 SDK 없음(__momoSdk)"); // i18n-ignore — 개발자 오류 글(화면에 안 나감)

export const {
  AppLocationAccuracy,
  AudioInputSource,
  CreateStartUpPageContainer,
  DeviceConnectType,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} = S;
