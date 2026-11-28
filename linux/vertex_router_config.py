"""Shared configuration for the Linux Vertex AI Router app (router service + GUI).

One plain KEY=value file, readable by systemd's EnvironmentFile and by python-dotenv:
    $XDG_CONFIG_HOME/vertex-ai-router/router.env   (default ~/.config/vertex-ai-router/router.env)
It holds the router's inbound API key, so it is always written with mode 0600.
"""
from __future__ import annotations

import os
import re
import secrets
import shutil
import tempfile
from dataclasses import dataclass, field, fields
from pathlib import Path

APP_ID = "io.github.mr_yeswise.VertexAIRouter"
SERVICE = "vertex-ai-router.service"
PLACEHOLDER_KEYS = frozenset({"", "CHANGE_ME_to_a_random_key_min_24_chars"})  # public README placeholder
MIN_KEY_LEN = 24


def config_dir() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(base) / "vertex-ai-router"


def config_path() -> Path:
    override = os.environ.get("VERTEX_ROUTER_CONFIG")
    return Path(override) if override else config_dir() / "router.env"


def adc_path() -> Path:
    """Where `gcloud auth application-default login` writes credentials."""
    base = os.environ.get("CLOUDSDK_CONFIG") or str(Path.home() / ".config" / "gcloud")
    return Path(base) / "application_default_credentials.json"


def gcloud_binary() -> str | None:
    """gcloud on PATH, or the user-local SDK install (app-menu launches may lack ~/.local/bin)."""
    found = shutil.which("gcloud")
    if found:
        return found
    for cand in (Path.home() / ".local/bin/gcloud",
                 Path.home() / ".local/share/google-cloud-sdk/bin/gcloud",
                 Path("/usr/lib64/google-cloud-sdk/bin/gcloud")):
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    return None


