"""Offline checks for upstream error handling: retry, real status codes, streaming errors.

No Google calls: the Vertex client is replaced by a fake that raises scripted errors.
Run: .venv/Scripts/python.exe test_upstream_errors.py
"""
import json
import os
import sys

os.environ.update({
    "VERTEX_ROUTER_CONFIG": os.devnull,
    "GCP_PROJECT_ID": "test-project",
    "GCP_REGION": "global",
    "PROXY_API_KEY": "t" * 32,
    "VERTEX_RETRY_ATTEMPTS": "3",
    "VERTEX_RETRY_BASE_DELAY": "0.01",
    "VERTEX_RETRY_MAX_DELAY": "0.02",
})

from fastapi.testclient import TestClient  # noqa: E402
from google.genai import errors as genai_errors  # noqa: E402
from google.genai import types  # noqa: E402

import main  # noqa: E402


def err(code, status, message="boom"):
    body = {"error": {"code": code, "status": status, "message": message}}
    cls = genai_errors.ClientError if code < 500 else genai_errors.ServerError
    return cls(code, body)


def reply(text):
    return types.GenerateContentResponse(candidates=[types.Candidate(
        content=types.Content(role="model", parts=[types.Part(text=text)]))])


class FakeModels:
    """Each call pops the next scripted outcome: an exception, or a list of reply chunks."""

    def __init__(self):
        self.script = []
        self.calls = 0

    def _next(self):
        self.calls += 1
        return self.script.pop(0)

    async def generate_content(self, **_):
        out = self._next()
        if isinstance(out, Exception):
            raise out
        return out[0]

    async def generate_content_stream(self, **_):
        out = self._next()

        async def gen():
            if isinstance(out, Exception):
                raise out
            for item in out:
                if isinstance(item, Exception):
                    raise item
                yield item
        return gen()


class FakeClient:
    def __init__(self):
        self.models = FakeModels()
        self.aio = self


H = {"Authorization": "Bearer " + "t" * 32}
BODY = {"model": "gemini-4-hydrogen", "messages": [{"role": "user", "content": "hi"}]}
failures = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f" - {detail}" if detail and not cond else ""))
    if not cond:
        failures.append(name)


with TestClient(main.app) as client:
    fake = FakeClient()
    main.genai_client = fake
    m = fake.models

    # 1. Transient 429 then success: retried, caller sees 200.
    m.script, m.calls = [err(429, "RESOURCE_EXHAUSTED"), [reply("OK")]], 0
    r = client.post("/v1/chat/completions", headers=H, json=BODY)
    check("429 then ok -> 200 after retry", r.status_code == 200 and m.calls == 2, f"{r.status_code} calls={m.calls}")
    check("retried reply content", r.json()["choices"][0]["message"]["content"] == "OK")

    # 2. 429 on every try: caller gets 429 + Retry-After + OpenAI error body.
    m.script, m.calls = [err(429, "RESOURCE_EXHAUSTED")] * 3, 0
    r = client.post("/v1/chat/completions", headers=H, json=BODY)
    check("persistent 429 -> 429", r.status_code == 429, str(r.status_code))
    check("all tries used", m.calls == 3, str(m.calls))
    check("Retry-After header", r.headers.get("retry-after") == "5", str(r.headers.get("retry-after")))
    e = r.json().get("error", {})
    check("OpenAI error body", e.get("type") == "rate_limit_error" and e.get("code") == "RESOURCE_EXHAUSTED", json.dumps(e))

    # 3. 404 (model not in this location): not retried, passed through.
    m.script, m.calls = [err(404, "NOT_FOUND")], 0
    r = client.post("/v1/chat/completions", headers=H, json=BODY)
    check("404 -> 404, no retry", r.status_code == 404 and m.calls == 1, f"{r.status_code} calls={m.calls}")

    # 4. Upstream auth failure must not look like the caller's key being wrong.
    m.script, m.calls = [err(403, "PERMISSION_DENIED")], 0
    r = client.post("/v1/chat/completions", headers=H, json=BODY)
    check("upstream 403 -> 502", r.status_code == 502 and m.calls == 1, f"{r.status_code} calls={m.calls}")

    # 5. Streaming: 429 before the first chunk is retried, then streams normally.
    m.script, m.calls = [err(429, "RESOURCE_EXHAUSTED"), [reply("he"), reply("llo")]], 0
    r = client.post("/v1/chat/completions", headers=H, json={**BODY, "stream": True})
    text = "".join(
        (json.loads(line[6:])["choices"] or [{}])[0].get("delta", {}).get("content") or ""
        for line in r.text.splitlines() if line.startswith("data: {"))
    check("stream 429 then ok -> 200", r.status_code == 200 and m.calls == 2, f"{r.status_code} calls={m.calls}")
    check("stream content intact (first chunk kept)", text == "hello", repr(text))
    check("stream ends with [DONE]", r.text.rstrip().endswith("data: [DONE]"))

    # 6. Streaming: persistent 429 -> real 429 status, not a broken 200.
    m.script, m.calls = [err(429, "RESOURCE_EXHAUSTED")] * 3, 0
    r = client.post("/v1/chat/completions", headers=H, json={**BODY, "stream": True})
    check("stream persistent 429 -> 429", r.status_code == 429 and m.calls == 3, f"{r.status_code} calls={m.calls}")

    # 7. Streaming: failure after the first chunk -> in-band error event + [DONE].
    m.script, m.calls = [[reply("par"), err(503, "UNAVAILABLE")]], 0
    r = client.post("/v1/chat/completions", headers=H, json={**BODY, "stream": True})
    events = [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: {")]
    check("mid-stream error event", r.status_code == 200 and any("error" in ev for ev in events), r.text[-200:])
    check("mid-stream ends with [DONE]", r.text.rstrip().endswith("data: [DONE]"))

    # 8. Bad caller key is still the router's own 401.
    r = client.post("/v1/chat/completions", headers={"Authorization": "Bearer wrong"}, json=BODY)
    check("bad caller key -> 401", r.status_code == 401, str(r.status_code))

print(f"\n{'ALL PASS' if not failures else f'{len(failures)} FAILED: {failures}'}")
sys.exit(1 if failures else 0)
