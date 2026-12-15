// 안경 서비스 모듈(U14b): 모모 main.ts 의 「G2 …」 조립(g2Env·askG2·HUD·Kakao·음악 찾기·힌트 장면·안경 → OTTO 대화·기한·떠남)과
// machine 리스너 /g2/stream·/g2/app/*·/g2/probe.*, web 리스너 /api/g2/* 와 폰 마이크 WebSocket 을 한 모듈로 옮긴 것.
//
// - setup: G2Service 를 만들되 타이머는 켜지 않는다(start:false). 받아쓰기 엔진·소리 분류는 asr 모듈("g2.asr")에서, 기억은 agent, 일정은 google.
//   ctx.services "g2"(G2Service)·"g2.limitNotice"(accounts 모듈이 모델 한도 때 부름)를 내준다. 대화 정리(talks)에 둘레 글을 단다.
// - routes.web: /api/g2/*(연결 번호 허용·기기·설정·실시간 보기·힌트 기록 …). routes.machine: /g2/app/*(서버 판)·/g2/probe.*.
// - attach: machine 리스너 upgrade /g2/stream(기기 토큰), web 리스너 upgrade WEB_MIC_PATH(폰 마이크 — 웹 API 가 내준 토큰). 뒤 작업 스위치와 상관없음.
// - background(OTTO_BACKGROUND 가 켜졌을 때만): G2Service.start()(대화 닫기·HUD·지금 상황·요점·회의록·머문 곳 이름·힌트 기록 지우기),
//   음악 찾기(소리 분류가 있을 때 — AudD), 기한 다시 알림·떠날 때 챙길 것(1분). 끔이면 소리는 받아 쌓지만 대화가 저절로 닫히지 않는다.
// 기기 토큰은 kv g2.devices 에 sha256 해시만(모모와 같은 열쇠·모양 — 이어받으면 안경이 다시 짝 맺지 않는다).
import { wallClock } from "@otto/shared/tz";
import path from "node:path";
import { Hono } from "hono";
import { askOnce, isLimitError } from "../agent/ask.ts";
import { modelFor } from "../agent/models.ts";
import { agentDirs, childEnv } from "../agent/runtime.ts";
import { g2Routes } from "../api/g2.ts";
import { g2AppRoutes, g2ProbeRoutes } from "../api/g2-app.ts";
import { calEvents } from "../calendar-pick.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { DICTATE_PATH } from "../dictate.ts";
import { SHELL_WS_PATH } from "@otto/shared/shell-wire";
import { AudD } from "../g2/audd.ts";
import { finalWithFallback } from "../g2/captions.ts";
import { DEADLINE_SCENE, DeadlineReminder } from "../g2/deadline.ts";
import { commandLike, commandSource, kst, makeAnswerer } from "../g2/hint-command.ts";
import { GOOGLE_READS, infoSource, makeFinder } from "../g2/hint-info.ts";
import { keypointSource } from "../g2/hint-keypoint.ts";
import { personSource } from "../g2/hint-person.ts";
import { questionSource } from "../g2/hint-question.ts";
import { recallSource } from "../g2/hint-recall.ts";
import { HudService, type CalItem } from "../g2/hud.ts";
import { hudEventsSource } from "../g2/hud-events.ts";
import { KakaoLocal } from "../g2/kakao.ts";
import { LEAVE_SCENE, LeaveWatcher } from "../g2/leave.ts";
import { G2OttoBridge } from "../g2/otto-bridge.ts";
import { OmiBridge } from "../g2/omi.ts";
import { G2Service, WEB_MIC_PATH } from "../g2/service.ts";
import { SileroModel, SileroStream, type Region } from "../g2/silero.ts";
import { VoiceModel } from "../g2/voiceprint.ts";
import { SongFinder } from "../g2/song.ts";
import { SonioxStream } from "../g2/soniox.ts";
import type { SttCallbacks } from "../g2/sonioxline.ts";
import type { HintSource } from "../g2/suggestions.ts";
import { ClaudeTranslator, claudeEngines } from "../g2/translate.ts";
import { hasBrain } from "../brain/router.ts";
import { t as tr } from "../i18n.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 안경 서비스(소리 받기·짝 맺기·자막·힌트·실시간 보기) — U29 알림 입구·U45 MCP 가 받아 쓴다 */
    g2: G2Service;
  }
}

/** 기한·떠남 살피기 주기(모모 main 1분) */
export const G2_TICK_MS = 60_000;
/** /g2/stream 경로(machine 리스너만) */
export const G2_STREAM_PATH = "/g2/stream";

