# 글 → 벡터(임베딩) 서버 — core 의 sources 모듈이 자식 프로세스로 띄운다(apps/core/src/sources/embed.ts). 127.0.0.1 에서만 받는다.
# 모델은 data/models/<이름>(기본 bge-m3 — BAAI 공개 모델, MIT. Qwen3-Embedding 도 된다 — 질문에 지시 줄을 붙임). 인터넷 없이 돈다(HF_HUB_OFFLINE).
# 왜 이 모델·이 길: docs/decisions.md O-71(한국어 실제 자료로 잰 결과).
#
#   GET  /health                 → 200 {"ok": true, "model", "dim", "device"} (모델을 다 올린 뒤)
#   POST /embed  {"texts": [...], "kind": "query"|"doc"}
#        → {"dim", "ms", "vectors": base64(float32 리틀엔디언, texts 순서대로 이어 붙임)} — 길이 1 로 맞춘(normalize) 값
#
# 한 번에 하나씩(GPU 하나). 글은 max_seq 토큰에서 자른다(기본 512 — 조각은 core 가 그보다 짧게 나눈다).
import argparse
import base64
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np  # noqa: E402
import torch  # noqa: E402
from sentence_transformers import SentenceTransformer  # noqa: E402

MAX_BODY = 8 * 1024 * 1024
MAX_TEXTS = 256
# Qwen3-Embedding 은 질문 쪽에만 지시 한 줄을 붙인다(모델 카드 권장: 영어 지시). bge-m3 는 붙이지 않는다.
QWEN_QUERY = "Instruct: Given a question in Korean or English, retrieve the personal note, conversation transcript, diary entry or article that answers it\nQuery: "


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--port", type=int, default=8809)  # OTTO 기본 = qwen-asr 8808 + 1
    ap.add_argument("--max-seq", type=int, default=512)
    ap.add_argument("--batch", type=int, default=16)
    a = ap.parse_args()

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    t0 = time.time()
    model = SentenceTransformer(a.model, device=device, model_kwargs={"torch_dtype": torch.float16 if device == "mps" else torch.float32})
    model.max_seq_length = a.max_seq
    name = os.path.basename(os.path.normpath(a.model))
    qwen = "qwen" in name.lower()
    dim = (getattr(model, "get_embedding_dimension", None) or model.get_sentence_embedding_dimension)()
    print(f"[embed] 모델 올림 {name} {time.time() - t0:.1f}초 ({device}, dim {dim})", flush=True)
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args) -> None:
            pass

        def reply(self, code: int, body: dict) -> None:
            data = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            if urlparse(self.path).path == "/health":
                self.reply(200, {"ok": True, "model": name, "dim": dim, "device": device})
            else:
                self.reply(404, {"error": "not_found"})

        def do_POST(self) -> None:
            if urlparse(self.path).path != "/embed":
                self.reply(404, {"error": "not_found"})
                return
            n = int(self.headers.get("content-length") or 0)
            if n <= 0 or n > MAX_BODY:
                self.reply(400, {"error": "bad_body"})
                return
            try:
                b = json.loads(self.rfile.read(n))
                texts = b["texts"]
                kind = b.get("kind", "doc")
                assert isinstance(texts, list) and 0 < len(texts) <= MAX_TEXTS and all(isinstance(x, str) for x in texts)
            except Exception:
                self.reply(400, {"error": "bad_json"})
                return
            if kind == "query" and qwen:
                texts = [QWEN_QUERY + x for x in texts]
            t = time.time()
            with lock:
                v = model.encode(texts, batch_size=a.batch, normalize_embeddings=True, convert_to_numpy=True)
            v = np.ascontiguousarray(v, dtype="<f4")
            self.reply(200, {"dim": int(v.shape[1]), "ms": round((time.time() - t) * 1000), "vectors": base64.b64encode(v.tobytes()).decode()})

    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
