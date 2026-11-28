# Vertex AI Gemini Router (FastAPI + Python)

An **OpenAI-compatible proxy** in front of **Google Cloud Vertex AI Gemini**. It speaks the
standard OpenAI SDK protocol and translates each request into a native `google-genai`
Vertex AI call (`vertexai=True`) using Application Default Credentials (ADC). Point any
OpenAI client at it by changing `base_url` — no other application changes needed.

## Gemini-only policy

This router serves **only `gemini-*` models**. It accepts the Gemini model id in any of
these forms: `gemini-*`, `google/gemini-*`, `models/gemini-*`, and
`publishers/google/models/gemini-*`. Every other model — partner models from the Vertex
Model Garden (Anthropic, Meta, Mistral, Cohere, …) and custom deployed endpoints — is
rejected with **HTTP 400 `model_not_allowed`**. Discovery via `GET /v1/models` lists only
the `gemini-*` models available in your project.

## Endpoints

Base URL: `http://127.0.0.1:8000`. All `/v1/*` routes require
`Authorization: Bearer <your-proxy-api-key>` (constant-time comparison).

| Endpoint | Method | Auth | Description |
|---|---|---|---|
| `/health` | `GET` | none | Liveness probe: `{"status": "healthy", "project": …, "region": …}`. |
| `/v1/models` | `GET` | Bearer | Gemini models discovered in your project. Optional `?publisher=` filter. |
| `/v1/chat/completions` | `POST` | Bearer | Chat completions: SSE streaming (`stream: true`), function calling (`tools`), system/developer prompt extraction. |
| `/v1/embeddings` | `POST` | Bearer | Embeddings via `text-embedding-004` (optional `dimensions` → `output_dimensionality`). |

## Setup

### Install the latest `main` from GitHub

`install_and_run.py` is a small stdlib-only bootstrapper (Python 3.10+, Windows / Linux /
macOS). It fetches the latest `main` — `git clone --depth 1`, or the source zip when `git`
is not installed — creates `.venv`, installs `requirements.txt`, writes `.env` from
`.env.example` and stops until the required values are set.

```bash
python install_and_run.py                    # install into ./vertex-ai-router
python install_and_run.py --dir ~/router     # different install directory
python install_and_run.py --run              # install, then start uvicorn
```

- `--repo owner/name` (or the `VERTEX_ROUTER_REPO` environment variable) points at another
  repository; the default is `mr-yeswise/vertex-ai-router`. `--help` lists every flag.
- The bootstrapper writes a random `PROXY_API_KEY` into the new `.env` (never into the
  code, and the value is not printed) and leaves an existing `.env` untouched.
- It refuses to start the server while `GCP_PROJECT_ID` is still a placeholder, instead of
  running with defaults.

### Manual install from a checkout

1. **Authenticate with gcloud** (Application Default Credentials):
   ```bash
   gcloud auth application-default login
   ```
   (Or point `GOOGLE_APPLICATION_CREDENTIALS` at a service-account JSON key.)

2. **Configure the environment** — copy the example and fill in your own values:
   ```bash
   cp .env.example .env
   ```
   Required: `GCP_PROJECT_ID` (your project id) and `PROXY_API_KEY` (a random key of at
   least 24 characters). The router refuses to start if either is missing or too short.
   Everything else has a default (see `.env.example` for the full list and comments).

3. **Create a virtualenv and install dependencies** (with `uv`, or `python3 -m venv`):
   ```bash
   uv venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
   uv pip install -r requirements.txt
   ```

4. **Start the router** (defaults to loopback `127.0.0.1:8000`):
   ```bash
   uvicorn main:app --host 127.0.0.1 --port 8000
   ```
   Or just run `python main.py`, which starts uvicorn with the same loopback defaults.

## Using it with the OpenAI SDK

