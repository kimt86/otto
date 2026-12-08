# apps/asr — Qwen3-ASR 받아쓰기 서버

G2 롤링 자막용(apps/core/src/g2/rolling.ts RollingLine — captions.ts 의 Engines.rolling). core 의 asr 모듈(modules/asr.ts)이 background 에서 자식 프로세스로 띄우고(`g2/qwen.ts`, 127.0.0.1:8808 = OTTO_WHISPER_PORT 8803+5) 꺼지면 다시 띄운다. 시험·`OTTO_BACKGROUND=off` 에서는 띄우지 않는다.
말이 시작된 곳부터 지금까지를 계속 다시 받아써 「말하는 중」 문단을 고쳐 가고, 말이 멈추면 확정한다. Qwen3 가 있으면 whisper 는 띄우지 않는다.
왜 Qwen3 인지: 모모 결정 D-14(2026-10-19 녹음 비교 — OTTO 저장소에는 없고 근거만 이어받음). OTTO 쪽 정리는 docs/open-items.md U11.

포트 주의: 모모 운영 qwen 포트(모모 whisper 포트 +5)와 겹치지 않게. 손으로 띄울 때도 OTTO 포트(8808, 또는 시험용 28800~28899 중 빈 포트)만 쓴다.

- 모델: `data/models/qwen3-asr-1.7b` — 알리바바 Qwen 공개 모델(Apache-2.0, safetensors). 인터넷 없이 돈다(HF_HUB_OFFLINE).
- 패키지: `qwen-asr==0.0.6`(Qwen 공식) 외 전부 `requirements.txt` 에 버전 고정.

## 설치(한 번)
```sh
cd apps/asr
uv venv -p 3.12 .venv
VIRTUAL_ENV=.venv uv pip install -r requirements.txt
# 모델(4.4GB) — 받을 때만 인터넷
.venv/bin/python -c "from huggingface_hub import snapshot_download as d; d('Qwen/Qwen3-ASR-1.7B', local_dir='../../data/models/qwen3-asr-1.7b')"
```
`.venv` 나 모델이 없으면 core 는 다듬기 없이(whisper 자막 그대로) 돈다.

## 손으로 확인
```sh
.venv/bin/python qwen_server.py --model ../../data/models/qwen3-asr-1.7b --port 8808
curl -s 127.0.0.1:8808/health
curl -s --data-binary @some16k.wav "127.0.0.1:8808/transcribe?language=Korean"
```
language 는 힌트일 뿐이다 — Korean 으로 줘도 영어 말은 영어로 쓴다(시험). 기본 Korean: 소음을 중국어로 지어내는 걸 막는다.
