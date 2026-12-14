// OTTO G2 플러그인 — 스파이크(docs/DECISIONS.md D-14): 글라스 마이크 소리를 OTTO 서버로 계속 보낸다.
//  - 처음엔 OTTO 웹에서 허용할 4자리 연결 번호를 글라스·폰에 띄운다. 받은 기기 토큰은 Even 앱 저장소(setLocalStorage)에.
//  - 글라스 화면(0.2.0~, screen.ts — research/2026-10-27-안경-화면-다시/기준.md): 배치 설정 없이 하나로 고정, 글 칸 4개 + 그림 칸 3개(위쪽 줄 날씨·배터리·우산).
//    평소엔 까만 화면. 한 번 누르면 위쪽 줄(0.3.12~ 「金 10/30 14:05  [날씨] 12/18/21°C  [☂] 내일 16~22시 … [배터리] 45%」, 2026-10-30 사용자)이 10초(설정 시트).
//    비 소식은 오늘·내일 비·눈일 때만(0.3.5~0.3.9 는 가운데에서 날씨와 4초마다 번갈았다).
//    연결 상태는 안경에 띄우지 않는다(0.3.8~, 2026-10-30 사용자 「연결 표시 없애고 배터리 표시 넣어줘」 — 폰 화면에만).
//    자막(0.2.8~, 0.1.26 방식으로 되돌림): 한국어·외국어 모든 말을 아래 3줄에, 마지막 자막 뒤 10초. 번역 모드(좌 원문/우 번역)는 없앴다.
//    외국어 말은 core 번역이 오면 그 자리가 「» 번역」으로 바뀐다(0.3.6~ ▷, 0.4.2~ » — 다듬은 번역이 오면 다시). 화자가 바뀐 줄 앞엔 화자 기호(0.4.2~). 폰 화면은 원문 아래 번역을 작게.
//    힌트는 가운데에 주제 / 빈 줄 / 내용(core showMs, 기본 10초) — 자막과 함께 보일 수 있다.
//    힌트·자막이 떠 있는 동안 위쪽 줄도 함께. 마이크를 켜지 못했으면 그 안내가 가운데에.
//  - 마이크(0.3.0~, 2026-10-28 사용자 「마이크 멈춤을 완전히 없앤다」): 앱이 켜져 있으면 늘 켠다. 끄는 때는 앱이 끝날 때(SYSTEM_EXIT·ABNORMAL_EXIT·창 닫힘)뿐.
//    누름으로 멈추기·폰 화면 단추·착용/케이스 자동 끔(0.1.22~0.2.8 wear.ts)은 없앴다 — 케이스 안에선 글라스가 소리를 안 보낸다.
//  - 누르기: 힌트가 보이면 한 번 누름 = 담기, 아니면 한 번 누름 = 위쪽 줄 켜기(마이크와 무관). 두 번 누르면 나가기.
//  - 앱이 다시 앞으로 나오면 마이크를 다시 켜고 연결을 다시 확인한다(문서: 멈췄다 돌아오면 마이크 스트림이 살아 있다고 보지 말 것).
//  - 폰 화면(ui.ts): 자막·힌트(근거)·오늘·내일 일정·설정 시트(core settings ↔ settings.set)·진단. 화면 꺼짐은 되면 막는다(wake.ts).
// 빌드 템플릿: even-realities/evenhub-templates asr (MIT).
import { setOwnerTimeZone } from "@otto/shared/tz";
import { applyLanguage, bootLanguage, t } from "./i18n.ts";
import type { ShellInfo } from "./shell.ts";
import { versionNote } from "./version-line.ts";
import {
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
} from "@evenrealities/even_hub_sdk";
import type { Hud } from "./hud.ts";
import { BYTES_PER_MS, MomoLink, type AgendaItem, type G2Settings, type LinkState } from "./link.ts";
import { GlassQueue } from "./glass-queue.ts";
import { HintCard, recapBlock, type Hint } from "./hint.ts";
import { BATT_BAND, BATT_ROOM, batteryOf, replacedNotice, statusLineText, iconSlot, midText, MOMO_BAND, RECAP_MS, BOXES, boxLines, boxWidth, CAPTION_MS, captionView, SITUATION_MS, situationText, songLabel, SONG_GAP, dateText, isForeign, KoBook, LIT_MS, litMsOf, PAD, rainSoon, SPEAKER_BAND, speakerBandItems, TOP_BAND, topBandItems, topBar, weatherNow, type Box, type BoxName } from "./screen.ts";
import { getTextWidth } from "@evenrealities/pretext";
import { drawIconBand } from "./icon-png.ts";
import { bandKey } from "./icon.ts";
import { applyPatch, mountUi, relabelUi, onMicSource, onReload, onSettingsChange, render, type Line, type MicSource, type ShownHint } from "./ui.ts";
import { fetchText } from "./fetch-remote.ts";
import { KEYS } from "./loader.ts";
import { httpBase, newerRemote, parseBad, UPDATE_CHECK_MS } from "./update.ts";
import { KeepAwake } from "./wake.ts";
import { errText, LocBuffer, newLocStatus, POLL_MS, toPoint } from "./location.ts";

// 서버 주소: 개발 서버의 __ottoServer(옛 __momoServer 도 받음) → VITE_OTTO_G2_URL(옛 VITE_MOMO_G2_URL 도 받음) → 기본 otto-api
const devServer = import.meta.env.DEV ? (globalThis as { __ottoServer?: string; __momoServer?: string }).__ottoServer ?? (globalThis as { __momoServer?: string }).__momoServer : undefined;
const SERVER = devServer || (import.meta.env.VITE_OTTO_G2_URL ?? import.meta.env.VITE_MOMO_G2_URL ?? "wss://otto-api.akadia.app/g2/stream");

