# <img src="../docs/assets/icons/desktop-linux.svg" width="26" height="26" align="absmiddle" /> Vertex AI Router on Linux

> [← Back to project README](../README.md) · [Architecture (`CODEBASE.md`)](../CODEBASE.md)

A standalone desktop install of the router for Linux (built and tested on Fedora 45 with KDE Plasma 6). It has two parts:

- **The router** (`main.py`, FastAPI) runs as the systemd **user** service `vertex-ai-router.service`.
- **The settings app** "Vertex AI Router" (GTK4 + libadwaita) edits the configuration and starts or stops the service.

The router speaks the OpenAI API (`/v1/models`, `/v1/chat/completions`, `/v1/embeddings`). It sends requests to Gemini models on Vertex AI in your own Google Cloud project.

> [!NOTE]
> The router's core settings, endpoints, and troubleshooting live in [`../README.md`](../README.md); this page covers the Linux desktop packaging.

## Install

```bash
linux/install.sh              # install or update; no sudo needed
linux/install.sh --uninstall  # remove everything except your settings
```

Requirements: `python3`, `python3-gobject` and `libadwaita` (all part of a Fedora desktop), and a systemd user session. The installer creates a private venv for the router's dependencies.

| What | Where |
|---|---|
| Router code | `~/.local/share/vertex-ai-router/app/` |
| Router venv | `~/.local/share/vertex-ai-router/venv/` |
| Settings app | `~/.local/bin/vertex-ai-router-gui` + app-menu entry |
| Service | `~/.config/systemd/user/vertex-ai-router.service` |
| Settings | `~/.config/vertex-ai-router/router.env` (mode 0600) |

## Configure (GUI)

Open **Vertex AI Router** from the app menu.

1. **Settings**
   - **Project ID** and **Region**: `global` works for current Gemini models.
   - **Credentials**: one of
     - **gcloud login**: Application Default Credentials. *Log in…* runs `gcloud auth application-default login` in your browser, then sets the quota project to the router's project. The Google Cloud CLI is needed for this. Without sudo, install Google's tarball into `~/.local/share/google-cloud-sdk` and link `bin/gcloud` into `~/.local/bin`; the app also finds it there when launched from the app menu.
     - **Service-account key file**: a JSON key with the *Vertex AI User* role. The app checks that the file is a service-account key and tightens its permissions to 0600.
   - **Listen address**: keep `127.0.0.1`. Any other address shows a warning, because anyone who can reach it and knows the key spends your Google credits.
   - **Router API key**: click *Generate*. Your agents send this key as `Authorization: Bearer <key>`. Empty, short or placeholder keys are refused, and so is the old README placeholder.
   - **Requests run as**: shows which Google identity is used, either the gcloud account's email or the service account's `client_email`. Click refresh after you log in.
   - **Default models**: searchable pickers for the chat and embedding models. The refresh button loads the live model list from the running router; until then, a built-in Gemini list is shown. Pick **Other…** to type an id that isn't in the list. Only `gemini-*` models are accepted, because this router is Gemini-only.
2. Click **Save**. If the router is running, it restarts with the new settings.
3. **Server** tab:
   - *Start* / *Stop* / *Restart* the router.
   - Turn on *Start automatically at login*.
   - *Run test* checks `/health` and the model list using your key.
   - The log shows the service journal.

## Use it from an agent

```
Base URL:  http://127.0.0.1:8000/v1
API key:   the generated router key
Model:     gemini-2.5-flash   (or any gemini-* model your project can reach)
```

## Without the GUI

Edit `~/.config/vertex-ai-router/router.env`, keeping mode 0600:

```
GCP_PROJECT_ID=your-project
GCP_REGION=global
ROUTER_HOST=127.0.0.1
ROUTER_PORT=8000
PROXY_API_KEY=<random, 24+ chars>
DEFAULT_CHAT_MODEL=gemini-2.5-flash
DEFAULT_EMBEDDING_MODEL=gemini-embedding-001
GOOGLE_APPLICATION_CREDENTIALS=        # empty = gcloud ADC, or the path to a key file
```

Then manage the service with systemctl and follow its log:

```bash
systemctl --user enable --now vertex-ai-router
journalctl --user -u vertex-ai-router -f
```

## Policy and security

- **Gemini only.** Authentication is ADC or a service account. The router never uses a Google API key or Express mode. Non-`gemini-*` models get HTTP 400.
- **Billing and APIs are never changed by the router or this app.**
- **The service runs hardened:** `NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`, `UMask=0077`.
- **Settings stay private:** the settings directory is 0700 and the file is 0600.

## Tests

```bash
.venv/bin/python linux/tests/test_linux_app.py
```

The tests cover config round trips and validation, the 0600/0700 permissions, `main.py` loading the app config, refusing weak keys at startup, and the loopback default.
