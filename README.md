# Vertex AI Router

An OpenAI-compatible HTTP proxy in front of Google Cloud Vertex AI: point any OpenAI SDK
client at it by changing `base_url`, and every request is translated into a native
`google-genai` call (`vertexai=True`), authenticated with Application Default Credentials.

[![CI](https://github.com/mr-yeswise/vertex-ai-router/actions/workflows/ci.yml/badge.svg)](https://github.com/mr-yeswise/vertex-ai-router/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

For developers and agents that already speak the OpenAI API and want to run **Gemini**
models on their own Google Cloud project, so quota and billing stay in that project,
without touching client code.

## Features

- `POST /v1/chat/completions` — non-streaming and SSE streaming (`stream: true`), function
  calling (`tools`, `tool_choice`), `response_format: {"type": "json_object"}`,
  `system`/`developer` messages folded into a system instruction, and OpenAI-shaped `usage`
  with thinking tokens counted as completion tokens.
- `POST /v1/embeddings` — any Gemini embedding model; an optional `dimensions` field maps
  to Vertex `output_dimensionality`.
- `GET /v1/models` — live discovery in your project merged with a small built-in Gemini
  catalog; optional `?publisher=` filter.
- Bearer-key guard on every `/v1/*` route, compared in constant time.
- Upstream `429`/`5xx` retried with jittered exponential backoff; a final `429` answers
  with `Retry-After`.
- Gemini-only by policy: partner Model Garden models and custom endpoints are refused with
  `400 model_not_allowed` before any upstream call, so they are never billed.
- Binds to loopback by default.
- Optional extras, not needed for the router itself: Linux and Windows desktop apps, and a
  React "Router Studio" UI.

## Requirements

- Python 3.10 or newer (CI builds and tests on 3.12). `uv` and `git` are used when present
  and otherwise skipped.
- A Google Cloud project with the **Vertex AI API** enabled.
- Credentials — either Application Default Credentials
  (`gcloud auth application-default login`) or a service-account JSON key with the
  *Vertex AI User* role.
- Network access to `*.googleapis.com`.
- Only for the optional parts: Node 18+ for Router Studio, and GTK4 + libadwaita plus a
  systemd user session for the Linux desktop app.

## Install

### Bootstrapper (Windows, Linux, macOS)

`install_and_run.py` is a stdlib-only script: it fetches the latest `main` (`git clone
--depth 1`, or the source zip when `git` is missing), creates `.venv`, installs
`requirements.txt`, writes `.env` with a random `PROXY_API_KEY`, and stops until
`GCP_PROJECT_ID` is set.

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

It installs into `./vertex-ai-router` by default.

| Flag | Effect |
|---|---|
| `--dir DIR` | install directory (default `./vertex-ai-router`) |
| `--run` | start uvicorn after the configuration checks pass |
| `--repo owner/name` | fetch another fork (or set `VERTEX_ROUTER_REPO`) |

Then edit `vertex-ai-router/.env`, set `GCP_PROJECT_ID`, and start it:

```bash
cd vertex-ai-router
python install_and_run.py --run     # or: .venv/bin/python -m uvicorn main:app
                                    # Windows: .venv/Scripts/python.exe -m uvicorn main:app
```

Re-running the script updates an existing install (`git pull --ff-only`) and never
overwrites an existing `.env`.

### From a checkout (manual)

```bash
git clone https://github.com/mr-yeswise/vertex-ai-router
cd vertex-ai-router
cp .env.example .env                     # then edit .env (see Configure)
gcloud auth application-default login    # or set GOOGLE_APPLICATION_CREDENTIALS
uv venv .venv && uv pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

Without `uv`: `python3 -m venv .venv`, `source .venv/bin/activate`
(Windows: `.venv\Scripts\activate`), `pip install -r requirements.txt`. `python main.py`
starts uvicorn with the same loopback defaults.

### Desktop apps

- **Windows:** `VertexAIRouter.exe` — a single file, no Python needed. CI builds it from
  every commit on `main` and publishes it in
  [Releases](https://github.com/mr-yeswise/vertex-ai-router/releases) together with
  `SHA256SUMS.txt`; if no build is published yet, build it yourself with
  `windows\build.ps1`. See [`windows/README.md`](windows/README.md).
- **Linux:** `linux/install.sh` installs the router as a systemd **user** service plus a
  GTK4 settings window (project, region, credentials, port, API key, start/stop, autostart,
  connection test, log). No sudo needed. See [`linux/README.md`](linux/README.md).

## Configure

All settings are environment variables, read from the first file that exists — in this
order, with variables already in the environment winning — and all of them appear in
`.env.example`:

1. `$VERTEX_ROUTER_CONFIG` (explicit path)
2. `$XDG_CONFIG_HOME/vertex-ai-router/router.env` (default `~/.config/vertex-ai-router/router.env`)
3. `./.env` next to `main.py`

Required:

| Variable | Meaning |
|---|---|
| `GCP_PROJECT_ID` | Google Cloud project id the router bills and queries. No default. |
| `PROXY_API_KEY` | The bearer key your clients send. At least 24 characters, and not the `.env.example` placeholder. |

Optional:

| Variable | Default | Meaning |
|---|---|---|
| `GCP_REGION` | `global` | Vertex AI location. `global` serves current Gemini models. |
| `DEFAULT_CHAT_MODEL` | `google/gemini-4-argon` | Used when a chat request sends an empty `model`. |
| `DEFAULT_EMBEDDING_MODEL` | `gemini-embedding-001` | Fallback when an embeddings request sends an empty `model`. The Gemini-only rule still applies, so set it to a `gemini-*` id such as `gemini-embedding-001`. |
| `ROUTER_HOST` | `127.0.0.1` | Bind address (`python main.py` only). |
| `ROUTER_PORT` | `8000` | Port (`python main.py` only). |
| `ROUTER_CORS_ORIGINS` | local dev ports | Comma-separated origins allowed by CORS (`allow_credentials=false`). |
| `VERTEX_RETRY_ATTEMPTS` | `4` | Total tries per request (`1` disables retries). |
| `VERTEX_RETRY_BASE_DELAY` | `1.0` | First backoff delay, seconds. |
| `VERTEX_RETRY_MAX_DELAY` | `8.0` | Backoff ceiling, seconds. |
| `VERTEX_RETRY_AFTER` | `5` | `Retry-After` sent to the client on a final `429`. |
| `GOOGLE_APPLICATION_CREDENTIALS` | unset | Path to a service-account key; unset means gcloud ADC. |

The router refuses to start when `GCP_PROJECT_ID` is empty or `PROXY_API_KEY` is empty,
shorter than 24 characters, or the shipped placeholder. `GOOGLE_API_KEY` and
`GEMINI_API_KEY` are removed from the environment at startup, so the SDK cannot silently
switch to Express mode.

### Worked example

A project called `example-gemini-project`, regional default `global`, and a generated key:

```ini
# .env
GCP_PROJECT_ID=example-gemini-project
GCP_REGION=global
PROXY_API_KEY=<paste 43 random characters from: openssl rand -base64 32>
DEFAULT_CHAT_MODEL=gemini-2.5-flash
DEFAULT_EMBEDDING_MODEL=gemini-embedding-001
```

```bash
gcloud auth application-default login --project example-gemini-project
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
curl -s http://127.0.0.1:8000/health
# {"status":"healthy","project":"example-gemini-project","region":"global"}
```

Point a client at it — the endpoint is your own machine, nothing else changes:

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

## Usage

Base URL `http://127.0.0.1:8000`. `/v1/*` requires `Authorization: Bearer <PROXY_API_KEY>`.
Interactive API docs are served at `http://127.0.0.1:8000/docs`. Clients that read
`OPENAI_BASE_URL` and `OPENAI_API_KEY` from the environment need nothing else:
`OPENAI_BASE_URL=http://127.0.0.1:8000/v1`.

| Endpoint | Method | Auth | Notes |
|---|---|---|---|
| `/health` | GET | none | `{"status": "healthy", "project": …, "region": …}`. |
| `/v1/models` | GET | Bearer | Gemini models in your project plus the built-in catalog. `?publisher=google` filters. |
| `/v1/chat/completions` | POST | Bearer | Streaming, tools, JSON mode. |
| `/v1/embeddings` | POST | Bearer | `input` string or list, optional `dimensions`. |

Accepted model ids: `gemini-*`, `google/gemini-*`, `models/gemini-*`,
`publishers/google/models/gemini-*`. Anything else is rejected with HTTP 400
`model_not_allowed`.

```bash
curl -s http://127.0.0.1:8000/v1/chat/completions \
  -H "Authorization: Bearer $PROXY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "gemini-2.5-flash",
       "messages": [{"role": "user", "content": "Hello"}],
       "stream": true,
       "stream_options": {"include_usage": true}}'
```

Streaming is OpenAI SSE (`data: {...}` chunks, then `data: [DONE]`). The `usage` chunk is
only sent when the request sets `stream_options.include_usage`; a mid-stream upstream
error is delivered in-band as an `error` chunk followed by `[DONE]`.

`test_agent.py` is a ready-to-run smoke test against a running router; it reads
`PROXY_API_KEY` and `PROXY_BASE_URL` (default `http://127.0.0.1:8000/v1`) from the
environment:

```bash
PROXY_API_KEY=... python test_agent.py
```

### Router Studio (optional)

`frontend/` is a React + Vite companion UI (model explorer, playground, install docs tab);
`backend/` is an experimental Node/Express proxy used only by the UI's `cloud_gemini` mode.
Neither is needed to run the router.

```bash
npm install                            # repository root: frontend + backend workspaces
cp backend/.env.example backend/.env   # set GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION,
                                       # PROXY_HEADER (32+ random chars)
npm start --prefix backend             # http://127.0.0.1:5000
npm run dev --prefix frontend          # Vite dev server, proxies /api-proxy and /ws-proxy to :5000
```

`PROXY_HEADER` must equal `VITE_APP_PROXY_HEADER`, which authenticates both `/api-proxy`
(`X-App-Proxy`) and `/ws-proxy` (`Sec-WebSocket-Protocol: vertex-proxy-auth.<token>`).
Requests forward to public `*.aiplatform.googleapis.com` endpoints. The Live view needs
`VITE_BACKEND_WS_URL` (`ws://localhost:5000/ws-proxy`) or uses the default Vertex Live URL
intercepted by the browser shim.

## Troubleshooting

**`RuntimeError: PROXY_API_KEY must be set to a random key of at least 24 characters`** —
the key is empty, too short, or still `CHANGE_ME_to_a_random_key_min_24_chars`. Generate
one with `openssl rand -base64 32` and put it in `.env`.

**HTTP 502 with `Vertex AI upstream error 403` (or 401)** — the router's *Google*
credentials failed, not the client's key; upstream 401/403 are deliberately surfaced as
502 so OpenAI clients do not report a bad API key. Re-run
`gcloud auth application-default login` with the project that has the Vertex AI API
enabled (`gcloud auth application-default set-quota-project <project>` fixes a stale quota
project), or correct `GOOGLE_APPLICATION_CREDENTIALS`. Check the effective identity with
`gcloud auth application-default print-access-token` and the project with
`gcloud config get-value project`.

**HTTP 429, or 429 after the router's retries** — preview Gemini models run on Vertex's
shared dynamic quota, so a 429 usually means shared capacity is busy. The response carries
`Retry-After`; raise `VERTEX_RETRY_ATTEMPTS` or the delay ceiling if you hit it often.

**HTTP 400 `model_not_allowed`** — the model id is not Gemini. Call `GET /v1/models` for
ids this project can reach; partner Model Garden models and custom endpoints are refused
by design.

**Windows: "Windows protected your PC"** — the released exe is unsigned, so SmartScreen
warns on first start. Compare the download against `SHA256SUMS.txt` from the same release,
then choose *More info → Run anyway*.

## Development

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt     # Windows: .venv/Scripts/python.exe

git ls-files '*.py' | xargs .venv/bin/python -m py_compile       # what CI compiles
.venv/bin/python test_upstream_errors.py                         # retries, status mapping, stream errors
.venv/bin/python linux/tests/test_linux_app.py                   # Linux app config, permissions, service
```

There is no pytest; the tests are standalone scripts that exit non-zero on failure. No
Google credentials are needed for any of them — upstream calls are faked. CI
(`.github/workflows/ci.yml`) runs exactly these three steps on Python 3.12, then builds
`dist/VertexAIRouter.exe` with `windows/build.ps1` and releases it from `main`.

Windows exe, locally:

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```

## Project layout

```text
main.py                  # the FastAPI router (the product)
install_and_run.py       # stdlib bootstrapper: fetch main, venv, .env, optional --run
.env.example             # every setting, with comments
test_agent.py            # OpenAI SDK smoke test against a running router
test_upstream_errors.py  # offline tests
setup_vertex.ps1         # Windows helper: gcloud/ADC/billing/API checks, .env
linux/                   # systemd user service + GTK4 settings app
windows/                 # PyInstaller one-file desktop app
frontend/, backend/      # optional Router Studio UI + its Node proxy
```

Deeper docs: [`CODEBASE.md`](CODEBASE.md) (architecture, request paths, where a change
belongs), [`linux/README.md`](linux/README.md), [`windows/README.md`](windows/README.md).

## Security

- **Where keys live:** `PROXY_API_KEY` and the project id sit in `.env` (or the desktop
  app's `router.env`, mode 0600). `.env` is gitignored; never commit a real one. The
  service-account key stays wherever `GOOGLE_APPLICATION_CREDENTIALS` points — the router
  only reads it.
- **What is sent where:** requests leave your machine only for Vertex AI
  (`*.googleapis.com`) under the credentials above. The router itself has no telemetry, no
  third-party endpoint and no outbound call you did not ask for; `/health` reports the
  project id and region locally.
- **Exposure:** the default bind is `127.0.0.1`. Changing `ROUTER_HOST` exposes a service
  protected by nothing but the API key, in front of your Google billing account. Keep it
  on loopback unless you put it behind your own auth.
- **No API-key mode:** the router always authenticates through ADC or a service account;
  `GOOGLE_API_KEY` and `GEMINI_API_KEY` are dropped at startup.

Found a vulnerability? See [`SECURITY.md`](SECURITY.md).

Contributions: [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

MIT — see [`LICENSE`](LICENSE). Third-party notices (Apache 2.0 for the optional Studio proxy files) are in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
