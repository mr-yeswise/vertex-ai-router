# <img src="../docs/assets/icons/desktop-windows.svg" width="26" height="26" align="absmiddle" /> Vertex AI Router for Windows

> [← Back to project README](../README.md) · [Architecture (`CODEBASE.md`)](../CODEBASE.md)

One program, `VertexAIRouter.exe`, that runs the router and shows what it does. No Python install is needed to use it.

The router (`main.py`) runs inside the app on a background thread, so the window sees every request and the real error behind a failed call. Settings use the same keys and checks as the Linux app (`linux/vertex_router_config.py`).

> [!NOTE]
> The router's core settings, endpoints, and troubleshooting live in [`../README.md`](../README.md); this page covers the Windows desktop packaging.

## Download

Every commit on `main` is built by CI (`.github/workflows/ci.yml`) and published as a GitHub release named `Build <n> (<sha>)` with `VertexAIRouter.exe` and `SHA256SUMS.txt`. The newest one is marked Latest.

1. Download `VertexAIRouter.exe` from [Releases](https://github.com/mr-yeswise/vertex-ai-router/releases).
2. Check it against `SHA256SUMS.txt` from the same release: `Get-FileHash .\VertexAIRouter.exe -Algorithm SHA256`.
3. Run it. It is unsigned, so SmartScreen may warn on first start — *More info → Run anyway*.

Pushes to other branches and PRs build the exe as a workflow artifact without releasing it. If no release is published yet, build it yourself (see [Build](#build)).

## Use

Double-click `VertexAIRouter.exe`. On first start the Settings tab opens. Fill it in, or use **Import .env…** to load an existing `.env`, then click **Save** and **Start**.

| Tab | What it is for |
|---|---|
| Overview | Status, base URL, project, region, which Google identity requests run as, health check, problems (bad settings, port already taken). Buttons copy the base URL and API key, open the FastAPI docs (`/docs`) and run a self-test (health, model list, one chat request). |
| Requests | One row per HTTP call: time, method, path, model, status, latency, stream. Errors are red. Select a row to see the request (prompt preview, parameters, no auth header), the response body for 4xx/5xx, and the upstream exception (for example a Vertex `404 NOT_FOUND` that reaches the client as a bare 500). **Copy as curl** rebuilds the call with the key as `%VERTEX_ROUTER_KEY%`. |
| Log | Live log of the router, uvicorn, httpx (every upstream call to `aiplatform.googleapis.com`) and the google-genai SDK. Level and text filter, follow mode. |
| Playground | Send a chat request to any model, see the reply, latency and token usage, or the raw JSON. **Load models** fills the list from the running router. |
| Settings | Project, region, listen address and port, router API key (**Generate** makes one), default models, optional service-account key file. Empty key file = your gcloud login (Application Default Credentials). |

**Start the router when this window opens** (Overview) makes the exe a one-click launcher.

**Close to tray** (Overview, on by default): the window's X hides it to the notification area and the router keeps running. The tray icon's dot shows the state (green running, amber starting, red failed, grey stopped) and its tooltip shows the base URL. Double-click the icon to show the window; right-click it for Start, Stop, Copy base URL and **Quit**, which stops the router. With the option off, closing the window stops the router and quits.

Only one copy runs at a time: starting the exe again brings the running window to the front. `VertexAIRouter.exe --tray` starts hidden in the tray, which is handy for a logon autostart entry together with **Start the router when this window opens**.

## Files

| What | Where |
|---|---|
| Settings (holds the router API key) | `%APPDATA%\VertexAIRouter\router.env` |
| Log (rotating, 2 MB × 3) | `%APPDATA%\VertexAIRouter\router.log` |
| Window preferences | `%APPDATA%\VertexAIRouter\app.json` |

The settings file is the same `KEY=value` format the router reads (`VERTEX_ROUTER_CONFIG`), so `python main.py` from a checkout can use it too.

## Build

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```

It needs the repo's `.venv` (`uv venv --python 3.12`, Python with Tk). The script installs PyInstaller into it and writes `dist\VertexAIRouter.exe` (about 26 MB, one file, no console). `build\` and `dist\` are gitignored. Run from source without building: `.venv\Scripts\python.exe windows\vertex_router_app.py`.

`windows\make_icon.py` draws `app.ico` (needs Pillow: `uv run --no-project --with pillow python windows\make_icon.py`).

## Notes

- Restart re-imports `main.py`, so new settings apply without closing the app.
- The exe is unsigned: SmartScreen may warn on first start from a downloaded copy.
- Keep the listen address at `127.0.0.1`. The Overview warns about any other address, because anyone who reaches it and knows the key spends your Google credits.