```python
from openai import OpenAI

client = OpenAI(
    api_key="<your PROXY_API_KEY>",
    base_url="http://127.0.0.1:8000/v1",
)

# List the Gemini models available in your project
for m in client.models.list().data:
    print(m.id, "->", m.owned_by)

# Route to any gemini-* model
response = client.chat.completions.create(
    model="gemini-2.5-flash",
    messages=[{"role": "user", "content": "Hello from the Vertex AI Gemini Router!"}],
)
print(response.choices[0].message.content)
```

`test_agent.py` is a ready-to-run smoke test (it reads `PROXY_API_KEY` and
`PROXY_BASE_URL` from the environment).

## Security notes

- **`PROXY_API_KEY`** is the only guard on the `/v1/*` routes. Use a long random key
  (the router rejects empty, short, or the well-known public placeholder key), and never
  commit your real `.env`.
- **Bind to `127.0.0.1`** unless you deliberately expose the router. The default is
  loopback; changing `ROUTER_HOST` opens it to other interfaces with nothing but the API
  key in front of your Google billing account.
- **ADC only** — the router always authenticates as your Vertex AI project, never with a
  Gemini API key (no Express / API-key mode).
- **Gemini-only** keeps your billing scoped to Google models; partner models are refused,
  not billed.

## Desktop apps

- **Linux (Fedora / any systemd distro):** `linux/install.sh` installs the router as a
  systemd **user** service plus a GTK4 settings and control app (project, region,
  credentials, port, router API key, start/stop/autostart, connection test and log).
  Loopback by default; weak or placeholder router keys are refused. See
  [`linux/README.md`](linux/README.md).
- **Windows:** `setup_vertex.ps1` checks and configures gcloud, ADC, billing, the Vertex
  AI API and the router `.env`. Read-only by default; `-Apply` makes changes and asks
  before touching any API. It never links billing or creates projects — it prints the
  Console link instead. Restart the router after a switch.

## Router Studio UI (optional)

`frontend/` is a React + Vite companion app (model explorer, playground, protocol
translator, code exporter). It is not required to run the router: in `live_fastapi` mode
it calls `main.py` on `:8000` directly.

Its `cloud_gemini` mode goes through `backend/`, a Node/Express **experimental** proxy
(SSRF allow-list, ADC auth, WebSocket streaming) that is used only by the Studio UI:

```bash
npm install                          # repository root: frontend + backend workspaces
cp backend/.env.example backend/.env # then set GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION,
                                     # PROXY_HEADER (32+ random chars)
npm start --prefix backend           # -> http://127.0.0.1:5000  (Node 18+)
npm run dev --prefix frontend        # Vite dev server, proxies /api-proxy to :5000
```

- The proxy reads `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `PROXY_HEADER` and the
  optional `API_BACKEND_PORT` / `API_BACKEND_HOST` from `backend/.env`; it exits with a
  clear message when one of the three required values is missing.
- `PROXY_HEADER` must equal the `X-App-Proxy` header the browser shim sends — set the same
  value in `VITE_APP_PROXY_HEADER` (in `frontend/.env`, gitignored, or the shell).
- WebSocket streaming is served at `/ws-proxy` on the same port; point
  `VITE_BACKEND_WS_URL` at it (e.g. `ws://localhost:5000/ws-proxy`) if you use the Live view.

## Repo layout

- `main.py` — the FastAPI router (run this).
- `install_and_run.py` — stdlib-only bootstrapper that installs the latest `main` from
  GitHub, prepares `.env` and can start the server (see [Setup](#setup)).
- `frontend/` — a React "Router Studio" (model explorer, playground, protocol translator,
  code exporter). A standalone companion UI, not required to run the router.
- `backend/` — experimental Node/Express proxy used only by the Studio UI in `cloud_gemini`
  mode (see [Router Studio UI](#router-studio-ui-optional)).
- `linux/`, `windows/` — the desktop apps described above.

## License

MIT — see [`LICENSE`](LICENSE).