bootLanguage();
mountUi();
// 개발 서버에서만: 미리 보기 페이지(mock.html)가 가짜 브리지를 넣어 두면 그것을 쓴다(빌드에선 import.meta.env.DEV 가 거짓이라 빠진다)
const devBridge = import.meta.env.DEV ? (globalThis as { __momoBridge?: Awaited<ReturnType<typeof waitForEvenAppBridge>> }).__momoBridge : undefined;
// 껍데기(shell.ts, 0.4.0~)가 띄운 브리지를 그대로 쓴다(SDK 를 두 번 기다리지 않게). 껍데기 없이 돌 때(개발·시험)는 직접
const shell = (globalThis as { __momoShell?: ShellInfo }).__momoShell;
const bridge = shell?.bridge ?? devBridge ?? (await waitForEvenAppBridge());
// 개발 서버에서만: 글라스로 가는 화면 호출을 콘솔에 한 줄씩 — 화면 호출 수를 시뮬레이터에서 센다
if (import.meta.env.DEV) {
  const b = bridge as unknown as Record<string, (a?: { containerName?: string }) => Promise<unknown>>;
  let n = 0;
  for (const m of ["createStartUpPageContainer", "rebuildPageContainer", "textContainerUpgrade", "updateImageRawData"]) {
    const f = b[m]!.bind(bridge);
    b[m] = (a) => {
      console.info(`[momo] 글라스 #${++n} ${m} ${a?.containerName ?? ""}`.trimEnd());
      return f(a);
    };
  }
}

async function load(key: string): Promise<string> {
  try {
    return (await bridge.getLocalStorage(key)) ?? "";
  } catch {
    return "";
  }
}

// ── 글라스 칸 ──
const ID: Record<BoxName, number> = { top: 1, mid: 2, caps: 3, batt: 6, status: 9 };
const NAMES = Object.keys(ID) as BoxName[];
/**
 * 글 칸 5개(위쪽 줄·가운데·자막·배터리 숫자 — 0.3.9~, 맨 아래 상태 줄 — 0.5.2~, SDK 한도 8) + 그림 칸 4개(위쪽 줄 날씨·배터리·우산 — 0.3.10~, 가운데 칸 첫 줄 앞 OTTO 아이콘 — 0.3.13~, SDK 한도 4). 모든 칸에 zOrderIndex 를 주고
 * (SDK 규칙: 한 칸이라도 쓰면 모든 칸이 써야 하고 값은 겹치면 안 된다, 큰 값이 앞) 그림을 글 밑에 둔다 — 글엔 바탕이 없어
 * 까만 띠가 위쪽 줄 글을 가리지 않는다(시뮬레이터 확인, research/2026-10-23-안경-힌트상자 A-메모 실험b). 누름은 가운데 칸이 받는다.
 * 새로 만든 그림 칸은 비어 있다(아이콘 없음).
 */
function containers() {
  for (const c of ICONS) c.onGlass = NO_ICON;
  const textObject = NAMES.map((name) => {
    const b = BOXES[name];
    return new TextContainerProperty({
      zOrderIndex: 10 + ID[name],
      xPosition: b.x,
      yPosition: b.y,
      width: b.w,
      height: b.h,
      borderWidth: 0,
      borderColor: 5,
      paddingLength: PAD,
      containerID: ID[name],
      containerName: name,
      content: shownText.get(name) ?? " ",
      isEventCapture: name === "mid" ? 1 : 0,
    });
  });
  const imageObject = ICONS.map(
    (c, i) => new ImageContainerProperty({ zOrderIndex: 1 + i, xPosition: c.band.x, yPosition: c.band.y, width: c.band.w, height: c.band.h, containerID: c.id, containerName: c.name }),
  );
  return { containerTotalNum: textObject.length + imageObject.length, textObject, imageObject };
}

// ── 글라스 글자: BLE 가 느려서 바뀐 것만, 모아서 ──
// 보내기는 하나씩 차례로(글끼리 겹쳐 보내면 연결이 깨진다는 보고 — NOTES 함정, glass-queue.ts), 그때의 마지막 글만 간다.
// 0.3.11~(2026-10-30 사용자 「회의 때 힌트가 하나도 안 뜬 것 같다」): 글 호출은 늘 하나만 떠 있게 하고, 보내는 동안 바뀐 칸은 마지막 글만 남긴다.
// 0.3.10 까지는 바뀔 때마다(150ms 마다) 줄에 넣어, 블루투스가 그보다 느리면 회의처럼 자막이 쉬지 않고 바뀔 때 줄이 끝없이 길어져
// 힌트 글이 그 뒤에 서 있다가 늦게(사라질 때쯤) 보일 수 있었다(가설 — 글라스 쪽 시간 기록이 없어 확인 못 함 → hint.glass 로 잰다).
// 보낼 칸이 여럿이면 힌트 칸(mid)부터.
const glass = new GlassQueue();
const shownText = new Map<string, string>([["mid", t("g2Hud.bootMid")]]);
const wantText = new Map<string, string>();
const TEXT_ORDER: BoxName[] = ["mid", "top", "batt", "caps", "status"];
let paintTimer: ReturnType<typeof setTimeout> | null = null;
let textSending = false;
/** 가운데 칸에 그린 힌트 번호(글을 바꿀 때 함께) — 글라스에 닿으면 OTTO에 hint.glass 로 알린다(한 번씩) */
let midHintId: number | null = null;
const hintAcked = new Set<number>();
function paint(name: BoxName, content: string) {
  wantText.set(name, content);
  if (paintTimer) return;
  paintTimer = setTimeout(() => {
    paintTimer = null;
    flushText();
  }, 150);
}
function flushText() {
  if (textSending) return;
  const n = TEXT_ORDER.find((k) => wantText.has(k) && wantText.get(k) !== shownText.get(k));
  if (!n) return;
  const c = wantText.get(n)!;
  const hintId = n === "mid" ? midHintId : null;
  shownText.set(n, c);
  textSending = true;
  void glass
    .run("text", () => bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: ID[n], containerName: n, content: c })))
    .then((ok) => {
      if (ok && hintId !== null && !hintAcked.has(hintId)) {
        hintAcked.add(hintId);
        momo.sendJson({ t: "hint.glass", id: hintId, at: Date.now() });
      }
    })
    .catch(() => {})
    .finally(() => {
      textSending = false;
      flushText();
    });
}

