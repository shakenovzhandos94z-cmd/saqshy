"""Saqshy: static server + optional /api/explain LLM proxy (stdlib only, no deps).

Usage:
  python server.py                 # app works fully offline
  set DASHSCOPE_API_KEY=sk-...     # then run, to enable the "AI explanation" toggle
  python server.py --port 8000
"""
import json
import os
import sys
import urllib.request
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

HERE = Path(__file__).parent
API_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions"
MAX_INPUT = 4000  # chars sent upstream; cap to bound tokens and avoid abuse via long payloads

PROMPT_RU = (
    "Ты объясняешь простым русским языком, без терминов, как для родителя.\n"
    "Сообщение проверил офлайн-детектор, вот его вердикт и флаги. Задача: в 4-6 коротких "
    "предложениях объяснить, на что смотреть, если сомневаешься. Не придумывай факты о "
    "компании. Форматирование: обычный текст, без markdown."
)


def explain(text: str, score: int, lang: str) -> str:
    key = os.environ.get("DASHSCOPE_API_KEY") or os.environ.get("OPENAI_API_KEY")
    if not key:
        raise RuntimeError("no api key configured")
    body = {
        "model": "qwen-plus",
        "messages": [
            {"role": "system", "content": PROMPT_RU},
            {"role": "user", "content": json.dumps(
                {"message": text[:MAX_INPUT], "offline_score": score, "lang": lang},
                ensure_ascii=False)},
        ],
        "temperature": 0.3,
        "max_tokens": 400,
    }
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"].strip()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(HERE), **kw)

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        if self.path != "/api/explain":
            return self._json(404, {"error": "not found"})
        try:
            n = int(self.headers.get("Content-Length", 0))
            payload = json.loads(self.rfile.read(n).decode("utf-8"))
            out = explain(str(payload.get("text", "")), int(payload.get("score", 0)),
                          str(payload.get("lang", "ru")))
            self._json(200, {"explanation": out})
        except RuntimeError as e:
            self._json(503, {"error": str(e)})
        except Exception as e:  # upstream failure -> UI falls back to offline verdict
            self._json(502, {"error": f"llm unavailable: {e}"})


def main():
    port = int(os.environ.get("PORT", 8000))
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    has_key = bool(os.environ.get("DASHSCOPE_API_KEY") or os.environ.get("OPENAI_API_KEY"))
    print(f"Saqshy on http://localhost:{port} (LLM explanation: {'ON' if has_key else 'OFF - offline rules still work'})")
    HTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
