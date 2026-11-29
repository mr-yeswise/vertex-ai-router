# CODEBASE.md — Vertex AI ↔ OpenAI Router & Router Studio

Map of this repository for contributors: what each part does, how the pieces talk, and
where a change belongs. For install steps see [`README.md`](README.md); for the desktop
apps see [`linux/README.md`](linux/README.md) and [`windows/README.md`](windows/README.md).
Working rules and the test commands are in [`CONTRIBUTING.md`](CONTRIBUTING.md); the
security policy is [`SECURITY.md`](SECURITY.md).

## 1. What this is

Two routing surfaces around the same idea — reach Vertex AI Gemini models through an
OpenAI-compatible contract:

1. **`main.py` — the router (the product).** FastAPI app on `127.0.0.1:8000` that accepts
   OpenAI SDK calls and translates them into native `google-genai` calls with
   `vertexai=True`, authenticating through Application Default Credentials (ADC). No API
   key mode, no partner-model passthrough: it serves `gemini-*` only and answers anything
   else with HTTP 400 `model_not_allowed`.
2. **`frontend/` + `backend/` — Router Studio (optional tooling).** A React 19 + Vite UI
   (model explorer, playground, protocol translator, code exporter) with a Node/Express
   proxy for the UI's `cloud_gemini` mode. Experimental; not needed to run the router.

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        SDK["OpenAI SDK / agents / CLI"]
        Browser["Router Studio UI<br/>(frontend/, React + Vite)"]
    end

    subgraph Local["Local processes"]
        FastAPI["Python router<br/>main.py :8000"]
        Express["Node proxy<br/>backend/server.js :5000"]
    end

    SDK -->|"Bearer PROXY_API_KEY<br/>/v1/chat/completions"| FastAPI
    Browser -->|"live_fastapi mode<br/>:8000/v1, :8000/health"| FastAPI
    Browser -->|"cloud_gemini mode<br/>/api-proxy via Vite proxy"| Express
    FastAPI -->|"google-genai SDK<br/>vertexai=True + ADC"| Vertex["Google Cloud Vertex AI"]
    Express -->|"OAuth2 access token<br/>SSRF allow-list"| Vertex
```

## 2. Layout

```text
.
├── main.py                     # FastAPI router: OpenAI -> google-genai (Vertex AI)
├── requirements.txt            # fastapi, uvicorn[standard], pydantic, google-genai, dotenv, openai
├── install_and_run.py          # stdlib bootstrapper: fetch latest main, .venv, .env, optional --run
├── .env.example                # every setting the router reads, with placeholders
├── test_agent.py               # OpenAI SDK smoke test against a running router
├── test_upstream_errors.py     # offline tests: retry, status mapping, stream error handling
├── setup_vertex.ps1            # Windows helper: gcloud, ADC, billing/API checks, .env writer
├── package.json                # npm workspaces (frontend, backend)
├── .github/workflows/ci.yml    # py_compile + offline tests, Windows exe build, release
├── backend/                    # Node/Express proxy (experimental, Studio UI only)
├── frontend/                   # React Studio UI
│   ├── App.tsx                 # shell: tab + execution-mode state, health probe
│   ├── components/             # Navbar, ConfigBar, Playground, ModelExplorer, Translator,
│   │                           # CodeExporter, Readme, PersonalSetup, AiCopilot, GeminiLive
│   ├── services/               # translator.ts (catalog + OpenAI->GenAI), geminiService.ts
│   │                           # (in-browser calls), codeTemplates.ts (exporter templates)
│   ├── resources/router-server/ # saved prompt config: default model for the UI
│   └── vertex-ai-proxy-interceptor.js # fetch/WebSocket shim -> /api-proxy, X-App-Proxy
├── linux/                      # systemd user service + GTK4 settings app
└── windows/                    # PyInstaller one-file desktop app
```

`frontend/src/components/GeminiLiveView.tsx` is a leftover copy; the live component is
`frontend/components/GeminiLiveView.tsx`.

## 3. Router API contract (`main.py`, port 8000)

Base URL `http://127.0.0.1:8000`. `/v1/*` requires `Authorization: Bearer <PROXY_API_KEY>`,
compared with `secrets.compare_digest`.

