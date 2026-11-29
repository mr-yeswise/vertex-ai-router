<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg" />
    <img alt="Vertex AI Router — OpenAI-compatible loopback proxy for Google Cloud Vertex AI" src="docs/assets/hero-banner-light.svg" width="100%" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/mr-yeswise/vertex-ai-router/actions/workflows/ci.yml"><img src="https://github.com/mr-yeswise/vertex-ai-router/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/mr-yeswise/vertex-ai-router/releases"><img src="https://img.shields.io/github/v/release/mr-yeswise/vertex-ai-router?label=release&color=1a73e8" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/python-3.10%2B-1a73e8" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/Google%20Cloud-Vertex%20AI-34a853" alt="Google Cloud Vertex AI" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT%20%2B%20Apache--2.0-5f6368" alt="License" /></a>
</p>

<p align="center">
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#request-lifecycle--api-reference">API Reference</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#security-posture">Security</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#development--cicd">Development</a>
</p>

---

**Vertex AI Router** is a lightweight, loopback-first HTTP proxy for developers and AI agents that already speak the OpenAI API and want to run **Gemini** models on their own Google Cloud project — keeping quota, IAM permissions, and billing inside that project without modifying client code.

Every request arrives as standard OpenAI JSON, passes constant-time Bearer key verification and a strict Gemini-only model allowlist, and is translated into a native `google-genai` call (`vertexai=True`) authenticated through Application Default Credentials (ADC) or a service-account JSON key.

## Capabilities

<table>
  <tr>
    <td width="50%" valign="top">
      <p><img src="docs/assets/icons/router-mark.svg" width="20" height="20" align="absmiddle" />&nbsp; <strong>OpenAI Chat, Streaming &amp; Tools</strong></p>
      <p><code>POST /v1/chat/completions</code> supports non-streaming and SSE streaming (<code>stream: true</code>), function calling (<code>tools</code>, <code>tool_choice</code>), <code>response_format: {"type": "json_object"}</code>, <code>system</code>/<code>developer</code> instruction folding, and <code>usage</code> with thinking tokens reported as <code>reasoning_tokens</code>.</p>
    </td>
    <td width="50%" valign="top">
      <p><img src="docs/assets/icons/vertex-cloud.svg" width="20" height="20" align="absmiddle" />&nbsp; <strong>Embeddings &amp; Live Discovery</strong></p>
      <p><code>POST /v1/embeddings</code> maps optional <code>dimensions</code> to Vertex <code>output_dimensionality</code>. <code>GET /v1/models</code> merges live project discovery (<code>genai_client.models.list()</code>) with a built-in Gemini catalog and supports <code>?publisher=google</code>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p><img src="docs/assets/icons/shield-adc.svg" width="20" height="20" align="absmiddle" />&nbsp; <strong>Project-Scoped IAM &amp; Gemini-Only Policy</strong></p>
      <p>Authenticates strictly via <code>gcloud</code> ADC or a service account (<code>GOOGLE_API_KEY</code> and <code>GEMINI_API_KEY</code> are stripped at startup). Non-Gemini IDs, partner Model Garden paths, and traversal segments are rejected with <code>400 model_not_allowed</code> before billing.</p>
    </td>
    <td width="50%" valign="top">
      <p><img src="docs/assets/icons/terminal-cli.svg" width="20" height="20" align="absmiddle" />&nbsp; <strong>Resilient Backoff &amp; Real Status Codes</strong></p>
      <p>Transient upstream <code>429</code> and <code>5xx</code> errors retry with jittered exponential backoff; final <code>429</code> responses include <code>Retry-After</code>. Streaming pulls the first chunk before sending HTTP <code>200</code>, and upstream <code>401</code>/<code>403</code> map to <code>502</code>.</p>
    </td>
  </tr>
</table>

## Architecture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/architecture-light.svg" />
    <img alt="Vertex AI Router System Architecture and Trust Boundary" src="docs/assets/architecture-light.svg" width="100%" />
  </picture>
</p>

## Requirements

