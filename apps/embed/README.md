# apps/embed — 임베딩(글 → 벡터) 서버

자료 찾기의 뜻 찾기용(docs/decisions.md O-71). core 의 sources 모듈(apps/core/src/modules/sources.ts)이 쓸 때 자식 프로세스로 띄운다(`sources/embed.ts` EmbedSidecar, 127.0.0.1:8809 = OTTO_EMBED_PORT).
30분 안 쓰면 내린다. 시험·`OTTO_BACKGROUND=off`·`OTTO_EMBED=off` 에서는 띄우지 않는다. `.venv` 나 모델이 없으면 core 는 낱말 찾기만 한다.

포트 주의: 손으로 띄울 때는 OTTO 포트(8809) 또는 시험용 28800~28899 중 빈 포트만 쓴다.

- 모델: `data/models/bge-m3` — BAAI 공개 모델(MIT). 2.2GB, 이 맥(MPS fp16)에서 메모리 약 2.9GB, 조각 하나 약 30ms. 인터넷 없이 돈다(HF_HUB_OFFLINE).
  다른 모델은 `OTTO_EMBED_MODEL=<data/models 아래 폴더 이름>`. 벡터는 모델 이름별로 따로 저장되므로 바꾸면 처음부터 다시 만든다(옛 벡터는 남는다).
- 왜 bge-m3: O-71 표(운영 DB 사본 6,340 조각 · 질문 88개로 Qwen3-Embedding-0.6B·4B 와 잰 값).
- 패키지: `requirements.txt` 에 전부 버전 고정(sentence-transformers 6.3.0 · torch 2.16.0 · transformers 5.27.1).

## 설치(한 번)
```sh
cd apps/embed
uv venv -p 3.12 .venv
VIRTUAL_ENV=.venv uv pip install -r requirements.txt
# 모델(2.2GB) — 받을 때만 인터넷. bge-m3 저장소에는 safetensors 가 없어 pytorch_model.bin 을 받는다
.venv/bin/python -c "from huggingface_hub import snapshot_download as d; d('BAAI/bge-m3', local_dir='../../data/models/bge-m3', allow_patterns=['*.json', '*.model', 'pytorch_model.bin', '1_Pooling/*'])"
```
그다음 core 를 다시 띄우면 10분 안에(켠 뒤 30초 첫 차례) 모든 조각의 벡터를 만든다(운영 사본 기준 약 3분 — 차례마다 2,000조각).

## 손으로 확인
```sh
.venv/bin/python embed_server.py --model ../../data/models/bge-m3 --port 28810
curl -s 127.0.0.1:28810/health
curl -s -X POST 127.0.0.1:28810/embed -H 'content-type: application/json' -d '{"texts":["치과 예약"],"kind":"query"}' | head -c 200
```

## 다시 재기
```sh
# 운영 DB 는 읽기 전용 사본으로만
sqlite3 "file:$PWD/../../data/otto.db?mode=ro" ".backup /tmp/otto-copy.db"
node ../core/src/sources/cli.ts backfill --db /tmp/otto-copy.db --videos ~/video-blog --embed-url http://127.0.0.1:28810
node ../core/src/sources/cli.ts eval --db /tmp/otto-copy.db --questions <질문.json> --embed-url http://127.0.0.1:28810 --misses
```
질문 파일(`[{q, gold:[ref…], cat?}]`)은 실제 자료라 저장소에 넣지 않는다.