| Endpoint | Method | Auth | Behaviour |
|---|---|---|---|
| `/health` | GET | none | `{"status": "healthy", "project": ..., "region": ...}` |
| `/v1/models` | GET | Bearer | Live `genai_client.models.list()` (gemini-* only) merged with the curated catalog; optional `?publisher=` filter |
| `/v1/chat/completions` | POST | Bearer | Non-streaming and SSE streaming, function calling, system/developer prompt extraction, `response_format` json_object, usage accounting |
| `/v1/embeddings` | POST | Bearer | `embed_content` with optional `dimensions` → `output_dimensionality`; token counts from embedding statistics |

Behaviour worth knowing before editing:

- **Startup guards** (`lifespan`): `GCP_PROJECT_ID` must be set; `PROXY_API_KEY` must be at
  least 24 characters and must not be the placeholder from `.env.example`. `GOOGLE_API_KEY`
  and `GEMINI_API_KEY` are removed from the environment so the SDK cannot fall back to
  Express mode.
- **Config load order**: `VERTEX_ROUTER_CONFIG`, then
  `$XDG_CONFIG_HOME/vertex-ai-router/router.env` (default `~/.config/...`), then a local
  `.env`. Existing environment variables win.
- **Model resolution** (`resolve_vertex_publisher_model`): accepts `gemini-*`,
  `google/gemini-*`, `models/gemini-*`, `publishers/google/models/gemini-*`; anything else
  is rejected.
- **Tool schemas** (`sanitize_json_schema`): drops keys Vertex's schema subset rejects
  (`additionalProperties`, `$schema`, `strict`, `default`, `examples`, `title`, `$ref`,
  `const`, …), upper-cases types, converts nullable unions.
- **Thought signatures**: function-call signatures are cached per `tool_call_id` so a
  replayed tool call is accepted; the first call of a turn falls back to Google's
  documented skip value.
