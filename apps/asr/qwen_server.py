# Qwen3-ASR 받아쓰기 서버 — core 가 자식 프로세스로 띄운다(apps/core/src/g2/qwen.ts). 127.0.0.1 에서만 받는다.
# 모델은 data/models/qwen3-asr-1.7b(알리바바 Qwen 공개 모델, Apache-2.0, safetensors). 인터넷 없이 돈다(HF_HUB_OFFLINE).
# 왜: 길게(20~30초) 받아쓰면 whisper 보다 강연·사무실 대화가 크게 정확했다(모모 결정 D-14, 2026-10-19 시험 — OTTO 는 이 근거를 이어받음).
#
#   GET  /health                  → 200 {"ok": true} (모델을 다 올린 뒤)
#   POST /transcribe?language=..  → 본문 WAV(16kHz 모노) → {"text", "language", "ms"}
#        language 는 힌트일 뿐(한국어로 줘도 영어 말은 영어로 쓴다 — 시험). 기본 Korean: 소음을 중국어로 지어내는 걸 막는다.
#
# 한 번에 하나씩(GPU 하나). 앞 문장을 context 로 주면 그 문장을 되풀이해서 쓰지 않는다. max_new_tokens 로 헤매는 출력(27초)을 끊는다.
import argparse
import io
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import soundfile as sf  # noqa: E402
import torch  # noqa: E402
from qwen_asr import Qwen3ASRModel  # noqa: E402

MAX_BODY = 20 * 1024 * 1024  # 16kHz 16bit 모노 약 10분
LANGS = {"Korean", "English"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--port", type=int, default=8808)  # OTTO 기본 = OTTO_WHISPER_PORT(8803)+5. 모모 운영 qwen 포트와 겹치지 않게
    ap.add_argument("--max-new-tokens", type=int, default=256)
    a = ap.parse_args()

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    t0 = time.time()
    model = Qwen3ASRModel.from_pretrained(a.model, dtype=torch.bfloat16, device_map=device, max_new_tokens=a.max_new_tokens)
    print(f"[qwen-asr] 모델 올림 {time.time() - t0:.1f}초 ({device})", flush=True)
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args) -> None:  # 요청마다 찍지 않는다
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
                self.reply(200, {"ok": True})
            else:
                self.reply(404, {"error": "not_found"})

        def do_POST(self) -> None:
            u = urlparse(self.path)
            if u.path != "/transcribe":
                self.reply(404, {"error": "not_found"})
                return
            n = int(self.headers.get("content-length") or 0)
            if n <= 44 or n > MAX_BODY:
                self.reply(400, {"error": "bad_body"})
                return
            lang = (parse_qs(u.query).get("language") or ["Korean"])[0]
            if lang not in LANGS:
                lang = "Korean"
            try:
                audio, sr = sf.read(io.BytesIO(self.rfile.read(n)), dtype="float32")
            except Exception as e:  # 소리 파일이 아님
                self.reply(400, {"error": f"bad_audio: {e}"})
                return
            t = time.time()
            with lock:
                r = model.transcribe((audio, sr), language=lang)[0]
            self.reply(200, {"text": (r.text or "").strip(), "language": r.language or "", "ms": round((time.time() - t) * 1000)})

    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
