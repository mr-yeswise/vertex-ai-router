#!/usr/bin/env python3
"""Standalone tests for the Linux app layer (no pytest needed).

Run with the router venv so main.py's dependencies import:
    .venv/bin/python linux/tests/test_linux_app.py
Never touches ~/.config: every check uses a temp XDG_CONFIG_HOME.
"""
from __future__ import annotations

import importlib
import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "linux"))
FAILS = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global FAILS
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""))
    FAILS += 0 if ok else 1


def good(vrc):
    return vrc.RouterSettings(GCP_PROJECT_ID="my-project-123", GCP_REGION="global",
                              PROXY_API_KEY=vrc.generate_key())


def test_config(tmp: Path) -> None:
    os.environ["XDG_CONFIG_HOME"] = str(tmp)
    import vertex_router_config as vrc
    importlib.reload(vrc)

    check("config path under XDG_CONFIG_HOME", vrc.config_path() == tmp / "vertex-ai-router" / "router.env")
    check("missing file loads defaults", vrc.load().ROUTER_HOST == "127.0.0.1")

    s = good(vrc)
    check("valid settings pass", vrc.validate(s) == [], str(vrc.validate(s)))
    p = vrc.save(s)
    mode = stat.S_IMODE(p.stat().st_mode)
    check("config written 0600", mode == 0o600, oct(mode))
    check("config dir 0700", stat.S_IMODE(p.parent.stat().st_mode) == 0o700)
    back = vrc.load()
    check("round trip keeps key + project", back.PROXY_API_KEY == s.PROXY_API_KEY
          and back.GCP_PROJECT_ID == "my-project-123")

    p.write_text(p.read_text() + 'CUSTOM_FLAG="yes"\r\n# comment\n')
    back = vrc.load()
    check("unknown keys preserved, quotes + CRLF tolerated", back.extra.get("CUSTOM_FLAG") == "yes")
    vrc.save(back)
    check("unknown keys survive a save", "CUSTOM_FLAG=yes" in p.read_text())

    for label, mut in [
        ("placeholder key rejected", dict(PROXY_API_KEY=sorted(vrc.PLACEHOLDER_KEYS, key=len)[-1])),
        ("short key rejected", dict(PROXY_API_KEY="abc")),
        ("non-gemini model rejected", dict(DEFAULT_CHAT_MODEL="anthropic/claude-3-7-sonnet")),
        ("bad project id rejected", dict(GCP_PROJECT_ID="My Project")),
        ("port below 1024 rejected", dict(ROUTER_PORT="80")),
        ("missing key file rejected", dict(GOOGLE_APPLICATION_CREDENTIALS="/nope/key.json")),
        ("newline injection rejected", dict(DEFAULT_CHAT_MODEL="gemini-x\nPROXY_API_KEY=evil")),
    ]:
        bad = good(vrc)
        for k, v in mut.items():
            setattr(bad, k, v)
        check(label, bool(vrc.validate(bad)))
        try:
            vrc.save(bad, tmp / "x.env")
            check(label + " (save refuses)", False)
        except ValueError:
            check(label + " (save refuses)", True)

    s2 = good(vrc)
    s2.ROUTER_HOST = "0.0.0.0"
    check("base_url maps 0.0.0.0 to loopback", s2.base_url == "http://127.0.0.1:8000/v1")

    chat, emb = vrc.split_models(["google/gemini-4-argon", "gemini-3.5-flash", "publishers/google/models/gemini-3.5-flash",
                                  "gemini-embedding-001", "anthropic/claude-3-7-sonnet", "text-embedding-004"])
    check("model list: gemini chat models, de-duplicated", chat == ["google/gemini-4-argon", "gemini-3.5-flash"], str(chat))
    check("model list: embeddings split out, non-gemini dropped", emb == ["gemini-embedding-001"], str(emb))
    check("fallback chat list is all gemini", all(m.startswith("gemini") for m in vrc.FALLBACK_CHAT_MODELS))
    sa = tmp / "sa.json"
    sa.write_text('{"type": "service_account", "client_email": "router@p.iam.gserviceaccount.com"}')
    s3 = good(vrc)
    s3.GOOGLE_APPLICATION_CREDENTIALS = str(sa)
    check("account shown for a service-account key", vrc.active_account(s3).startswith("router@p.iam"))


def test_router(tmp: Path) -> None:
    """main.py reads the app config file and refuses weak keys at startup."""
    import vertex_router_config as vrc
    env_file = tmp / "router.env"
    s = good(vrc)
    vrc.save(s, env_file)
    code = r"""
import os, sys
sys.path.insert(0, os.environ["ROOT"])
import main
print("CFG", main.config.GCP_PROJECT_ID, main.config.PROXY_API_KEY == os.environ["EXPECT_KEY"])
from fastapi.testclient import TestClient
try:
    with TestClient(main.app) as c:
        print("STARTED", c.get("/health").status_code)
except RuntimeError as e:
    print("REFUSED", "PROXY_API_KEY" in str(e))
"""
    base = {k: v for k, v in os.environ.items() if not k.startswith(("GCP_", "PROXY_", "ROUTER_"))}
    base.update(ROOT=str(ROOT), VERTEX_ROUTER_CONFIG=str(env_file), EXPECT_KEY=s.PROXY_API_KEY,
                PYTHONPATH="")
    r = subprocess.run([sys.executable, "-c", code], cwd=tmp, env=base, capture_output=True, text=True, timeout=120)
    check("main.py loads VERTEX_ROUTER_CONFIG", f"CFG my-project-123 True" in r.stdout, r.stdout.strip()[-120:] or r.stderr[-200:])

    weak = dict(base, PROXY_API_KEY="short")
    r = subprocess.run([sys.executable, "-c", code], cwd=tmp, env=weak, capture_output=True, text=True, timeout=120)
    check("router refuses a weak API key at startup", "REFUSED True" in r.stdout, (r.stdout + r.stderr)[-200:])

    src = (ROOT / "main.py").read_text()
    check("__main__ binds loopback by default", 'os.getenv("ROUTER_HOST", "127.0.0.1")' in src)


def test_unit() -> None:
    unit = ROOT / "linux" / "vertex-ai-router.service"
    txt = unit.read_text()
    check("unit reads the app config", "EnvironmentFile=%h/.config/vertex-ai-router/router.env" in txt)
    check("unit takes host/port from config", "--host ${ROUTER_HOST} --port ${ROUTER_PORT}" in txt)


def main() -> int:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        test_config(tmp)
        test_router(tmp)
    test_unit()
    print(f"\n{'ALL PASS' if not FAILS else f'{FAILS} FAILED'}")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