- **Upstream errors**: 429/500/502/503/504 are retried with jittered exponential backoff
  (`VERTEX_RETRY_*`). Upstream 401/403 become 502 (they mean the router's credentials
  failed, not the caller's key). Streaming pulls the first chunk before sending 200, so
  errors still come back with a real status; mid-stream errors are emitted in-band.
- **Usage**: `usage_from_metadata` maps Vertex token counts to OpenAI `usage`, counting
  thinking tokens as `completion_tokens`/`reasoning_tokens`.

## 4. Installer and environment

`install_and_run.py` (stdlib only, Python 3.10+) resolves the repository from `--repo` or
`VERTEX_ROUTER_REPO` (default `mr-yeswise/vertex-ai-router`), gets the latest `main`
(`git clone --depth 1`, or `git pull --ff-only` in an existing clone, otherwise
`archive/refs/heads/main.zip`), creates `.venv` (uv when available, else
`python -m venv`), installs `requirements.txt`, and writes `.env` from `.env.example` only
when `.env` is absent. A random `PROXY_API_KEY` (`secrets.token_urlsafe(32)`) is written
into `.env` and never printed. `GCP_PROJECT_ID` has no default: the script stops and
explains what to set rather than starting with a placeholder.

Settings read by the router (all present in `.env.example`): `GCP_PROJECT_ID`,
`PROXY_API_KEY`, `GCP_REGION`, `DEFAULT_CHAT_MODEL`, `DEFAULT_EMBEDDING_MODEL`,
`ROUTER_HOST`, `ROUTER_PORT`, `VERTEX_RETRY_ATTEMPTS`, `VERTEX_RETRY_BASE_DELAY`,
`VERTEX_RETRY_MAX_DELAY`, `VERTEX_RETRY_AFTER`, optional `GOOGLE_APPLICATION_CREDENTIALS`,
`VERTEX_ROUTER_CONFIG`.

## 5. Router Studio UI (`frontend/`)

React 19 + TypeScript + Vite, Tailwind from the CDN. Four tabs: `explorer`, `playground`,
`exporter`, `readme`. Two execution modes:

- `live_fastapi` — direct calls to `main.py` on `:8000` (`baseUrl`, key and project are in
  `ConfigBar`; the key can also come from `VITE_PROXY_API_KEY`).
- `cloud_gemini` — requests go through `backend/`; `vertex-ai-proxy-interceptor.js`
  rewrites `aiplatform.googleapis.com` calls to `/api-proxy` with an `X-App-Proxy` header
  taken from `VITE_APP_PROXY_HEADER`.

`services/translator.ts` holds the UI-side model catalog and the OpenAI→GenAI translation
used by the playground and model explorer (`components/TranslatorTab.tsx` reuses it but is
not mounted in `App.tsx`); `services/codeTemplates.ts` generates the exporter's files.
`resources/router-server/config.ts` only provides the UI's default model.

## 6. Studio backend (`backend/server.js`, experimental)

Express 5 (ESM) with `dotenv`, `google-auth-library`, `express-rate-limit` and `ws`.
Node 18+ (global `fetch`).

- `POST /api-proxy` — requires `X-App-Proxy` to equal `PROXY_HEADER`, then forwards an
  allow-listed Vertex AI REST call with an ADC access token. Upstream hosts are matched
  against a fixed SSRF allow-list; request bodies are validated field by field.
- `WS /ws-proxy` — WebSocket bridge to the Vertex Live API (`wss://…/LlmBidiService/…`);
  the region comes from `GOOGLE_CLOUD_LOCATION`.
- Environment: `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` and `PROXY_HEADER` are
  required (the process exits with a message if any is missing); `API_BACKEND_PORT`
  (default `5000`) and `API_BACKEND_HOST` (default `127.0.0.1`) are optional. See
  `backend/.env.example`; the Vite dev server proxies `/api-proxy` and `/ws-proxy` to
  `localhost:5000`.

## 7. Desktop apps

- `linux/` — `install.sh` installs the router as a **systemd user service** plus a GTK4
  settings/control window (`vertex_router_gui.py`): project, region, credentials, port,
  router key, start/stop/autostart, connection test, log. Settings live in one
  `KEY=value` file read by systemd and python-dotenv; placeholder or short keys are
  refused. Tests: `linux/tests/test_linux_app.py`.
- `windows/` — `build.ps1` builds a PyInstaller one-file `VertexAIRouter.exe` around
  `vertex_router_app.py`. CI builds it on every push to `main` and publishes a release
  with `SHA256SUMS.txt`.
- `setup_vertex.ps1` — checks/repairs gcloud, ADC, billing, the Vertex AI API and `.env`.
  Read-only unless `-Apply`.

## 8. Tests and CI

No pytest: the tests are standalone scripts that assert and exit non-zero on failure.

```bash
python -m py_compile main.py install_and_run.py test_agent.py
python test_upstream_errors.py        # offline: retries, status mapping, stream errors
python linux/tests/test_linux_app.py  # Linux app config/service layer
```

`.github/workflows/ci.yml` runs those (Python 3.12, no Google credentials — everything is
faked), builds the Windows exe, and releases it from `main`.

## 9. Known gaps

- **Gemini-only by design.** Partner Model Garden entries and custom endpoints are
  rejected; `/v1/models` shows Gemini ids plus the curated catalog.
- **Streaming token counts** are only emitted when the client sends
  `stream_options.include_usage`.
- **Studio backend is experimental**: single-file Express app without tests. The UI's Live
  view reads `VITE_BACKEND_WS_URL`, but its built-in fallback (`:3001/ws/gemini-live`)
  does not match the proxy's `/ws-proxy` on `:5000` — set the variable explicitly.
- **`frontend/src/components/GeminiLiveView.tsx`** duplicates
  `frontend/components/GeminiLiveView.tsx` and is not imported; delete it when touching
  the live view.
- **The Studio's exporter is a demo.** `services/codeTemplates.ts` renders a self-contained
  bundle (`single_file_router.py`) that writes its own `.env` with whatever key is typed
  into the UI. It is not the repository installer and its embedded `main.py` is a
  simplified copy — for a real install use `install_and_run.py`.
- **Desktop apps are platform-specific** and build their own Python environment; they do
  not share code with `install_and_run.py`.
