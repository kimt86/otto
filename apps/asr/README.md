# apps/asr — Qwen3-ASR 받아쓰기 서버

G2 자막 다듬기용(apps/core/src/g2/refine.ts). core 가 자식 프로세스로 띄우고(`g2/qwen.ts`, 127.0.0.1:8788) 꺼지면 다시 띄운다.
문장이 끝난 단락(최대 20초)을 다시 받아써 whisper 자막을 바꿔 끼운다. 왜 Qwen3 인지: docs/DECISIONS.md D-14.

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
.venv/bin/python qwen_server.py --model ../../data/models/qwen3-asr-1.7b --port 8788
curl -s 127.0.0.1:8788/health
curl -s --data-binary @some16k.wav "127.0.0.1:8788/transcribe?language=Korean"
```
language 는 힌트일 뿐이다 — Korean 으로 줘도 영어 말은 영어로 쓴다(시험). 기본 Korean: 소음을 중국어로 지어내는 걸 막는다.