export interface G2ModuleOptions {
  /** 바깥 HTTP(날씨·Kakao·AudD) — 시험이 가짜를 넣는다. 기본 전역 fetch */
  fetch?: typeof fetch;
  /** 서버 판 폴더(기본 apps/g2/dist-remote) */
  remoteDir?: string;
  /** 시각(시험용) */
  now?: () => number;
}

const off = (v: string | undefined) => v === "off";

/** 일정 한 줄씩(오늘·내일 끝나지 않은 것 12개) — 모모 main eventLines 그대로 */
export const eventLines = (items: CalItem[], now: number) =>
  calEvents(items, now)
    .filter((e) => !e.ended && e.s <= now + 2 * 86_400_000)
    .sort((a, b) => a.s - b.s)
    .slice(0, 12)
    .map((e) => `${e.allDay ? e.start : wallClock(e.s).toISOString().slice(5, 16).replace("T", " ")} ${e.title}`);

export function createG2Module(o: G2ModuleOptions = {}): OttoModule {
  let g2: G2Service | null = null;
  let omi: OmiBridge | null = null;
  let songs: SongFinder | null = null;
  let translator: ClaudeTranslator | null = null;

  return {
    name: "g2",
    async setup(ctx: CoreCtx) {
      const { cfg, repo, bus } = ctx;
      const env = process.env;
      const log = (m: string) => ctx.log(m);
      const asr = ctx.services.get("g2.asr");
      // i18n-ignore — 모듈 차례 불변식(로그)
      if (!asr) throw new Error("g2 모듈은 asr 모듈 뒤에 와야 한다(받아쓰기 엔진)");
      const agent = ctx.services.get("agent");
      const google = ctx.services.get("google");
      const talks = ctx.services.get("talks");
      const accounts = ctx.services.get("accounts");
      const dirs = agentDirs(cfg);
      // 안경 쪽 모델 호출은 한도 아닌 계정 열쇠로(accounts.realtimeToken — 모모 g2Env), 한도면 다른 계정으로 한 번 더
      const g2Env = childEnv(cfg, dirs.configDir, () => accounts?.service.realtimeToken());
      const light = modelFor(cfg, "light");
      const chat = modelFor(cfg, "chat");
      const askWith = async (more: { effort?: "low" }, system: string, prompt: string): Promise<string> => {
        const opts = { model: light, cwd: dirs.workDir, env: g2Env, ...more };
        const before = accounts?.service.realtimeAccount() ?? null;
        try {
          return await askOnce(opts, system, prompt);
        } catch (e) {
          if (isLimitError(e) && (accounts?.service.realtimeAccount() ?? null) !== before) return askOnce(opts, system, prompt);
          throw e;
        }
      };
      // 두뇌(light)가 있으면 켬 — Claude 토큰만 보지 않는다(O-51 ②-1, brain/router.ts hasBrain)
      const hasModel = hasBrain(cfg, "light");
      const askG2 = (system: string, prompt: string) => askWith({}, system, prompt);
      const askG2Quick = (system: string, prompt: string) => askWith({ effort: "low" }, system, prompt);
      const fetchOpt = o.fetch ? { fetch: o.fetch } : {};

      // HUD: 날씨(Open-Meteo, OTTO_WEATHER_* — 기본 부산)·다음 일정(Google + 기록 캘린더 — H1-2)·기다리는 승인. 받기는 start() 뒤 30초마다 + 기기가 붙을 때
      const hud = new HudService({
        place: { lat: Number(env.OTTO_WEATHER_LAT ?? 35.1796), lon: Number(env.OTTO_WEATHER_LON ?? 129.0756), name: env.OTTO_WEATHER_PLACE ?? tr("coreApi.defaultWeatherPlace") },
        events: hudEventsSource(ctx.services),
        approvals: () => repo.countPending(),
        ...(o.fetch ? { fetch: o.fetch } : {}),
        log,
      });
      const events = () => eventLines(hud.calendar(Date.now())?.items ?? [], Date.now());
      const recall = (text: string) => agent?.facts.recall(text, 5).map((f) => `${f.subject}: ${f.text}`) ?? [];

      // 번역: Soniox 한 방향 번역(초벌) + Claude 가벼운 모델(다듬기) — 켬/끔은 kv g2.translate(기본 켬)
      translator = hasModel ? new ClaudeTranslator({ model: light, cwd: dirs.workDir, env: g2Env, log }) : null;
      // 말소리 판별(Silero): OTTO_G2_VAD = shadow(기본, 판단만 기록) | silero(여닫음) | energy(끔). 모델 파일이 없으면 소리 크기로만
      const vadMode = env.OTTO_G2_VAD ?? "shadow";
      const silero = vadMode === "energy" ? null : await SileroModel.load(path.join(cfg.dataDir, "models", "silero_vad.onnx"), log);

      const answer = hasModel ? makeAnswerer({ model: chat, cwd: dirs.workDir, env: g2Env, ownerName: cfg.ownerName, ...(google ? { google: () => google.createReadServer(GOOGLE_READS) } : {}) }) : null;
      // 안경 → OTTO 대화(「오토야 …」): 런타임은 처음 보낼 때 만든다(setup 에서 agent.core() 를 부르지 않는다 — NOTES 함정)
      const bridge = agent
        ? new G2OttoBridge({
            repo,
            bus,
            runtime: { send: (t, text, o) => agent.core().runtime.send(t, text, o?.wake ? { wake: o.wake } : {}), isBusy: (id) => agent.core().runtime.isBusy(id) },
            hint: (d, title, quote, key) => g2?.ottoHint(d, title, quote, key),
            ...(hasModel ? { ask: askG2 } : {}),
            log,
          })
        : null;
      // 「오토야」 말 명령(U29): 「오토야」로 시작한 말은 말 명령 서비스(commands 모듈 — 이 뒤에 붙음, 부를 때 찾는다)가 먼저 —
      // 규칙으로 읽으면 바로 실행(결과 HUD 는 알림 엔진이 안경 입구로)·되돌릴 수 없는 일은 확인 카드, 못 읽으면 OTTO 대화 「오토야」 턴(쓰기 바로 실행).
      // 부름이 뒤에 있거나 맨 「오토,」로 연 말은 보통 OTTO 대화(쓰기는 승인 카드).
      // 브라우저 마이크(폰·맥 — O-25 브라우저마다 따로)는 phone, 안경·바깥 마이크는 glass
      const viaOf = (d: string) => (g2?.kindOf(d) === "phone" ? ("phone" as const) : ("glass" as const));
      const toOtto = async (d: string, text: string) => {
        const commands = ctx.services.get("commands");
        if (!commands || !commandLike(text)?.startsWithWake) return bridge?.send(d, text);
        const via = viaOf(d);
        try {
          const r = await commands.handle({ text, via, wake: true });
          if (r.status === "unknown" || r.status === "agent") return bridge?.send(d, text, { wake: { utterance: text, via } });
          // 바로 실행의 결과(done·undone·실행 실패)는 알림 엔진이 안경 HUD 로 보냈다(told). 그 밖(확인 카드·읽기·되돌릴 것 없음 등)은 여기서 한 줄
          if (!r.told && r.notice) g2?.ottoHint(d, r.notice, text, `cmd:${r.run?.id ?? Date.now()}:${r.status}`);
        } catch (e) {
          g2?.ottoHint(d, tr("coreApi.cmdFailed", { why: e instanceof Error ? e.message : String(e) }).slice(0, 50), text, `cmd:fail:${Date.now()}`);
        }
      };
      // 부름 없이 감지된 부탁: 쓰기면 확인 카드(모모 그대로)·정책 자동 실행 결과 한 줄, 읽기·못 읽음은 답 찾기로
      const heardCommand = async (d: string, request: string): Promise<string | null> => {
        const commands = ctx.services.get("commands");
        if (!commands) return null;
        // 쓰기만 처리(읽기는 handle 을 부르지 않고 답 찾기로 — commands.heard)
        return commands.heard(request, viaOf(d));
      };
      const mineLookup = (prefix: string) => async (question: string, context: string) => {
        const a = await answer!({ request: `${prefix} ${question}`, transcript: context, events: events(), facts: recall(question), now: kst(Date.now()) });
        return a && !/못\s*찾/.test(a) ? a : null;
      };
      const hintSources: HintSource[] =
        hasModel && answer
          ? [
              recallSource({ repo, ownerName: cfg.ownerName, facts: { recall: (text: string, limit?: number) => agent?.facts.recall(text, limit) ?? [] }, ask: askG2 }),
              keypointSource({ ask: askG2, ownerName: cfg.ownerName }),
              ...(!off(env.OTTO_G2_PERSON) ? [personSource({ repo, ownerName: cfg.ownerName, ask: askG2 })] : []),
              infoSource({
                find: makeFinder({
                  ownerName: cfg.ownerName,
                  ownerProfile: cfg.ownerProfile,
                  model: chat,
                  cwd: dirs.workDir,
                  env: g2Env,
                  ...(google ? { google: () => google.createReadServer(GOOGLE_READS) } : {}),
                  check: askG2,
                  onReject: (why, src) => log(`찾아봄 버림(${src}): ${why}`),
                }),
                recall,
                events,
              }),
              ...(!off(env.OTTO_G2_QUESTION)
                // i18n-ignore — 모델 지시문
                ? [questionSource({ ask: askG2, ownerName: cfg.ownerName, lookup: mineLookup("(대화 중 누가 물은 말 — 사용자의 일정·메일·문서·기억에서 찾아 답만 한 줄로, 못 찾으면 「못 찾음」)"), nowText: (ms: number) => kst(ms) })]
                : []),
              ...(!off(env.OTTO_G2_COMMAND)
                ? [commandSource({ ask: askG2, ownerName: cfg.ownerName, answer, recall, events, command: heardCommand, ...(bridge ? { otto: (d: string, text: string) => void toOtto(d, text) } : {}) })]
                : []),
            ]
          : [];

      const w = asr.whispers;
      const sonioxKey = asr.sonioxKey;
      const kakaoKey = env.OTTO_KAKAO_REST_KEY || "";
      if (!kakaoKey) log("Kakao 키가 없어 머문 곳은 좌표만");
      const svc: G2Service = new G2Service({
        repo,
        bus,
        dataDir: cfg.dataDir,
        start: false,
        latestBuildFile: path.resolve(import.meta.dirname, "../../../g2/dist/version.json"),
        hud,
        ...(kakaoKey ? { kakao: new KakaoLocal({ key: kakaoKey, ...fetchOpt }) } : {}),
        // 소리 분류는 asr 모듈 background 가 만든다 — 그 뒤부터 값이 있다(닫기도 asr 몫)
        sounds: () => asr.sounds(),
        situation: !off(env.OTTO_G2_SITUATION),
        nowPlaying: (d: string) => songs?.nowPlaying(d) ?? null,
        recap: !off(env.OTTO_G2_RECAP),
        liveNotes: !off(env.OTTO_G2_NOTES),
        replyPhrases: !off(env.OTTO_G2_PHRASES),
        ownerName: cfg.ownerName,
        ownerProfile: cfg.ownerProfile,
        ...(hasModel ? { ask: askG2, notesAsk: askG2Quick } : {}),
        ...(hasModel && answer
          // i18n-ignore — 모델 지시문
          ? { hintMine: (_d: string, q: string, c: string) => mineLookup("(사용자가 혼잣말로 떠올리려는 자기 일 — 기록에서 찾아 답, 날짜를 꼭 붙임)")(q, c) }
          : {}),
        ...(hintSources.length ? { hintSources } : {}),
        ...(silero ? { vad: { make: (onRegion: (r: Region) => void) => new SileroStream(silero, onRegion), mode: vadMode === "silero" ? ("silero" as const) : ("shadow" as const) } } : {}),
        ...(w
          ? {
              engines: {
                partial: (pcm: Int16Array, lang: "ko" | "en") => (lang === "en" ? w.fastEn : w.fast).transcribe(pcm),
                final: finalWithFallback(
                  (pcm, prompt) => w.exact.transcribe(pcm, prompt),
                  (pcm) => w.fast.transcribe(pcm),
                ),
                ...(asr.qwen ? { rolling: (pcm: Int16Array) => asr.qwen!.transcribe(pcm) } : {}),
                ...(sonioxKey
                  ? { soniox: (cb: SttCallbacks) => new SonioxStream({ apiKey: sonioxKey, languageHints: svc.langs(), ...(svc.translateOn() ? { translateTo: "ko" } : {}), ...cb }) }
                  : {}),
              },
            }
          : {}),
        ...(sonioxKey || translator ? { translate: claudeEngines(translator) } : {}),
        ...(o.now ? { now: o.now } : {}),
      });
      g2 = svc;
      ctx.services.provide("g2", svc);
      ctx.services.provide("g2.limitNotice", (text, account, until) => svc.limitNotice(text, account, until));
      talks?.setSurroundings((from, to) => svc.surroundings(from, to));
    },
    routes: {
      web(ctx) {
        const app = new Hono();
        app.route("/", g2Routes(ctx.services.get("g2")!));
        return app;
      },
      machine(ctx) {
        const svc = ctx.services.get("g2")!;
        const app = new Hono();
        // 서버 판(플러그인 0.4.0~): apps/g2 의 build:remote 결과를 그대로 — core 재시작 없이 다음 켬에 바뀐다
        app.route(
          "/",
          g2AppRoutes({
            dir: o.remoteDir ?? path.resolve(import.meta.dirname, "../../../g2/dist-remote"),
            auth: (d, t) => svc.tokenOk(d, t),
            proof: (d, ts, p) => svc.proofOk(d, ts, p),
            log: (m) => ctx.log(m),
          }),
        );
        app.route("/", g2ProbeRoutes());
        return app;
      },
    },
    attach(servers, ctx) {
      const svc = g2!;
      // Omi 웨어러블(O-56): Omi 앱 Custom STT 가 OMI_PATH 로 소리를 보낸다(기기 토큰 — 머리 Authorization)
      omi = new OmiBridge(svc, { log: (m) => ctx.log(m) });
      const bridge = omi;
      // 안경 플러그인·바깥 도구 소리는 machine 리스너로만(otto-api, Access 없음 — 기기 토큰으로 확인)
      servers.machine.on("upgrade", (req, socket, head) => {
        if (svc.upgradeMachine(req, socket, head)) return;
        if (bridge.upgrade(req, socket, head)) return;
        if (servers.machine.listenerCount("upgrade") <= 1) socket.destroy();
      });
      // 웹 리스너는 폰 마이크(WEB_MIC_PATH) 만. 입력창 받아쓰기(DICTATE_PATH)는 asr 모듈이 받는다 — 그 밖은 끊는다(/g2/stream 포함)
      // 셸 화면(SHELL_WS_PATH)은 cc 모듈이 받는다
      servers.web.on("upgrade", (req, socket, head) => {
        if (svc.upgradeWeb(req, socket, head)) return;
        const p = req.url?.split("?")[0];
        if (p !== DICTATE_PATH && p !== SHELL_WS_PATH) socket.destroy();
      });
    },
    background(ctx) {
      const svc = g2!;
      const env = process.env;
      const log = (m: string) => ctx.log(m);
      let stopped = false;
      svc.start();
      // 목소리 알아보기(O-63): 끄기 OTTO_G2_VOICE=off. 모델이 없으면 화자 번호만
      if (!off(env.OTTO_G2_VOICE))
        void VoiceModel.load(path.join(ctx.cfg.dataDir, "models", "wespeaker_en_voxceleb_resnet34_LM.onnx"), log).then((m) => {
          if (m && !stopped) svc.startVoices(m);
        });
      const timers: NodeJS.Timeout[] = [];
      const every = (fn: () => void, ms: number) => {
        const t = setInterval(fn, ms);
        t.unref();
        timers.push(t);
      };
      // 음악 찾기: 소리 분류가 있고 AudD 키가 있을 때(OTTO_AUDD_API_TOKEN, 끄기 OTTO_G2_SONG=off)
      const sounds = ctx.services.get("g2.asr")?.sounds() ?? null;
      const auddToken = env.OTTO_AUDD_API_TOKEN || "";
      if (sounds && auddToken && !off(env.OTTO_G2_SONG)) {
        const audd = new AudD({ token: auddToken, ...(o.fetch ? { fetch: o.fetch } : {}) });
        songs = new SongFinder({
          repo: ctx.repo,
          recognize: (pcm) => audd.recognize(pcm),
          onSong: (s) => svc.songFound(s),
          log,
          ...(Number(env.OTTO_AUDD_DAILY) > 0 ? { dailyMax: Number(env.OTTO_AUDD_DAILY) } : {}),
        });
        sounds.setWindowHook((deviceId, at, music, clip) => void songs!.window(deviceId, at, music, clip));
      }
      const hooked = !!songs;
      log(`음악 찾기: ${songs ? "켬(AudD)" : sounds ? "끔(AudD 키 없음 또는 OTTO_G2_SONG=off)" : "끔(소리 분류 꺼짐)"}`);
      if (!off(env.OTTO_G2_DEADLINE)) {
        const deadlines = new DeadlineReminder({ repo: ctx.repo, devices: () => svc.liveDevices(), offer: (d, draft) => svc.sceneHint(d, DEADLINE_SCENE, draft, { force: true }), log });
        every(() => deadlines.tick(), G2_TICK_MS);
      }
      if (!off(env.OTTO_G2_LEAVE)) {
        const leaves = new LeaveWatcher({ repo: ctx.repo, devices: () => svc.liveDevices(), offer: (d, draft) => svc.sceneHint(d, LEAVE_SCENE, draft), log });
        every(() => leaves.tick(), G2_TICK_MS);
      }
      return () => {
        stopped = true;
        for (const t of timers) clearInterval(t);
        if (hooked) sounds?.setWindowHook(null);
        songs = null;
      };
    },
    close() {
      omi?.close();
      g2?.close();
      translator?.close();
    },
  };
}

export const g2Module = createG2Module();