// ── 글라스 아이콘(0.3.2~ 날씨, 0.3.8~ 배터리, 0.3.10~ 우산 따로): 칸마다 그림 한 장. 아이콘이나 자리가 바뀔 때만 보낸다(그림 한 장 0.5~2초) ──
// 위쪽 줄이 꺼지면 까만 그림(그림 칸은 화면을 다시 짜지 않고는 숨길 수 없다 — NOTES). 그림끼리는 glass 줄이 하나씩.
// 그리기(PNG 만들기)는 줄 밖에서 미리, 보내는 사이 바뀌면 끝난 뒤 마지막 것만 보낸다.
/** 아이콘 없음(까만 띠) */
const NO_ICON = "";
interface IconChannel {
  id: number;
  name: string;
  band: Box;
  /** 지금 글라스 띠에 그려진 것(「kind@x」, 없음 NO_ICON — 화면을 새로 만들면 빈 칸)·그릴 것 */
  onGlass: string;
  want: string;
  sending: boolean;
}
/**
 * 0.4.5~ 그림 칸 4개(SDK 한도): 위쪽 줄 날씨·우산 한 칸(id 4 「icon」, TOP_BAND), 배터리(id 5), 자막 화자 그림 줄(id 7 「speakers」, SPEAKER_BAND), OTTO(id 8).
 * 띠마다 그림 여럿(icon.ts bandKey 열쇠 「kind@x[@y]|…」 — 같으면 다시 안 보낸다).
 * 0.4.4 까지: 시간 뒤 날씨 아이콘(id 4 「icon」 — 0.3.12~ 시간 뒤, 0.3.10~0.3.11 은 날짜 앞, 0.3.2~0.3.9 는 가운데 띠에서 우산과 번갈아), 오른쪽 배터리 그림(id 5 「battery」, 0.3.8~ — 숫자는 그 뒤 글 칸 「batt」 id 6),
 * 기온 뒤 우산(id 7 「rain」, 0.3.10~). 모두 위쪽 줄이 켜질 때 그림, 꺼지면 까맘. 보내는 차례는 이 배열 차례(날씨 → 배터리 → 우산).
 */
const ICONS: IconChannel[] = [
  { id: 4, name: "icon", band: TOP_BAND, onGlass: NO_ICON, want: NO_ICON, sending: false },
  { id: 5, name: "battery", band: BATT_BAND, onGlass: NO_ICON, want: NO_ICON, sending: false },
  { id: 7, name: "speakers", band: SPEAKER_BAND, onGlass: NO_ICON, want: NO_ICON, sending: false },
  // 힌트 앞 OTTO 아이콘(0.3.13~ — 2026-11-03 사용자 「머리글을 OTTO를 대표하는 아이콘으로」). 그림 칸 4개 = SDK 한도
  { id: 8, name: "momo", band: MOMO_BAND, onGlass: NO_ICON, want: NO_ICON, sending: false },
];
function syncIcon(c: IconChannel, want: string) {
  c.want = want;
  if (c.sending || c.want === c.onGlass) return;
  c.sending = true;
  const key = c.want;
  void (async () => {
    let ok = false;
    try {
      const imageData = await drawIconBand(key, c.band.w, c.band.h);
      const r = await glass.run("image", () => bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: c.id, containerName: c.name, imageData })));
      ok = r === ImageRawDataUpdateResult.success;
      if (ok) c.onGlass = key;
    } catch {
      // 다음 화면 고치기에 다시
    } finally {
      c.sending = false;
    }
    // 보내는 사이 바뀌었으면 그것까지(실패면 다음 화면 고치기에 — 10초마다·분마다 고친다)
    if (ok && c.want !== c.onGlass) syncIcon(c, c.want);
  })();
}

const created = await glass.run("page", () => bridge.createStartUpPageContainer(new CreateStartUpPageContainer(containers())));
// 「지금 바꾸기」·「새로 불러오기」(location.reload) 뒤엔 안경에 앞 판 화면이 남아 있어 만들기가 안 되고 앞 판 칸 배치가 그대로 남는다(가설 —
// 11-09 0.5.2 실기: 새 상태 줄 칸이 안 보이고 앞 판 자리에 글이 들어감). 만들기가 안 되면 다시 짜서 이 판의 칸으로 바꾼다.
// 결과는 껍데기 notes 로 OTTO connected 기록에 남는다(「page 1 rebuild true」).
let pageNote = `page ${String(created)}`;
if (created !== 0) { // 0 = StartUpPageCreateResult.success(껍데기 SDK 를 거치지 않게 숫자로)
  const ok = await glass.run("page", () => bridge.rebuildPageContainer(new RebuildPageContainer(containers()))).catch(() => false);
  pageNote += ` rebuild ${String(ok)}`;
}
shell?.loader.notes.push(pageNote);
// 화면을 만들었으면 껍데기에 「정상으로 켜짐」 — 서버 판이면 이때 폰에 저장(loader.ts)
shell?.loader.started();

let hud: Hud | null = null;