- **Python 3.10+** (CI tests and packages on **Python 3.12**; `uv` and `git` are used when available).
- **Google Cloud project** with the **Vertex AI API** (`aiplatform.googleapis.com`) enabled and billing linked.
- **Credentials**: either Application Default Credentials (`gcloud auth application-default login`) or a service-account JSON key with the **Vertex AI User** (`roles/aiplatform.user`) role.
- **Outbound HTTPS** to `*.googleapis.com`.
- **Optional extras** (not required for the router): Node 18+ for Router Studio, or GTK4 + `libadwaita` + systemd user session for the Linux desktop app.

## Quick Start

### Choose your setup

| Method | Platform | Best for | Guide |
|---|---|---|---|
| <img src="docs/assets/icons/terminal-cli.svg" width="18" height="18" align="absmiddle" /> **Bootstrapper (`install_and_run.py`)** | Windows, Linux, macOS | Automated `.venv`, `.env` key generation, CLI service | [Bootstrapper](#bootstrapper-windows-linux-macos) |
| <img src="docs/assets/icons/desktop-windows.svg" width="18" height="18" align="absmiddle" /> **Windows Desktop (`VertexAIRouter.exe`)** | Windows 10 / 11 | Single-file exe, tray icon, live request inspector | [`windows/README.md`](windows/README.md) |
| <img src="docs/assets/icons/desktop-linux.svg" width="18" height="18" align="absmiddle" /> **Linux Desktop (`linux/install.sh`)** | Linux (systemd + GTK4) | Per-user systemd service + GTK4 settings window | [`linux/README.md`](linux/README.md) |

### Bootstrapper (Windows, Linux, macOS)

`install_and_run.py` is a stdlib-only script: it fetches `main` (`git clone --depth 1` or zip with path-traversal validation), creates `.venv`, installs `requirements.txt`, writes `.env` (mode `0600` on POSIX) with a random `PROXY_API_KEY`, and stops until `GCP_PROJECT_ID` is set.

```bash
# Linux / macOS
curl -fsSLO https://raw.githubusercontent.com/mr-yeswise/vertex-ai-router/main/install_and_run.py
python3 install_and_run.py
```

```powershell
# Windows PowerShell
Invoke-WebRequest -Uri https://raw.githubusercontent.com/mr-yeswise/vertex-ai-router/main/install_and_run.py -OutFile install_and_run.py
python install_and_run.py
```

| Flag | Effect |
|---|---|
| `--dir DIR` | Install directory (default `./vertex-ai-router`) |
| `--run` | Start `uvicorn` on `127.0.0.1` after configuration checks pass |
| `--repo owner/name` | Fetch another fork (or set `VERTEX_ROUTER_REPO`) |

Edit `vertex-ai-router/.env` to set `GCP_PROJECT_ID`, authenticate with `gcloud`, and start the server:

```bash
cd vertex-ai-router
gcloud auth application-default login
python3 install_and_run.py --run    # or: .venv/bin/python -m uvicorn main:app
                                    # Windows: .venv\Scripts\python.exe -m uvicorn main:app
```

> [!NOTE]
> Re-running `install_and_run.py` updates an existing git checkout (`git pull --ff-only`) and never overwrites an existing `.env`.

### From a checkout (manual)

```bash
git clone https://github.com/mr-yeswise/vertex-ai-router
cd vertex-ai-router
cp .env.example .env                     # set GCP_PROJECT_ID and a random PROXY_API_KEY
gcloud auth application-default login    # or set GOOGLE_APPLICATION_CREDENTIALS
uv venv .venv && uv pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

Without `uv`: `python3 -m venv .venv`, activate it (`.venv/bin/activate` or `.venv\Scripts\activate`), `pip install -r requirements.txt`, then run `python main.py` (which uses the same loopback defaults).

On Windows, [`setup_vertex.ps1`](setup_vertex.ps1) verifies `gcloud`, ADC, IAM permissions (`aiplatform.endpoints.predict`), billing, enabled APIs, and `.env` (read-only by default; pass `-Apply` to write changes).

### Desktop apps

- **Windows:** Download `VertexAIRouter.exe` and `SHA256SUMS.txt` from [Releases](https://github.com/mr-yeswise/vertex-ai-router/releases) (or build locally with `windows\build.ps1`). Includes Overview, live Request Inspector, Log viewer, Playground, Settings, and close-to-tray. See [`windows/README.md`](windows/README.md).
- **Linux:** Run `linux/install.sh` (no `sudo` needed) to install `vertex-ai-router.service` (hardened systemd user unit) and the `vertex-ai-router-gui` GTK4 + libadwaita settings app. See [`linux/README.md`](linux/README.md).

## Request Lifecycle & API Reference

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/request-pipeline-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/request-pipeline-light.svg" />
    <img alt="Vertex AI Router Request Lifecycle and Error Mapping" src="docs/assets/request-pipeline-light.svg" width="100%" />
  </picture>
</p>

Base URL: `http://127.0.0.1:8000` (OpenAI SDK base URL: `http://127.0.0.1:8000/v1`, interactive Swagger docs: `http://127.0.0.1:8000/docs`). Clients reading `OPENAI_BASE_URL` and `OPENAI_API_KEY` work without code changes.

| Endpoint | Method | Auth | Behaviour |
|---|---|---|---|
| `/health` | `GET` | None | Returns `{"status": "healthy", "project": …, "region": …}`. |
| `/v1/models` | `GET` | Bearer | Live Gemini models in your project merged with the curated catalog (`?publisher=google`). |
| `/v1/chat/completions` | `POST` | Bearer | Non-streaming & SSE streaming, `tools` / `tool_choice`, `json_object`, mapped `finish_reason`, `usage`. |
| `/v1/embeddings` | `POST` | Bearer | `input` string or list, optional `dimensions` → `output_dimensionality`. |

**Accepted model IDs:** `gemini-*`, `google/gemini-*`, `models/gemini-*`, `publishers/google/models/gemini-*` (validated against `^gemini-[a-z0-9._-]+$` with no `..`). All other models are rejected with HTTP `400 model_not_allowed`.

### Worked example

```ini
# .env
GCP_PROJECT_ID=example-gemini-project
GCP_REGION=global
PROXY_API_KEY=<paste 43 random chars from: openssl rand -base64 32>
DEFAULT_CHAT_MODEL=gemini-2.5-flash
DEFAULT_EMBEDDING_MODEL=gemini-embedding-001
```

```python
from openai import OpenAI

client = OpenAI(
    api_key="<the PROXY_API_KEY you set>",
    base_url="http://127.0.0.1:8000/v1",
)

for m in client.models.list().data:
    print(m.id, "->", m.owned_by)

response = client.chat.completions.create(
    model="gemini-2.5-flash",
    messages=[{"role": "user", "content": "Explain ADC in one sentence."}],
)
print(response.choices[0].message.content)
```

<details>
<summary><strong>More examples: SSE streaming with usage, embeddings, and <code>test_agent.py</code></strong></summary>

```bash
# Streaming chat with token usage chunk
curl -s http://127.0.0.1:8000/v1/chat/completions \
  -H "Authorization: Bearer $PROXY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "gemini-2.5-flash",
       "messages": [{"role": "user", "content": "Hello"}],
       "stream": true,
       "stream_options": {"include_usage": true}}'

# Embeddings
curl -s http://127.0.0.1:8000/v1/embeddings \
  -H "Authorization: Bearer $PROXY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "gemini-embedding-001", "input": "Vertex AI embeddings", "dimensions": 768}'

# Ready-to-run OpenAI SDK smoke test
PROXY_API_KEY=... python test_agent.py
```

Streaming emits OpenAI SSE chunks (`data: {...}\n\n`) and ends with `data: [DONE]\n\n`. The `usage` chunk is sent when `stream_options.include_usage` is enabled; mid-stream upstream errors are emitted in-band as an `error` chunk before `[DONE]`.

</details>

## Configuration

Settings load from environment variables, then from the **first** file found below (existing environment variables always win):

1. `$VERTEX_ROUTER_CONFIG` (explicit path)
2. `$XDG_CONFIG_HOME/vertex-ai-router/router.env` (default `~/.config/vertex-ai-router/router.env`)
3. `./.env` next to `main.py`

### Required

| Variable | Meaning |
|---|---|
| `GCP_PROJECT_ID` | Google Cloud project ID that the router queries and bills. No default. |
| `PROXY_API_KEY` | Bearer key expected from clients. At least 24 chars, never the `.env.example` placeholder. |

### Optional

| Variable | Default | Meaning |
|---|---|---|
| `GCP_REGION` | `global` | Vertex AI location (`global` serves current Gemini models). |
| `DEFAULT_CHAT_MODEL` | `google/gemini-4-argon` | Fallback when a chat request omits `model`. |
| `DEFAULT_EMBEDDING_MODEL` | `gemini-embedding-001` | Fallback when an embeddings request omits `model`. |
| `ROUTER_HOST` | `127.0.0.1` | Bind address (`python main.py` only). |
| `ROUTER_PORT` | `8000` | Listen port (`python main.py` only). |
| `ROUTER_CORS_ORIGINS` | local dev ports | Comma-separated CORS origins (`allow_credentials=false`). A `*` entry is ignored; an empty value disables CORS. |
| `VERTEX_RETRY_ATTEMPTS` | `4` | Total attempts per upstream call (`1` disables retries). |
| `VERTEX_RETRY_BASE_DELAY` | `1.0` | Initial backoff delay (seconds). |
| `VERTEX_RETRY_MAX_DELAY` | `8.0` | Maximum backoff delay (seconds). |
| `VERTEX_RETRY_AFTER` | `5` | `Retry-After` header (seconds) returned on final `429`. |
| `GOOGLE_APPLICATION_CREDENTIALS` | unset | Path to a service-account JSON key; unset uses `gcloud` ADC. |

> [!IMPORTANT]
> The router refuses to start if `GCP_PROJECT_ID` is empty or `PROXY_API_KEY` is missing, shorter than 24 characters, or equal to the shipped placeholder. `GOOGLE_API_KEY` and `GEMINI_API_KEY` are removed from the process environment at startup so the SDK cannot fall back to Express mode.

## Security Posture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/security-boundary-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/security-boundary-light.svg" />
    <img alt="Vertex AI Router Security and Credential Posture" src="docs/assets/security-boundary-light.svg" width="100%" />
  </picture>
</p>

- **Keep it on loopback:** Changing `ROUTER_HOST` exposes a service guarded solely by `PROXY_API_KEY` in front of your Google Cloud billing account. Keep `127.0.0.1` unless fronted by your own authentication layer.
- **Vulnerability reporting:** See [`SECURITY.md`](SECURITY.md).

## Router Studio (Optional)

<p><img src="docs/assets/icons/studio-ui.svg" width="20" height="20" align="absmiddle" />&nbsp; <code>frontend/</code> is a React 19 + Vite companion UI (Model Explorer, Playground, Local Install Guide), and <code>backend/</code> is an experimental Node/Express proxy used only by the UI's <code>cloud_gemini</code> mode. Neither is required to run the Python router.</p>

```bash
npm install                            # repository root: frontend + backend workspaces
cp backend/.env.example backend/.env   # set GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION,
                                       # PROXY_HEADER (32+ random chars)
npm start --prefix backend             # http://127.0.0.1:5000
npm run dev --prefix frontend          # Vite dev server, proxies /api-proxy and /ws-proxy to :5000
```

`PROXY_HEADER` must match `VITE_APP_PROXY_HEADER`, which authenticates both `/api-proxy` (`X-App-Proxy`) and `/ws-proxy` (`Sec-WebSocket-Protocol: vertex-proxy-auth.<token>`, plus loopback `Origin` checks and rate limiting). All proxy traffic targets public `*.aiplatform.googleapis.com` endpoints.

## Troubleshooting

- **`RuntimeError: PROXY_API_KEY must be set to a random key of at least 24 characters`** — Generate one with `openssl rand -base64 32` and put it in `.env`.
- **HTTP `502` with `Vertex AI upstream error 403` (or `401`)** — Your *Google* credentials failed, not the client's key (mapped to `502` so OpenAI SDKs don't report a bad API key). Run `gcloud auth application-default login`, ensure `gcloud auth application-default set-quota-project <project>` points at your project, or check `GOOGLE_APPLICATION_CREDENTIALS`. Verify with `gcloud auth application-default print-access-token`.
- **HTTP `429` after retries** — Preview models share Vertex dynamic quota. Raise `VERTEX_RETRY_ATTEMPTS` or `VERTEX_RETRY_MAX_DELAY`; clients receive `Retry-After`.
- **HTTP `400 model_not_allowed`** — Only Gemini IDs are routed. Call `GET /v1/models` to see models enabled in your project.
- **Windows SmartScreen warning** — The released exe is unsigned. Verify its SHA-256 hash against `SHA256SUMS.txt` from the same [GitHub Release](https://github.com/mr-yeswise/vertex-ai-router/releases), then click *More info → Run anyway*.

## Development & CI/CD

All test suites run completely offline against fakes — no Google credentials required:

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt     # Windows: .venv/Scripts/python.exe

# Python router & Linux app tests
git ls-files '*.py' | xargs .venv/bin/python -m py_compile
.venv/bin/python test_upstream_errors.py
.venv/bin/python linux/tests/test_linux_app.py

# SVG asset XML validation
.venv/bin/python -c "import glob, xml.etree.ElementTree as ET; files = sorted(glob.glob('docs/assets/**/*.svg', recursive=True)); [ET.parse(f) for f in files]; print(f'OK: {len(files)} SVGs')"

# Studio proxy & frontend checks
npm ci
node --check backend/server.js && node --check frontend/vertex-ai-proxy-interceptor.js
node backend/test_proxy.mjs
npm run build --prefix frontend
```

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs four jobs on every push to `main` (with commit-SHA pinned actions):
1. **`Tests (offline)`** (Ubuntu, Python 3.12): `py_compile`, `test_upstream_errors.py`, `linux/tests/test_linux_app.py`, and SVG asset validation.
2. **`Studio (Node + Frontend)`** (Ubuntu, Node 22): `npm ci`, JS syntax checks, `backend/test_proxy.mjs`, and `frontend` Vite production build.
3. **`Build VertexAIRouter.exe`** (Windows): builds `dist/VertexAIRouter.exe` via `windows/build.ps1` and computes `SHA256SUMS.txt`.
4. **`Release`** (Ubuntu, `main` pushes only): publishes `VertexAIRouter.exe` and `SHA256SUMS.txt` as a GitHub Release.

## Project Layout & Docs

```text
main.py                  # FastAPI OpenAI <-> Vertex AI Gemini router (primary product)
install_and_run.py       # Stdlib bootstrapper: fetch main, venv, .env (0600), --run
.env.example             # Full environment reference
test_agent.py            # OpenAI SDK smoke test against a running router
test_upstream_errors.py  # Offline router test suite (retries, auth, traversal, CORS, tools)
setup_vertex.ps1         # Windows gcloud / ADC / IAM / billing check & setup helper
docs/assets/             # Dual-theme Google Cloud architecture SVGs and vector icons
linux/                   # Systemd user service + GTK4/libadwaita settings app + tests
windows/                 # PyInstaller single-file Windows control panel + tray app
backend/, frontend/      # Optional Router Studio UI + Express proxy + offline tests
```

| Document | Covers |
|---|---|
| [`CODEBASE.md`](CODEBASE.md) | Architecture internals, request paths, and where changes belong |
| [`windows/README.md`](windows/README.md) | Windows desktop app, tray mode, request inspector, and exe build |
| [`linux/README.md`](linux/README.md) | Linux systemd user service and GTK4 settings app |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Coding scope, PR checklist, and offline CI verification |
| [`SECURITY.md`](SECURITY.md) | Threat model, operator responsibilities, and private disclosure |
| [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) | Apache-2.0 notices for the optional Studio proxy scaffolding |

## License

MIT — see [`LICENSE`](LICENSE). Third-party notices (Apache 2.0 for the optional Studio proxy files) are in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
