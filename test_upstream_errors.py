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


def reply(text, finish_reason=None):
    return types.GenerateContentResponse(candidates=[types.Candidate(
        content=types.Content(role="model", parts=[types.Part(text=text)]),
        finish_reason=finish_reason)])


class FakeModels:
    """Each call pops the next scripted outcome: an exception, or a list of reply chunks."""

    def __init__(self):
        self.script = []
        self.calls = 0
        self.last_kwargs = None

    def _next(self):
        self.calls += 1
        return self.script.pop(0)

    async def generate_content(self, **kwargs):
        self.last_kwargs = kwargs
        out = self._next()
        if isinstance(out, Exception):
            raise out
        return out[0]

    async def generate_content_stream(self, **kwargs):
        self.last_kwargs = kwargs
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

    # 9. Path-traversal & non-Gemini model rejection -> 400 model_not_allowed, no upstream call.
    for bad_model in [
        "google/gemini-x/../../../anthropic/models/claude-3-7-sonnet",
        "publishers/google/models/gemini-x/../../other",
        "gemini-2.5-flash?foo=bar",
        "anthropic/claude-3-7-sonnet",
    ]:
        m.calls = 0
        r = client.post("/v1/chat/completions", headers=H, json={**BODY, "model": bad_model})
        err_code = r.json().get("detail", {}).get("error", {}).get("code")
        check(f"rejects {bad_model}", r.status_code == 400 and err_code == "model_not_allowed" and m.calls == 0,
              f"{r.status_code} {err_code} calls={m.calls}")

    # 10. Valid Gemini model variants accepted.
    for ok_model in [
        "gemini-2.5-flash",
        "google/gemini-4-argon",
        "models/gemini-3.8-flash",
        "publishers/google/models/gemini-2.5-flash",
    ]:
        m.script, m.calls = [[reply("ok")]], 0
        r = client.post("/v1/chat/completions", headers=H, json={**BODY, "model": ok_model})
        check(f"accepts {ok_model}", r.status_code == 200 and m.calls == 1, str(r.status_code))

    # 11. tool_choice forwarding -> Vertex tool_config.
    tools_payload = [{"type": "function", "function": {"name": "get_weather", "parameters": {"type": "object"}}}]
    for tc_val, exp_mode, exp_names in [
        ("none", types.FunctionCallingConfigMode.NONE, None),
        ("required", types.FunctionCallingConfigMode.ANY, None),
        ({"type": "function", "function": {"name": "get_weather"}}, types.FunctionCallingConfigMode.ANY, ["get_weather"]),
    ]:
        m.script, m.calls = [[reply("ok")]], 0
        r = client.post("/v1/chat/completions", headers=H, json={**BODY, "tools": tools_payload, "tool_choice": tc_val})
        tc_cfg = m.last_kwargs["config"].tool_config.function_calling_config
        check(f"tool_choice {tc_val}", r.status_code == 200 and tc_cfg.mode == exp_mode and tc_cfg.allowed_function_names == exp_names,
              f"{tc_cfg.mode} {tc_cfg.allowed_function_names}")

    # 12. Malformed tool choices return OpenAI-style 400 errors.
    for invalid_choice in [
        "unknown", {"function": "x"}, {"type": "function", "function": {}},
        {"type": "function", "function": {"name": "missing"}}, 7,
    ]:
        r = client.post("/v1/chat/completions", headers=H,
                        json={**BODY, "tools": tools_payload, "tool_choice": invalid_choice})
        error = r.json().get("detail", {}).get("error", {})
        check(f"invalid tool_choice {invalid_choice!r} -> 400",
              r.status_code == 400 and error.get("code") == "invalid_tool_choice" and bool(error.get("message")),
              f"{r.status_code} {r.text[:150]}")
    r = client.post("/v1/chat/completions", headers=H,
                    json={**BODY, "tools": tools_payload,
                          "tool_choice": {"type": "function", "function": {"name": "missing"}}})
    check("unknown named function included in error",
          r.status_code == 400 and "missing" in r.json().get("detail", {}).get("error", {}).get("message", ""), r.text[:150])

    m.script, m.calls = [[reply("ok")]], 0
    r = client.post("/v1/chat/completions", headers=H, json={**BODY, "tool_choice": "auto"})
    check("tool_choice auto without tools still succeeds", r.status_code == 200 and m.calls == 1, r.text[:150])

    # 13. finish_reason mapping (non-streaming and streaming).
    for vertex_fr, expected_fr in [(types.FinishReason.MAX_TOKENS, "length"), (types.FinishReason.SAFETY, "content_filter")]:
        m.script, m.calls = [[reply("cut", finish_reason=vertex_fr)]], 0
        r = client.post("/v1/chat/completions", headers=H, json=BODY)
        check(f"non-stream finish_reason {expected_fr}", r.json()["choices"][0]["finish_reason"] == expected_fr,
              str(r.json()["choices"][0]["finish_reason"]))

        m.script, m.calls = [[reply("cut", finish_reason=vertex_fr)]], 0
        r = client.post("/v1/chat/completions", headers=H, json={**BODY, "stream": True})
        ev_fr = [
            json.loads(line[6:])["choices"][0].get("finish_reason")
            for line in r.text.splitlines()
            if line.startswith("data: {") and json.loads(line[6:]).get("choices")
        ][-1]
        check(f"stream finish_reason {expected_fr}", ev_fr == expected_fr, str(ev_fr))

    for vertex_fr in ["IMAGE_SAFETY", "MODEL_ARMOR", "PROHIBITED_CONTENT", "SPII", "BLOCKLIST", "RECITATION"]:
        candidate = type("Candidate", (), {"finish_reason": vertex_fr})()
        check(f"finish_reason {vertex_fr} string", main.map_finish_reason(candidate, False) == "content_filter")

    # 14. CORS: untrusted origin gets no ACAO; localhost origin gets ACAO without credentials.
    r = client.get("/health", headers={"Origin": "https://evil.example"})
    check("CORS blocks untrusted origin", "access-control-allow-origin" not in r.headers, str(dict(r.headers)))
    r = client.get("/health", headers={"Origin": "http://127.0.0.1:5173"})
    check("CORS allows localhost without credentials",
          r.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
          and "access-control-allow-credentials" not in r.headers,
          str(dict(r.headers)))

print(f"\n{'ALL PASS' if not failures else f'{len(failures)} FAILED: {failures}'}")
sys.exit(1 if failures else 0)