// ── 기기 ID·토큰 ──
let deviceId = await load("momo.deviceId");
if (!/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  deviceId = `g2-${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  await bridge.setLocalStorage("momo.deviceId", deviceId);
}
const savedToken = (await load("momo.token")) || null;

// ── 상태 ──
let link: LinkState = { kind: "connecting" };
/** 서버에 지금 도는 것보다 새 판(0.4.7~ checkUpdate) */
let update: { version: string; sha: string } | null = null;
/** 마이크 켜기가 잇따라 실패한 횟수 */
let micFails = 0;
let micOn = false;
/** 소리를 받는 마이크(0.5.1~ 설정 「폰 마이크로 듣기」, 플러그인 안 저장 momo.micSource — 다시 켜도 그대로) */
let micSource: MicSource = (await load("momo.micSource")) === "phone" ? "phone" : "glasses";
/** 마지막으로 들어온 소리 조각의 출처(진단 — 폰 마이크가 실제로 쓰이는지 실기 확인용) */
let heardSource: string | null = null;
const micInput = () => (micSource === "phone" ? AudioInputSource.Phone : AudioInputSource.Glasses);
let listeningSince: number | null = null;
let frames = 0;
let audioMs = 0;
/** 글라스 소리가 마지막으로 들어온 시각(마이크를 켠 뒤) */
let lastAudioAt: number | null = null;
/** 확정 자막(최근 것)과 지금 말하는 중인 중간 자막 — 폰 화면 목록·글라스 자막 칸 */
const finals: Line[] = [];
let partial: Line | null = null;
/** 마지막 자막(중간·확정)이 온 시각 — 이 뒤 CAPTION_MS 동안 글라스 자막 칸에 보인다 */
let lastCaptionAt = 0;
/** 자막 번호별 한국어 번역(0.3.6~ core translation) — 외국어 말에만 붙여 보인다(글라스 「▷ 번역」·폰 원문 아래) */
const kos = new KoBook();
/** 보일 자막(외국어 말이면 번역을 붙인 사본) */
const withKo = (c: Line): Line => kos.attach(c);
/** 실시간 비서 힌트 카드(글라스) */
const hints = new HintCard();
/** 폰 화면 힌트 목록(받은 차례, 최근 30개) */
const shownHints: ShownHint[] = [];
/** core 설정(0.3.0~) — 붙을 때마다 다시 받는다. null: 아직 못 받음(옛 core 면 끝내 안 옴) */
let settings: G2Settings | null = null;
/** 오늘·내일 일정(0.3.0~) — null: core 가 안 보냄(옛 core) */
let agenda: AgendaItem[] | null = null;
/** 지금 상황 한 줄(0.3.7~)과 받은 때 — 옛 core 면 끝내 null */
let situation: { text: string; at: number } | null = null;
/** 지금 나오는 곡 「가수 - 제목」(0.4.6~ core song) — 오른쪽 아래(자막 칸 맨 아래 줄 오른쪽). 다시 붙을 때마다 비우고 core 가 다시 보낸다 */
let nowSong = "";
/** 지금 대화 요점(0.3.11~)과 받은 때 — 힌트가 없을 때 가운데 칸에 */
let recap: { lines: string[]; at: number } | null = null;
/**
 * 말하는 중에 온 보통 힌트(0.3.14~ — 11-04 힌트 쓸모 조사 「말 틈에 띄우기」): 말하는 중 자막이 GAP_QUIET_MS 동안 안 바뀌면(말이 끊기면)
 * 띄우고, 그래도 GAP_WAIT_MS 넘게 못 띄우면 그냥 띄운다. 직접 묻거나 부른 것(우선 장면)은 바로.
 */
let pendingHint: { h: Hint; since: number } | null = null;
let lastPartialAt = 0;
const GAP_QUIET_MS = 1500;
const GAP_WAIT_MS = 6000;
/** "otto" 는 core U14b 가 OTTO 부름 답에 붙이는 장면, "momo" 는 옛 core 와 섞일 때를 위해 남김 */
const PRIORITY_HINT_SCENES = new Set(["curious", "command", "otto", "momo", "deadline"]);
/** 화면 꺼짐 막기 */
const wake = new KeepAwake(navigator as never, () => refresh());
/** 앱이 끝남(cleanup) — 그 뒤로는 마이크를 켜지 않고 소리도 보내지 않는다 */
let cleaned = false;
/** 한 번 눌러 위쪽 줄을 켠 때 — 이 시각까지 보인다 */
let litUntil = 0;
/** 한 번 눌렀을 때 위쪽 줄이 보이는 시간(core screen 메시지 — 설정 시트) */
let litMs = LIT_MS;
/** 위쪽 줄(대시보드) 늘 켜 두기(core screen 메시지 — 설정 시트, 2026-10-27 사용자) */
let always = false;
/**
 * 앱을 켜고 처음 OTTO에 붙었을 때: 위쪽 줄과 「OTTO 연결됨」을 litMs 동안 보인다(2026-10-27 사용자 「처음엔 보여줘야지, 바로 꺼버리니까 좀 그렇다」).
 * 다시 붙을 때(끊겼다 돌아옴)는 안 한다. 0 이면 아직 처음 붙기 전
 */
let greetAt = 0;
let greetUntil = 0;

let device: {
  battery?: number | undefined;
  wearing?: boolean | undefined;
  charging?: boolean | undefined;
  /** 글라스↔폰 연결(DeviceConnectType) */
  glasses?: string | undefined;
  inCase?: boolean | undefined;
} = {};

/** 힌트를 띄우고 폰 화면 목록에 남긴다 */
function showHint(h: Hint, now: number) {
  hints.show(h, now);
  shownHints.push({ ...h, at: now });
  if (shownHints.length > 30) shownHints.splice(0, shownHints.length - 30);
}

/** 다음에 화면이 바뀔 때(위쪽 줄 꺼짐·힌트·자막 사라짐·시계 분 바뀜) 화면을 고친다 */
let nextTimer: ReturnType<typeof setTimeout> | null = null;
function armNext(now: number) {
  if (nextTimer) clearTimeout(nextTimer);
  const minute = Math.floor(now / 60_000) * 60_000 + 60_000;
  const capsUntil = lastCaptionAt + CAPTION_MS;
  const sitUntil = situation ? situation.at + SITUATION_MS : null;
  const recapUntil = recap ? recap.at + RECAP_MS : null;
  // 말 틈 기다리는 힌트: 말이 끊길 때나 기다림이 다할 때 다시 본다
  const pendingAt = pendingHint ? Math.min(lastPartialAt + GAP_QUIET_MS, pendingHint.since + GAP_WAIT_MS) : null;
  const at = Math.min(
    minute,
    ...[litUntil > now ? litUntil : null, hints.nextChange(now), capsUntil > now ? capsUntil : null, sitUntil !== null && sitUntil > now ? sitUntil : null, recapUntil !== null && recapUntil > now ? recapUntil : null, pendingAt !== null ? Math.max(pendingAt, now + 1) : null].filter(
      (t): t is number => t !== null,
    ),
  );
  nextTimer = setTimeout(refresh, Math.max(0, at - now) + 50);
}

/** 화면 고치기. 한 곳의 실수가 연결·소리까지 멈추지 않게 오류는 여기서 막는다(0.1.10 사고) */
function refresh() {
  try {
    refreshScreen();
  } catch (e) {
    console.error("[momo] 화면 고치기 실패", e);
  }
}

function refreshScreen() {
  const now = Date.now();
  // 말 틈에 띄우기(0.3.14~): 말이 GAP_QUIET_MS 끊겼거나 GAP_WAIT_MS 기다렸으면 이제 띄운다
  if (pendingHint && (now - lastPartialAt >= GAP_QUIET_MS || now - pendingHint.since >= GAP_WAIT_MS)) {
    showHint(pendingHint.h, now);
    pendingHint = null;
  }
  const ready = link.kind === "ready";
  // 가운데 칸 한 줄은 자막 칸과의 구분선 자리(0.3.11~) — 힌트는 3줄까지(0.5.2~ 칸 4줄)
  const hint = ready ? hints.lines(now, boxWidth(BOXES.mid), boxLines(BOXES.mid) - 1, undefined, iconSlot()) : null;
  // 자막은 아래 칸에 — 힌트와 함께 보일 수 있다
  // 지금 나오는 곡(0.4.6~ — 11-05 사용자 「노래 인식되면 하단 우측에」, 「노래가 나오면 화면을 켬」): 자막 칸 맨 아래 상태 줄 오른쪽(0.4.8~ 자막 아래 따로 한 줄). 지금 상황은 그만큼 비켜 쓴다
  const song = ready && nowSong ? songLabel(nowSong) : "";
  const reserve = song ? getTextWidth(song) + SONG_GAP : 0;
  const capView = captionView(finals.slice(-6).map(withKo), partial && withKo(partial), lastCaptionAt, now);
  const caps = capView.text;
  let notice = "";
  if (link.kind === "pair") notice = t("g2Hud.pairGlass", { code: link.code });
  // 다른 기기로 넘어감(12-07 한 번에 하나): 다시 붙지 않는다 — 앱을 다시 열면 안경이 가져온다
  else if (link.kind === "replaced") notice = replacedNotice(link.by);
  else if (ready && now < greetUntil) notice = t("g2Hud.connected");
  // 켜기를 3번 다시 해도 안 될 때만(잠깐 켜는 중은 안 띄운다) — 한 번 누르면 다시 켜 본다
  else if (ready && !micOn && micFails > 3) notice = t("g2Hud.micFailedGlass");
  const lit = always || now < litUntil || !!hint || !!caps || link.kind === "pair";
  // 위쪽 줄(0.3.12~): 요일 날짜 시간  [날씨] 최저/지금/최고°C  [☂] 비 소식 … 오른쪽 [배터리] 45%(0.3.8~ — 연결 표시는 없앰).
  // 아이콘 자리만큼 띄어 쓰고(iconSlot) 그 자리에 그림 칸으로 아이콘
  const wx = lit ? weatherNow(hud) : null;
  // 오른쪽 배터리 「[그림] 45%」(0.3.8~, 0.3.9~ 그림이 앞·숫자는 따로 글 칸): 위쪽 줄 글은 그 자리만큼 늘 좁힌다
  const batt = wx ? batteryOf(device.battery, device.glasses === DeviceConnectType.Connected) : null;
  const bar = wx ? topBar(dateText(new Date(now)), wx, rainSoon(hud, new Date(now)), boxWidth(BOXES.top) - BATT_ROOM) : null;
  // 빈 화면엔 아무것도(0.3.8~ — 연결 문제 때 오른쪽 위에 띄우던 연결 상태도 없앰, 2026-10-30 사용자 「연결 표시는 걍 없애」)
  paint("top", bar ? bar.text : " ");
  // 날씨·우산은 한 그림 칸(0.4.5~)
  syncIcon(ICONS[0]!, bandKey(topBandItems(bar)));
  // 0.3.14~0.4.4 의 배터리 뒤 쌓아 둔 힌트 수 「·N」은 없앰(0.4.5 — core 가 힌트를 쌓지 않고 차례로 띄움, hint-queue)
  paint("batt", bar && batt ? batt.text : " ");
  syncIcon(ICONS[1]!, bar && batt ? `${batt.icon}@0` : NO_ICON);
  midHintId = hint ? hints.currentId(now) : null;
  // 자막이 없고 위쪽 줄이 켜져 있으면 맨 아래 줄에 지금 상황(0.3.7~)
  // 맨 아래 상태 줄(0.4.8~ 자막과 함께): 지금 상황 · 오른쪽 곡
  // 0.5.2~ 상태 줄은 자막 칸 아래 따로 칸(사이 STATUS_GAP)
  const statusText = statusLineText(situationText(situation?.text ?? null, situation?.at ?? 0, now, lit, boxWidth(BOXES.status) - reserve), song);
  // 가운데 칸(0.3.13~): 힌트, 없으면 대화 자막이 떠 있는 동안만 지금 대화 요점(0.3.14~ — 눌러서 켠 화면엔 안 보임, 11-04 사용자 「너무 오래전 대화도 계속 뜬다」)
  // 둘 다 OTTO 아이콘 + 내용, 자막 칸에 글이 있으면 맨 아래 구분선
  const recapNow = !hint && !!caps && ready && recap && recap.lines.length && now - recap.at < RECAP_MS ? recapBlock(recap.lines, boxWidth(BOXES.mid), boxLines(BOXES.mid) - 1, undefined, iconSlot()) : null;
  paint("mid", midText(hint ?? recapNow, notice, !!(caps + statusText).trim()));
  // OTTO 아이콘: 힌트·대화 요점 모두 첫 줄 앞에 하나만(0.3.13~ — 사용자 「꽃은 항상 1개만」)
  syncIcon(ICONS[3]!, hint || recapNow ? "momo@0" : NO_ICON);
  paint("caps", caps || " ");
  paint("status", statusText || " ");
  // 자막 줄마다 화자 그림(0.4.5~) — 자막이 없으면(지금 상황 줄 포함) 비움
  syncIcon(ICONS[2]!, caps ? bandKey(speakerBandItems(capView.speakers)) : NO_ICON);
  armNext(now);
  render({
    now,
    build: __G2_BUILD__,
    update,
    versionNote: shell ? versionNote({ build: shell.build, src: shell.loader.src, notes: shell.loader.notes }, __G2_BUILD__.sha) : "",
    finals: finals.map(withKo),
    partial: partial && withKo(partial),
    link,
    micOn,
    micFails,
    since: listeningSince,
    frames,
    audioMs,
    bufferedMs: momo.bufferedMs,
    droppedMs: momo.droppedMs,
    skippedMs: momo.skippedMs,
    rttMs: momo.rttMs,
    audioAgeMs: micOn && listeningSince !== null ? now - (lastAudioAt ?? listeningSince) : null,
    device,
    deviceId,
    created,
    hints: shownHints,
    agenda,
    situation: situation && now - situation.at < SITUATION_MS ? situation.text : null,
    settings,
    micSource,
    heardSource,
    wake: wake.state,
    loc: { ...locStatus, sent: locs.sent, buffered: locs.size },
  });
}

/**
 * 마이크 켜기(0.3.0~ 켜기만 — 끄기는 cleanup 에서만). 앱이 끝난 뒤엔 켜지 않는다.
 * 켜지지 않으면(글라스 화면이 안 만들어졌을 때 등) 화면을 다시 짜고 다시 켠다(restoreGlasses, 5초에 한 번) — 3번까지,
 * 그 뒤는 글라스를 한 번 누르면 다시 해 본다.
 */
async function micUp() {
  // 다른 기기로 넘어간 뒤엔 마이크를 다시 켜지 않는다(앞으로 나옴·글라스 다시 붙음에도) — 앱을 다시 열 때까지
  if (cleaned || link.kind === "replaced") return;
  const ok = await bridge.audioControl(true, micInput()).catch(() => false);
  if (cleaned) return;
  // 이미 켜져 있을 때 다시 켜면 실패로 답하는 경우가 있다(시뮬레이터) — 소리가 오고 있으면 켜짐 그대로
  const flowing = lastAudioAt !== null && Date.now() - lastAudioAt < 3000 && micOn;
  micOn = ok !== false || flowing;
  if (micOn) micFails = 0;
  else if (++micFails <= 3) {
    console.warn(`[momo] 마이크를 못 켬(${micFails}) — 화면을 다시 짜고 다시 켭니다`);
    // 다시 짜기는 5초에 한 번만 되므로 두 번째부터는 6초 뒤
    setTimeout(() => void restoreGlasses(), micFails === 1 ? 1000 : 6000);
  }
  if (micOn && listeningSince === null) listeningSince = Date.now();
  if (micOn) lastAudioAt = Date.now(); // 켠 때부터 소리 없음을 잰다
  refresh();
}

// ── 새 판 알림·새로 불러오기(0.4.7~ update.ts) ── 껍데기로 켠 때만(개발 서버는 껍데기가 없다)
let checkingUpdate = false;
async function checkUpdate() {
  if (!shell || cleaned || checkingUpdate) return;
  const token = await load("momo.token");
  if (!token) return;
  checkingUpdate = true;
  try {
    const r = await fetchText(`${httpBase(SERVER)}/g2/app/remote.json?t=${Date.now()}`, { authorization: `Bearer ${token}`, "x-momo-device": deviceId }, 5000);
    if (r.status !== 200) return;
    const n = newerRemote(r.text, __G2_BUILD__, parseBad(await load(KEYS.bad)));
    if (n?.sha !== update?.sha) {
      update = n;
      refresh();
    }
  } catch {
    /* 다음에 다시 */
  } finally {
    checkingUpdate = false;
  }
}
// 누르면 페이지를 새로 불러온다 → 껍데기가 처음부터(서버 판 받기). 정리(마이크·연결 끄기)는 beforeunload 의 cleanup —
// 새로 불러오기가 안 먹는 앱이면 아무 일도 없이 그대로 돈다(미리 끄지 않는다)
let reloading = false;
onReload(() => {
  if (reloading) return;
  reloading = true;
  console.info(`[momo] 새로 불러오기(지금 ${__G2_BUILD__.version} ${__G2_BUILD__.sha}${update ? ` → ${update.version} ${update.sha}` : ""})`);
  setTimeout(() => (reloading = false), 5000);
  location.reload();
});
setInterval(() => void checkUpdate(), UPDATE_CHECK_MS);
setTimeout(() => void checkUpdate(), 30_000);

// 설정 시트에서 바꿈: 바로 그리고 core 에 바꾼 칸만 보낸다(core 가 저장하고 settings·screen 을 다시 보낸다)
onSettingsChange((p) => {
  if (link.kind !== "ready" || !settings) return;
  settings = applyPatch(settings, p);
  momo.sendJson({ t: "settings.set", ...p });
  refresh();
});

// 폰 마이크로 듣기(0.5.1~): 저장하고, 마이크를 끈 뒤 고른 쪽으로 다시 켠다(소리가 안 오면 watchAudio 가 다시 켜 본다)
let switchingMic = false;
onMicSource((src) => {
  if (src === micSource || switchingMic || cleaned) return;
  micSource = src;
  switchingMic = true;
  console.info(`[momo] 마이크 바꿈 → ${src}`);
  void bridge.setLocalStorage("momo.micSource", src).catch(() => false);
  micOn = false;
  micFails = 0;
  refresh();
  void (async () => {
    await bridge.audioControl(false).catch(() => false);
    switchingMic = false;
    await micUp();
  })();
});

// ── 폰 위치(0.2.4~, location.ts → core g2/places.ts) ── 실패해도 마이크·화면은 그대로(모두 막는다)
const locs = new LocBuffer();
const locStatus = newLocStatus();
const loc = bridge as unknown as {
  startAppLocationUpdates?: (o: object) => Promise<boolean>;
  getAppLocation?: (o: object) => Promise<unknown>;
  onAppLocationChanged?: (cb: (l: unknown) => void) => () => void;
};
function sendLocs() {
  if (link.kind === "ready" && locs.size) momo.sendJson({ t: "locs", points: locs.take() });
}
function gotLoc(l: unknown) {
  const p = toPoint(l as Parameters<typeof toPoint>[0], Date.now());
  if (!p) return;
  locStatus.fixes++;
  locStatus.lastFixAt = Date.now();
  locs.push(p);
  sendLocs();
}
/** 연속 받기 켜기 — 0.2.6 부터 안 쓴다(소리 끊김 가설, location.ts). 다시 쓰려면 붙을 때 부른다 */
function startLocation() {
  try {
    if (!loc.startAppLocationUpdates) {
      locStatus.start = "error";
      locStatus.err = "SDK 에 startAppLocationUpdates 없음"; // i18n-ignore — 쓰지 않는 길(0.2.6~)의 개발자 진단 글
      return;
    }
    void loc
      .startAppLocationUpdates({ accuracy: AppLocationAccuracy.Medium, distanceFilter: 30, intervalMs: 60_000 })
      .then((ok) => (locStatus.start = ok ? "ok" : "refused"))
      .catch((e: unknown) => ((locStatus.start = "error"), (locStatus.err = t("g2Hud.locStartErr", { err: errText(e) }))));
  } catch (e) {
    // 권한이 없거나 옛 Even 앱
    locStatus.start = "error";
    locStatus.err = t("g2Hud.locStartErr", { err: errText(e) });
  }
}
function pollLocation() {
  try {
    void loc
      .getAppLocation?.({ accuracy: AppLocationAccuracy.Medium, timeoutMs: 15_000 })
      ?.then((l) => (l ? gotLoc(l) : locStatus.empty++))
      .catch((e: unknown) => (locStatus.err = t("g2Hud.locAskErr", { err: errText(e) })));
  } catch (e) {
    locStatus.err = t("g2Hud.locAskErr", { err: errText(e) });
  }
}
try {
  loc.onAppLocationChanged?.(gotLoc);
} catch {
  // 위와 같음
}
setInterval(pollLocation, POLL_MS);

const momo = new MomoLink(
  SERVER,
  deviceId,
  savedToken,
  {
    state: (s) => {
      link = s;
      if (s.kind === "ready" && !greetAt) {
        greetAt = Date.now();
        greetUntil = litUntil = greetAt + litMs;
      }
      // 다시 붙을 때마다 core 가 설정을 새로 보낸다 — 옛 core 로 붙으면 안 오므로 비워 둔다(설정 시트 안내)
      if (s.kind === "connecting") settings = null;
      // 곡은 붙을 때(ready 뒤) core 가 나오는 중일 때만 보낸다 — 연결이 바뀔 때마다 비워 끊긴 사이 끝난 곡이 남지 않게
      nowSong = "";
      if (s.kind === "ready" && !micOn) void micUp();
      // 다른 기기로 넘어감: 안경 마이크를 끈다(소리를 보낼 곳이 없다 — 배터리)
      if (s.kind === "replaced") {
        micOn = false;
        void bridge.audioControl(false).catch(() => false);
      }
      if (s.kind === "ready") {
        pollLocation();
        sendLocs();
      }
      refresh();
    },
    paired: (token) => void bridge.setLocalStorage("momo.token", token),
    caption: (c) => {
      if (c.final) {
        if (partial?.id === c.id) partial = null;
        if (c.text) finals.push(c);
        if (finals.length > 200) finals.splice(0, finals.length - 200);
      } else {
        partial = c;
        lastPartialAt = Date.now();
      }
      // 글라스 자막 칸: 언어를 가리지 않고 모두(0.2.8 — 0.1.26 처럼)
      lastCaptionAt = Date.now();
      refresh();
    },
    hud: (h) => {
      hud = h as Hud;
      refresh();
    },
    hint: (h) => {
      const now = Date.now();
      // 말하는 중이면 말 틈까지 기다린다(우선 장면은 바로)
      if (!PRIORITY_HINT_SCENES.has(h.scene) && now - lastPartialAt < GAP_QUIET_MS) pendingHint = { h, since: now };
      else showHint(h, now);
      refresh();
    },
    settings: (st) => {
      settings = st;
      // 폰 화면 시각·일정 날짜를 주인 시간대로(안경 위쪽 시계는 폰 시계 그대로)
      if (st.timeZone) setOwnerTimeZone(st.timeZone);
      // 주인 언어(O-51 ②-2b): 바뀌면 폰 화면 틀 글도 다시
      if (st.language && applyLanguage(st.language)) relabelUi();
      refresh();
    },
    agenda: (items) => {
      agenda = items;
      refresh();
    },
    situation: (text) => {
      situation = text ? { text, at: Date.now() } : null;
      refresh();
    },
    recap: (lines) => {
      recap = lines.length ? { lines, at: Date.now() } : null;
      refresh();
    },
    song: (text) => {
      nowSong = text;
      refresh();
    },
    screen: (sec, on) => {
      always = on === true;
      litMs = litMsOf(sec);
      // 붙자마자 오므로 처음 인사 시간도 설정 초로 맞춘다
      if (Date.now() < greetUntil) greetUntil = litUntil = greetAt + litMs;
      refresh();
    },
    // 다듬은 문단: 그 확정 자막들을 지우고 첫 자리에 문단 하나를 넣는다
    revision: (r) => {
      const ids = new Set(r.ids);
      const first = finals.findIndex((c) => ids.has(c.id));
      // 다듬은 문단은 화자·연결·언어를 첫 말에서 이어 받는다(0.4.2~ 화자 기호가 빠지지 않게)
      const from = first >= 0 ? finals[first]! : null;
      for (let i = finals.length - 1; i >= 0; i--) if (ids.has(finals[i]!.id)) finals.splice(i, 1);
      finals.splice(first < 0 ? finals.length : first, 0, {
        id: r.id,
        at: r.at,
        text: r.text,
        final: true,
        refined: true,
        ...(from?.speaker !== undefined ? { speaker: from.speaker } : {}),
        ...(from?.stream !== undefined ? { stream: from.stream } : {}),
        ...(from?.lang !== undefined ? { lang: from.lang } : {}),
      });
      kos.revise(r.ids, r.id);
      refresh();
    },
    // 번역(0.3.6~ 되살림, 좌우 칸 없이 자막 칸 안에서): 자막 번호에 붙여 두고, 그 말이 외국어면 자막 칸·폰 화면에 보인다.
    // 지금 보이는 외국어 말의 번역이면 자막 칸을 그때부터 다시 CAPTION_MS(바뀐 글을 읽을 시간). 지금 운영 core 처럼 안 보내면 0.3.5 화면 그대로.
    translation: (t) => {
      const target = partial?.id === t.id ? partial : finals.findLast((c) => c.id === t.id);
      if (!kos.put(t, !!target?.final)) return;
      const now = Date.now();
      if (target && isForeign(target) && now - lastCaptionAt < CAPTION_MS) lastCaptionAt = now;
      refresh();
    },
  },
  undefined,
  __G2_BUILD__,
  shell ? { build: shell.build, src: shell.loader.src, waitMs: shell.loader.waitMs, notes: shell.loader.notes.slice(0, 6) } : undefined,
);
momo.start();
void wake.request();
// 앱이 켜지면 OTTO 연결을 기다리지 않고 바로 마이크를 켠다(0.3.0~ — 연결 전 소리는 link.ts 가 3분까지 모아 둔다)
void micUp();

// ── 소리·입력 ──
// 누름(CLICK_EVENT)은 0 이라 protobuf 에서 빠져 오므로, 봉투가 있을 때만 기본값을 누름으로 본다(템플릿 주석 참고).
const typeOf = (e?: { eventType?: OsEventTypeList }) => (e ? (e.eventType ?? OsEventTypeList.CLICK_EVENT) : null);
const unsubscribe = bridge.onEvenHubEvent((event) => {
  const pcm = event.audioEvent?.audioPcm;
  if (pcm && pcm.length) {
    // 다른 기기로 넘어간 뒤 끈 마이크에서 늦게 온 소리는 버린다(마이크 켜짐으로 되돌리지 않게)
    if (cleaned || link.kind === "replaced") return;
    heardSource = event.audioEvent?.source ?? null;
    const ms = pcm.length / BYTES_PER_MS;
    momo.pushPcm(pcm, Date.now() - ms);
    lastAudioAt = Date.now();
    // 켜기 답이 실패로 와도 소리가 들어오면 듣는 중(이미 켜져 있을 때 다시 켜면 실패로 답하는 경우 — 시뮬레이터에서 봄)
    if (!micOn) {
      micOn = true;
      micFails = 0;
      if (listeningSince === null) listeningSince = Date.now();
      refresh();
    }
    frames++;
    audioMs += ms;
    return;
  }
  const t = typeOf(event.sysEvent) ?? typeOf(event.textEvent);
  if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    void bridge.shutDownPageContainer(1);
    return;
  }
  if (t === OsEventTypeList.CLICK_EVENT) {
    // 한 번 누름 = 위쪽 줄 켜기 — 마이크는 끄지 않는다(0.3.0~). 힌트 담기는 없앴다(2026-10-28 사용자 「힌트담기 기능은 없애자」).
    // 마이크를 켜지 못한 채 멈춰 있으면(3번 다시 해도 실패) 한 번 누름이 다시 켜 본다
    const now = Date.now();
    litUntil = now + litMs;
    if (link.kind === "ready" && !micOn && micFails > 3) {
      micFails = 0;
      void micUp().then(sendStat);
    }
    refresh();
    return;
  }
  if (t === OsEventTypeList.SYSTEM_EXIT_EVENT || t === OsEventTypeList.ABNORMAL_EXIT_EVENT) cleanup();
});

type Status = { connectType?: string; batteryLevel?: number; isWearing?: boolean; isCharging?: boolean; isInCase?: boolean };
const fromStatus = (s: Status) => ({ battery: s.batteryLevel, wearing: s.isWearing, charging: s.isCharging, glasses: s.connectType, inCase: s.isInCase });
const sendStat = () =>
  momo.sendJson({
    t: "stat",
    battery: device.battery,
    wearing: device.wearing,
    charging: device.charging,
    glasses: device.glasses,
    inCase: device.inCase,
    micOn,
    // 착용·케이스 자동 끔은 0.3.0 에 없앴다 — 늘 null(OTTO log.jsonl 의 mic 줄 모양은 그대로)
    micHold: null,
    bufferedMs: momo.bufferedMs,
    skippedMs: Math.round(momo.skippedMs),
    // SDK 에서 받은 소리(켠 뒤 누적) — OTTO가 받은 소리와 견줘 끊김이 폰 앞(블루투스)인지 OTTO 쪽인지 가린다(2026-10-29 자막 끊김 조사)
    audioMs: Math.round(audioMs),
    frames,
    loc: { ...locStatus, sent: locs.sent, buffered: locs.size },
  });

// ── 글라스가 폰과 끊겼다 다시 붙을 때 ──
// 2026-10-19: 글라스가 끊기자(배터리 0·착용 아님으로 보임) 글라스의 OTTO 화면이 닫히고 소리가 끊겼는데, 폰의 플러그인은 그대로 살아 있었다.
// 다시 붙어도 아무도 화면·마이크를 다시 켜지 않아 닫힌 채였다. 끊김·다시 붙음 때의 동작은 Even 문서에 없어서
// 다시 붙으면 화면을 다시 짜고(rebuild, 안 되면 처음처럼 create) 마이크를 다시 켠다. 칸 글은 마지막으로 보낸 글로 만든다.
let restoring = false;
let lastRestoreAt = 0;
async function restoreGlasses() {
  if (restoring || Date.now() - lastRestoreAt < 5000) return;
  restoring = true;
  lastRestoreAt = Date.now();
  try {
    const ok = await glass.run("page", () => bridge.rebuildPageContainer(new RebuildPageContainer(containers()))).catch(() => false);
    if (!ok) await glass.run("page", () => bridge.createStartUpPageContainer(new CreateStartUpPageContainer(containers()))).catch(() => 0);
    await micUp();
    refresh();
  } finally {
    restoring = false;
  }
}

// 착용·케이스는 보이기만 한다(폰 화면 위 한 줄·OTTO stat) — 마이크는 건드리지 않는다(0.3.0~)
bridge.onDeviceStatusChanged((s) => {
  const prev = device.glasses;
  device = fromStatus(s as Status);
  if (s.connectType === DeviceConnectType.Connected && prev !== undefined && prev !== DeviceConnectType.Connected) void restoreGlasses();
  // 연결이 바뀌면 바로 알린다(OTTO가 시각과 함께 적는다)
  if (prev !== device.glasses) sendStat();
  refresh();
});
void bridge.getDeviceInfo().then((d) => {
  if (!d?.status) return;
  device = fromStatus(d.status as Status);
  refresh();
});

// 마이크를 켜 뒀는데 글라스 소리가 15초 넘게 안 오면 마이크를 다시 켜 보고, 그래도 30초 넘게 없으면 화면부터 다시 짠다
// (글라스 연결 상태가 안 바뀌고 소리만 멈추는 경우 대비). 글라스가 끊겨 있으면 다시 붙을 때(restoreGlasses)까지 기다린다.
let lastRearmAt = 0;

function watchAudio() {
  if (cleaned || !micOn || link.kind !== "ready" || device.glasses === DeviceConnectType.Disconnected) return;
  const now = Date.now();
  const quiet = now - (lastAudioAt ?? now);
  if (quiet > 45_000) void restoreGlasses();
  else if (quiet > 15_000 && now - lastRearmAt > 30_000) {
    lastRearmAt = now;
    void bridge.audioControl(true, micInput()).catch(() => false);
  }
}

// 10초마다 상태 보고(배터리 시간당 소모·착용 여부를 재기 위해)와 연결 확인(왕복 시간)
setInterval(() => {
  momo.ping();
  sendStat();
  watchAudio();
  refresh();
}, 10_000);

// 앱이 다시 앞으로: 연결 확인, 마이크 다시 켜기
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  momo.nudge();
  void checkUpdate();
  void micUp();
  void wake.request();
});

function cleanup() {
  if (cleaned) return;
  cleaned = true;
  void bridge.audioControl(false);
  momo.stop();
  unsubscribe();
}
window.addEventListener("beforeunload", cleanup);
refresh();