# Offered in the model pickers when the router cannot list live models (not running /
# no credentials). The router is Gemini-only, so only gemini-* ids belong here.
FALLBACK_CHAT_MODELS = ["gemini-3.5-flash", "gemini-3.8-flash", "gemini-3.8-pro",
                        "gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
FALLBACK_EMBEDDING_MODELS = ["gemini-embedding-001"]


def split_models(ids: list[str]) -> tuple[list[str], list[str]]:
    """(chat, embedding) gemini model ids, de-duplicated, order kept."""
    chat, emb, seen = [], [], set()
    for raw in ids:
        mid = raw.removeprefix("publishers/google/models/").removeprefix("models/")
        if not mid.removeprefix("google/").startswith("gemini") or mid in seen:
            continue
        seen.add(mid)
        (emb if "embedding" in mid else chat).append(mid)
    return chat, emb


def active_account(s: "RouterSettings", timeout: float = 15) -> str:
    """Which Google identity the router's requests run as. Never returns a token."""
    import json
    import subprocess
    import urllib.parse
    import urllib.request
    if s.GOOGLE_APPLICATION_CREDENTIALS:
        try:
            data = json.loads(Path(s.GOOGLE_APPLICATION_CREDENTIALS).read_text(encoding="utf-8"))
            return f"{data.get('client_email', '?')} (service account)"
        except Exception as e:  # noqa: BLE001
            return f"key file unreadable: {e}"
    if not adc_path().is_file():
        return "none — not logged in"
    g = gcloud_binary()
    if not g:
        return "ADC file present, but gcloud is missing so the account cannot be shown"
    r = subprocess.run([g, "auth", "application-default", "print-access-token"],
                       capture_output=True, text=True, timeout=timeout)
    tok = r.stdout.strip()
    if r.returncode != 0 or not tok:
        return "ADC present but not usable: " + (r.stderr.strip().splitlines() or ["?"])[-1][:140]
    try:
        q = urllib.parse.urlencode({"access_token": tok}).encode()
        # POST keeps the token out of URLs and proxy logs.
        req = urllib.request.Request("https://oauth2.googleapis.com/tokeninfo", data=q)
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310
            info = json.loads(resp.read().decode())
        return f"{info.get('email', 'unknown account')} (gcloud login)"
    except Exception as e:  # noqa: BLE001
        return f"ADC valid, account lookup failed: {e}"
    finally:
        tok = ""


def generate_key() -> str:
    return "vr-" + secrets.token_urlsafe(32)


@dataclass
class RouterSettings:
    GCP_PROJECT_ID: str = ""
    GCP_REGION: str = "global"
    ROUTER_HOST: str = "127.0.0.1"
    ROUTER_PORT: str = "8000"
    PROXY_API_KEY: str = ""
    DEFAULT_CHAT_MODEL: str = "gemini-3.5-flash"
    DEFAULT_EMBEDDING_MODEL: str = "gemini-embedding-001"
    # Empty = use gcloud ADC; a path = service-account key file.
    GOOGLE_APPLICATION_CREDENTIALS: str = ""
    extra: dict[str, str] = field(default_factory=dict)

    @property
    def base_url(self) -> str:
        host = "127.0.0.1" if self.ROUTER_HOST in ("0.0.0.0", "::") else self.ROUTER_HOST
        return f"http://{host}:{self.ROUTER_PORT}/v1"


KNOWN = [f.name for f in fields(RouterSettings) if f.name != "extra"]
_LINE = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")


def _unquote(v: str) -> str:
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    return v


def parse(text: str) -> RouterSettings:
    s = RouterSettings()
    for raw in text.splitlines():
        line = raw.rstrip("\r")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = _LINE.match(line)
        if not m:
            continue
        k, v = m.group(1), _unquote(m.group(2))
        if k in KNOWN:
            setattr(s, k, v)
        else:
            s.extra[k] = v
    return s


def load(path: Path | None = None) -> RouterSettings:
    p = path or config_path()
    return parse(p.read_text(encoding="utf-8")) if p.is_file() else RouterSettings()


def validate(s: RouterSettings) -> list[str]:
    """Human-readable problems; an empty list means the settings can be saved."""
    errs: list[str] = []
    if not re.fullmatch(r"[a-z][a-z0-9-]{4,28}[a-z0-9]", s.GCP_PROJECT_ID or ""):
        errs.append("Project ID must be a Google Cloud project id (6-30 chars: lowercase letters, digits, hyphens).")
    if not re.fullmatch(r"[a-z0-9-]+", s.GCP_REGION or ""):
        errs.append("Region must look like 'global' or 'europe-west4'.")
    if not (s.ROUTER_PORT.isdigit() and 1024 <= int(s.ROUTER_PORT) <= 65535):
        errs.append("Port must be a number between 1024 and 65535.")
    if not re.fullmatch(r"[0-9a-zA-Z.:-]+", s.ROUTER_HOST or ""):
        errs.append("Host must be an IP address or hostname.")
    if s.PROXY_API_KEY in PLACEHOLDER_KEYS or len(s.PROXY_API_KEY) < MIN_KEY_LEN:
        errs.append(f"API key must be at least {MIN_KEY_LEN} characters (use Generate).")
    for name in ("DEFAULT_CHAT_MODEL", "DEFAULT_EMBEDDING_MODEL"):
        if not getattr(s, name).removeprefix("google/").startswith("gemini"):
            errs.append(f"{name} must be a gemini-* model (this router is Gemini-only).")
    cred = s.GOOGLE_APPLICATION_CREDENTIALS
    if cred and not Path(cred).is_file():
        errs.append("Service-account key file does not exist.")
    for k in KNOWN:
        if any(c in str(getattr(s, k)) for c in "\n\r\"'"):
            errs.append(f"{k} must not contain quotes or line breaks.")
    return errs


def render(s: RouterSettings) -> str:
    out = ["# Vertex AI Router (Linux) — written by the settings app. Mode 0600: holds the API key.",
           "# Gemini-only, ADC / service-account auth. No API keys for Google here."]
    out += [f"{k}={getattr(s, k)}" for k in KNOWN]
    out += [f"{k}={v}" for k, v in sorted(s.extra.items())]
    return "\n".join(out) + "\n"


def save(s: RouterSettings, path: Path | None = None) -> Path:
    errs = validate(s)
    if errs:
        raise ValueError("; ".join(errs))
    p = path or config_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(p.parent, 0o700)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix=".router.", suffix=".tmp")
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(render(s))
        os.replace(tmp, p)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return p
