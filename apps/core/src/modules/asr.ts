// 들은 것 받아쓰기 모듈(U11): 입력창 받아쓰기(dictate)·로컬 받아쓰기 서버(whisper·qwen)·소리 분류(Apple SoundAnalysis).
// 모모 main.ts 의 「G2 실시간 자막 … 소리 상황 1단계」와 입력창 받아쓰기 부분을 모듈로 옮긴 것. 안경 서비스(g2/service)는 U14b 가 이 서비스들을 받아 쓴다.
//
// - setup: 바깥을 건드리지 않는다. 서비스 객체(Whisper·QwenAsr·DictateService)만 만들고 ctx.services "g2.asr" 로 내준다.
//   소리 분류(SoundScene)는 생성자에 타이머가 있어 background 에서 만든다(asr.sounds() 가 그 뒤부터 값을 준다).
// - routes.web: POST /api/dictate — 한 번 쓰는 토큰(60초). Soniox 키가 없으면 409.
// - attach: 웹 리스너 upgrade 중 DICTATE_PATH 를 받는다(Access 를 거치지 않으므로 토큰이 열쇠). 뒤 작업 스위치와 상관없음.
// - background(OTTO_BACKGROUND 가 켜졌을 때만): whisper·qwen 자식 프로세스 띄우기, 소리 분류 도구 빌드. 끔·시험이면 하나도 부르지 않는다.
//   Qwen3 가 있으면 whisper 는 띄우지 않는다(GPU 를 비워 준다 — 모모 main). 포트: OTTO_WHISPER_PORT(8803) fast, +1 exact, +2 영어 fast, +5 qwen.
import { existsSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { DictateService, DICTATE_PATH } from "../dictate.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { Whisper, type SpawnFn } from "../g2/captions.ts";
import { DEFAULT_LANGS, normalizeLangs } from "../g2/languages.ts";
import { QwenAsr } from "../g2/qwen.ts";
import { SoundScene } from "../g2/sound.ts";
import { SonioxStream } from "../g2/soniox.ts";
import type { SttCallbacks } from "../g2/sonioxline.ts";
import { t } from "../i18n.ts";

/** 들릴 수 있는 언어 설정 열쇠(kv — 모모와 같아 이어받은 값이 그대로) */
export const LANGS_KEY = "g2.langs";

export interface WhisperSet {
  /** 한국어 빠른 받아쓰기(중간 자막) */
  fast: Whisper;
  /** 영어 빠른 받아쓰기 */
  fastEn: Whisper;
  /** 정확한 받아쓰기(확정 자막, 언어는 스스로) */
  exact: Whisper;
}

export interface AsrServices {
  /** whisper-server 셋(실행 파일·모델이 없으면 null — 자막 없이 소리만 쌓는다) */
  whispers: WhisperSet | null;
  /** Qwen3-ASR(파이썬 환경·모델이 없으면 null) */
  qwen: QwenAsr | null;
  /** 입력창 받아쓰기 */
  dictate: DictateService;
  /** 들릴 수 있는 언어(Soniox language_hints) */
  langs(): string[];
  /** Soniox 키가 있을 때만 연결 만들기(없으면 null — 맥북 Qwen3 로 돈다) */
  sonioxKey: string;
  /** 소리 분류 — background 가 시작된 뒤에만 있다(끔·시험이면 null) */
  sounds(): SoundScene | null;
}

declare module "../core.ts" {
  interface ServiceMap {
    /** 받아쓰기 서비스 묶음(U14b 안경 서비스가 받아 쓴다) */
    "g2.asr": AsrServices;
  }
}

export interface AsrModuleOptions {
  /** 자식 프로세스 띄우기(시험이 가짜를 넣어 부른 횟수를 센다). 기본 node:child_process spawn */
  spawn?: SpawnFn;
  /** 실행 파일·모델 존재 확인(시험용). 기본 fs.existsSync */
  exists?: (file: string) => boolean;
  /** 소리 분류 만들기(시험용). 기본 SoundScene(Swift 빌드·분류 도구) */
  makeSounds?: (ctx: CoreCtx) => SoundScene;
}

export function createAsrModule(o: AsrModuleOptions = {}): OttoModule {
  const exists = o.exists ?? existsSync;
  let svc: AsrServices | null = null;
  let sounds: SoundScene | null = null;

  return {
    name: "asr",
    setup(ctx) {
      const l = ctx.cfg.listen;
      const models = path.join(ctx.cfg.dataDir, "models");
      const model = path.join(models, l.whisperModel);
      const exactFile = path.join(models, l.whisperExactModel);
      const exactModel = exists(exactFile) ? exactFile : model;
      const spawnOpt = o.spawn ? { spawn: o.spawn } : {};
      const wlog = (m: string) => ctx.log(m);
      const whispers: WhisperSet | null =
        exists(l.whisperBin) && exists(model)
          ? {
              fast: new Whisper({ bin: l.whisperBin, model, port: l.whisperPort, args: ["-ac", "640"], log: wlog, ...spawnOpt }),
              fastEn: new Whisper({ bin: l.whisperBin, model, port: l.whisperPort + 2, args: ["-ac", "640"], language: "en", log: wlog, ...spawnOpt }),
              exact: new Whisper({ bin: l.whisperBin, model: exactModel, port: l.whisperPort + 1, args: ["-bs", "5", "-ac", "768"], language: "auto", log: wlog, ...spawnOpt }),
            }
          : null;
      const qwenModel = path.join(models, l.qwenModel);
      const qwen =
        whispers && exists(l.qwenPython) && exists(l.qwenScript) && exists(qwenModel)
          ? new QwenAsr({ python: l.qwenPython, script: l.qwenScript, model: qwenModel, port: l.whisperPort + 5, log: wlog, ...spawnOpt })
          : null;
      const langs = () => normalizeLangs(ctx.repo.getKv(LANGS_KEY)) ?? [...DEFAULT_LANGS];
      const key = l.sonioxApiKey;
      // 입력창 받아쓰기: 같은 Soniox 키·언어 힌트, 화자 나누기·번역 끔
      const dictate = new DictateService({
        stt: key ? (cb: SttCallbacks) => new SonioxStream({ apiKey: key, languageHints: langs(), diarization: false, ...cb }) : null,
        audit: (actor, action, target, detail) => ctx.repo.audit(actor, action, target, detail),
        log: wlog,
      });
      svc = { whispers, qwen, dictate, langs, sonioxKey: key, sounds: () => sounds };
      ctx.services.provide("g2.asr", svc);
    },
    routes: {
      web(ctx) {
        const app = new Hono();
        // 받아쓰기 토큰(한 번 쓰고 60초). Soniox 키가 없으면 409 와 까닭(웹은 503 을 「서버에 닿지 않음」으로 읽는다)
        app.post("/dictate", (c) => {
          const d = ctx.services.get("g2.asr")!.dictate;
          return d.available ? c.json(d.issue()) : c.json({ error: "no_stt", message: t("coreApi.noStt") }, 409);
        });
        return app;
      },
    },
    attach(servers) {
      const dictate = svc!.dictate;
      servers.web.on("upgrade", (req, socket, head) => {
        if (dictate.upgrade(req, socket, head)) return;
        // 다른 모듈(U14b 폰 마이크)이 받을 경로일 수 있다 — 받을 이가 나뿐이면 끊는다
        if (servers.web.listenerCount("upgrade") <= 1) socket.destroy();
      });
    },
    background(ctx) {
      const s = svc!;
      // Qwen3 롤링 자막을 쓰면 whisper 는 띄우지 않는다(GPU 를 비워 준다). Qwen3 가 없을 때만 whisper 로
      if (s.qwen) s.qwen.start();
      else if (s.whispers) {
        s.whispers.fast.start();
        s.whispers.fastEn.start();
        s.whispers.exact.start();
      } else ctx.log("whisper-server 또는 모델이 없어 로컬 받아쓰기는 끔");
      if (!s.sonioxKey) ctx.log("Soniox 키가 없어 받아쓰기는 맥북(Qwen3)으로, 입력창 마이크는 꺼짐");
      if (ctx.cfg.listen.soundClassify) {
        sounds =
          o.makeSounds?.(ctx) ??
          new SoundScene({
            repo: ctx.repo,
            bin: path.join(ctx.cfg.dataDir, "bin", "otto-sound-classify"),
            source: path.resolve(import.meta.dirname, "../../native/sound-classify.swift"),
            log: (m) => ctx.log(m),
          });
        void sounds.ensure();
      }
      return () => {
        s.whispers?.fast.stop();
        s.whispers?.exact.stop();
        s.whispers?.fastEn.stop();
        s.qwen?.stop();
        sounds?.close();
        sounds = null;
      };
    },
    close() {
      svc?.dictate.close();
    },
  };
}

export const asrModule = createAsrModule();
export { DICTATE_PATH };
