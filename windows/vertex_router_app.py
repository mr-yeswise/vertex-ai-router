"""Vertex AI Router for Windows: control panel and router in one program.

The router (main.py, FastAPI) runs inside this process on a background thread, so the
window can show every request, the live log and the upstream error when Vertex rejects
a call. Settings live in %APPDATA%\\VertexAIRouter\\router.env and use the same keys and
validation as the Linux app (linux/vertex_router_config.py).

    VertexAIRouter.exe            open the control panel
    python windows/vertex_router_app.py   same, from a source checkout
"""
from __future__ import annotations

import importlib
import json
import logging
import logging.handlers
import os
import queue
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from collections import deque
from datetime import datetime
from pathlib import Path

# ---------------------------------------------------------------- paths + config
FROZEN = getattr(sys, "frozen", False)
SRC = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
for p in (SRC, SRC / "linux"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

APP_DIR = Path(os.environ.get("APPDATA") or Path.home()) / "VertexAIRouter"
CONFIG = Path(os.environ.get("VERTEX_ROUTER_CONFIG") or APP_DIR / "router.env")
LOG_FILE = APP_DIR / "router.log"
PREFS = APP_DIR / "app.json"
os.environ["VERTEX_ROUTER_CONFIG"] = str(CONFIG)   # main.py loads this file first
APP_DIR.mkdir(parents=True, exist_ok=True)

class RotatingConsoleLog:
    """Keep console output bounded during long-running desktop sessions."""
    MAX_BYTES = 2_000_000

    def __init__(self, path: Path):
        self.path = path
        self.backup = path.with_name(path.name + ".1")
        self.stream = open(path, "a", encoding="utf-8", buffering=1)

    def write(self, value):
        encoded = value.encode("utf-8")
        if len(encoded) > self.MAX_BYTES:
            value = encoded[-self.MAX_BYTES:].decode("utf-8", errors="ignore")
            encoded = value.encode("utf-8")
        if self.path.exists() and self.path.stat().st_size + len(encoded) > self.MAX_BYTES:
            self.stream.close()
            self.backup.unlink(missing_ok=True)
            if self.path.exists():
                os.replace(self.path, self.backup)
            self.stream = open(self.path, "w", encoding="utf-8", buffering=1)
        return self.stream.write(value)

    def flush(self):
        self.stream.flush()

    def isatty(self):
        return False


# A windowed exe has no console: give stdout/stderr somewhere to go before anything logs.
if sys.stdout is None or sys.stderr is None:
    _sink = RotatingConsoleLog(APP_DIR / "console.log")
    sys.stdout = sys.stdout or _sink
    sys.stderr = sys.stderr or _sink

import vertex_router_config as vrc  # noqa: E402  (shared with the Linux app)

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
LEVELS = {"DEBUG": 10, "INFO": 20, "WARNING": 30, "ERROR": 40, "CRITICAL": 50}


def save_settings(s: "vrc.RouterSettings") -> Path:
    """Windows save: validate with the shared rules, write atomically (no chmod on NTFS;
    %APPDATA% is already private to the user)."""
    errs = vrc.validate(s)
    if errs:
        raise ValueError("\n".join(errs))
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG.with_suffix(".tmp")
    tmp.write_text(vrc.render(s).replace("(Linux)", "(Windows)").replace(" Mode 0600: holds the API key.", " Holds the API key."),
                   encoding="utf-8")
    os.replace(tmp, CONFIG)
    return CONFIG


def load_prefs() -> dict:
    try:
        return json.loads(PREFS.read_text(encoding="utf-8-sig"))  # tolerate a BOM from hand edits
    except (OSError, ValueError):
        return {}


def save_prefs(p: dict) -> None:
    PREFS.write_text(json.dumps(p, indent=2), encoding="utf-8")


def adc_file() -> Path:
    base = os.environ.get("CLOUDSDK_CONFIG") or str(Path(os.environ.get("APPDATA") or Path.home()) / "gcloud")
    return Path(base) / "application_default_credentials.json"


def credential_summary(s: "vrc.RouterSettings") -> str:
    """Which Google identity requests run as, without printing any secret."""
    if s.GOOGLE_APPLICATION_CREDENTIALS:
        p = Path(s.GOOGLE_APPLICATION_CREDENTIALS)
        try:
            info = json.loads(p.read_text(encoding="utf-8"))
            return f"Service account {info.get('client_email', '?')} ({p.name})"
        except (OSError, ValueError):
            return f"Service-account key file not readable: {p}"
    f = adc_file()
    if not f.is_file():
        return "No gcloud login found. Run: gcloud auth application-default login"
    try:
        info = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return f"gcloud login file unreadable: {f}"
    kind = info.get("type", "unknown")
    who = info.get("client_email") or ""
    if not who:
        g = shutil.which("gcloud")
        if g:
            try:
                command = ["cmd", "/c", g, "config", "get-value", "account"] if (
                    os.name == "nt" and g.lower().endswith((".cmd", ".bat"))
                ) else [g, "config", "get-value", "account"]
                out = subprocess.run(command, capture_output=True, text=True, shell=False,
                                     timeout=15, creationflags=NO_WINDOW)
                who = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
            except (OSError, subprocess.SubprocessError):
                who = ""
    quota = info.get("quota_project_id")
    parts = [f"gcloud login ({kind})", who or "account not shown (gcloud CLI not found)"]
    if quota:
        parts.append(f"quota project {quota}")
    return " · ".join(parts)


def port_owner(host: str, port: int) -> str | None:
    """None when the port is free, otherwise a short description of who holds it."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1" if host in ("0.0.0.0", "localhost") else host, port))
            return None
        except OSError:
            pass
    try:
        out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, timeout=10,
                             creationflags=NO_WINDOW).stdout
        for line in out.splitlines():
            cols = line.split()
            if len(cols) >= 5 and cols[1].endswith(f":{port}") and cols[3] == "LISTENING":
                pid = cols[4]
                name = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"], capture_output=True,
                                      text=True, timeout=10, creationflags=NO_WINDOW).stdout.split(",")[0].strip('"')
                return f"PID {pid} ({name or 'unknown'})"
    except (OSError, subprocess.SubprocessError):
        pass
    return "another program"


# ---------------------------------------------------------------- router runtime
class Inspector:
    """ASGI wrapper around the router app: records one event per HTTP request."""

    def __init__(self, app, sink):
        self.app, self.sink = app, sink

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started, req, resp, state = time.perf_counter(), [], [], {"status": 0, "bytes": 0}

        async def recv():
            msg = await receive()
            if msg["type"] == "http.request" and sum(map(len, req)) < 256_000:
                req.append(msg.get("body", b""))
            return msg

        async def snd(msg):
            if msg["type"] == "http.response.start":
                state["status"] = msg["status"]
            elif msg["type"] == "http.response.body":
                body = msg.get("body", b"")
                state["bytes"] += len(body)
                if state["status"] >= 400 and sum(map(len, resp)) < 32_000:
                    resp.append(body)
            await send(msg)

        error = None
        try:
            await self.app(scope, recv, snd)
        except Exception as exc:  # noqa: BLE001 - recorded, then re-raised for uvicorn
            error = f"{type(exc).__name__}: {exc}"
            state["status"] = state["status"] or 500
            raise
        finally:
            ev = {"ts": datetime.now().strftime("%H:%M:%S"), "method": scope.get("method", ""),
                  "path": scope.get("path", ""), "query": scope.get("query_string", b"").decode(errors="replace"),
                  "status": state["status"], "ms": round((time.perf_counter() - started) * 1000),
                  "bytes": state["bytes"], "client": (scope.get("client") or ("?",))[0], "error": error}
            body = b"".join(req)
            if body:
                try:
                    j = json.loads(body)
                    ev["model"] = j.get("model", "")
                    ev["stream"] = bool(j.get("stream"))
                    msgs = j.get("messages") or []
                    ev["messages"] = len(msgs)
                    if msgs:
                        last = msgs[-1].get("content")
                        ev["prompt"] = (last if isinstance(last, str) else json.dumps(last))[:400]
                    ev["request"] = {k: v for k, v in j.items() if k not in ("messages", "input")}
                except (ValueError, AttributeError):
                    ev["request_raw"] = body[:400].decode(errors="replace")
            if resp:
                ev["response"] = b"".join(resp).decode(errors="replace")[:4000]
            self.sink(ev)


class Router:
    """Runs main.app with uvicorn on a worker thread; restart re-imports main.py so new
    settings take effect."""

    def __init__(self, on_request):
        self.on_request = on_request
        self.server = None
        self.thread = None
        self.started_at = None
        self.state = "stopped"     # stopped | starting | running | stopping | failed
        self.failure = ""

    def running(self) -> bool:
        return self.thread is not None and self.thread.is_alive()

    def start(self, s: "vrc.RouterSettings") -> None:
        if self.running():
            return
        import uvicorn
        for k in vrc.KNOWN:
            os.environ[k] = str(getattr(s, k))
        for k, v in s.extra.items():
            os.environ[k] = v
        main = importlib.reload(sys.modules["main"]) if "main" in sys.modules else importlib.import_module("main")
        cfg = uvicorn.Config(Inspector(main.app, self.on_request), host=s.ROUTER_HOST, port=int(s.ROUTER_PORT),
                             log_config=None, lifespan="on", timeout_graceful_shutdown=5)
        self.server = uvicorn.Server(cfg)
        self.state, self.failure, self.started_at = "starting", "", time.time()
        self.thread = threading.Thread(target=self._run, name="router", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        log = logging.getLogger("vertex-router-app")
        try:
            self.server.run()
        except BaseException as exc:  # noqa: BLE001
            log.exception("router thread crashed")
            self.failure = f"{type(exc).__name__}: {exc}"
        finally:
            if self.state != "stopping" and not self.server.started:
                self.state = "failed"
                self.failure = self.failure or "Startup failed. The Log tab shows why."
            elif self.state != "stopping" and self.server.started:
                self.state = "failed"
                self.failure = self.failure or "The router stopped on its own. The Log tab shows why."
            else:
                self.state = "stopped"

    def poll(self) -> str:
        if self.state == "starting" and self.server is not None and self.server.started:
            self.state = "running"
        return self.state

    def stop(self, timeout: float = 10) -> None:
        if not self.running():
            self.state = "stopped" if self.state != "failed" else self.state
            return
        self.state = "stopping"
        self.server.should_exit = True
        self.thread.join(timeout)
        if self.thread.is_alive():
            self.server.force_exit = True
            self.thread.join(5)
        self.state = "stopped"


class QueueLog(logging.Handler):
    def __init__(self, q: queue.Queue):
        super().__init__()
        self.q = q
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%H:%M:%S"))

    def emit(self, record):
        try:
            self.q.put(("log", record.levelname, self.format(record)))
        except Exception:  # noqa: BLE001
            self.handleError(record)


# ---------------------------------------------------------------- single instance + tray
SHOW_EVENT = "Local\\VertexAIRouter.Show"
STATE_COLOURS = {"running": "#1e8e3e", "starting": "#f9ab00", "stopping": "#f9ab00", "failed": "#d93025"}


def claim_single_instance():
    """Return a handle when this is the first instance, else None.

    A second launch (double-clicking the exe while the router sits in the tray) signals the
    first instance to show its window and then exits, so two routers never fight over a port.
    """
    if os.name != "nt":
        return True
    import ctypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateEventW.restype = ctypes.c_void_p
    k32.SetEvent.argtypes = [ctypes.c_void_p]
    handle = k32.CreateEventW(None, False, False, SHOW_EVENT)
    if handle and ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
        k32.SetEvent(handle)
        return None
    return handle or True


def watch_show_requests(handle, on_show) -> None:
    """Call on_show (from a worker thread) whenever a second launch signals SHOW_EVENT."""
    if os.name != "nt" or handle is True:
        return
    import ctypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]

    def wait():
        while k32.WaitForSingleObject(handle, 0xFFFFFFFF) == 0:  # WAIT_OBJECT_0
            on_show()
    threading.Thread(target=wait, name="show-requests", daemon=True).start()


class Tray:
    """Notification-area icon. Menu clicks arrive on pystray's thread, so every action is
    handed to post(), which queues it for the Tk thread."""

    def __init__(self, icon_path: Path, post):
        import pystray
        from PIL import Image
        self.pystray = pystray
        self.post = post
        try:
            self.base = Image.open(icon_path).convert("RGBA").resize((64, 64))
        except OSError:
            self.base = Image.new("RGBA", (64, 64), "#1a73e8")
        self.state = "stopped"
        item = pystray.MenuItem
        menu = pystray.Menu(
            item("Show window", lambda icon, it: post("show"), default=True),
            item("Start router", lambda icon, it: post("start"),
                 enabled=lambda it: self.state in ("stopped", "failed")),
            item("Stop router", lambda icon, it: post("stop"),
                 enabled=lambda it: self.state in ("running", "starting")),
            item("Copy base URL", lambda icon, it: post("copy_url")),
            pystray.Menu.SEPARATOR,
            item("Quit (stops the router)", lambda icon, it: post("quit")),
        )
        self.icon = pystray.Icon("VertexAIRouter", self._image(self.state), "Vertex AI Router", menu)
        self.icon.run_detached()

    def _image(self, state: str):
        from PIL import ImageDraw
        img = self.base.copy()
        d = ImageDraw.Draw(img)
        d.ellipse((38, 38, 63, 63), fill=STATE_COLOURS.get(state, "#9aa0a6"), outline="white", width=3)
        return img

    def update(self, state: str, tooltip: str) -> None:
        if state != self.state:
            self.state = state
            self.icon.icon = self._image(state)
            self.icon.update_menu()
        tooltip = tooltip[:120]
        if self.icon.title != tooltip:
            self.icon.title = tooltip

    def notify(self, text: str) -> None:
        try:
            self.icon.notify(text, "Vertex AI Router")
        except Exception:  # noqa: BLE001  (balloons are optional)
            pass

    def stop(self) -> None:
        try:
            self.icon.stop()
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------- the window
def build_ui(instance=True, start_hidden: bool = False):
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    events: queue.Queue = queue.Queue()
    root_logger = logging.getLogger()
    root_logger.setLevel(logging.INFO)
    root_logger.addHandler(QueueLog(events))
    fh = logging.handlers.RotatingFileHandler(LOG_FILE, maxBytes=2_000_000, backupCount=2, encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    root_logger.addHandler(fh)
    log = logging.getLogger("vertex-router-app")

    router = Router(lambda ev: events.put(("req", ev)))
    prefs = load_prefs()
    settings = vrc.load(CONFIG)
    stats = {"requests": 0, "errors": 0}
    MAX_REQUESTS = 500
    req_by_id: dict[str, dict] = {}
    req_order: deque[str] = deque()
    req_seq = [0]

    win = tk.Tk()
    win.title("Vertex AI Router")
    win.geometry(prefs.get("geometry", "1100x720"))
    win.minsize(860, 560)
    ico = SRC / "windows" / "app.ico"
    if ico.is_file():
        try:
            win.iconbitmap(str(ico))
        except tk.TclError:
            pass
    style = ttk.Style(win)
    if "vista" in style.theme_names():
        style.theme_use("vista")
    style.configure("Status.TLabel", font=("Segoe UI Semibold", 15))
    style.configure("Muted.TLabel", foreground="#5f6673")
    style.configure("Head.TLabel", font=("Segoe UI Semibold", 10))
    from tkinter import font as tkfont
    mono = ("Cascadia Mono", 9) if "Cascadia Mono" in tkfont.families(win) else ("Consolas", 9)

    # ---- header
    head = ttk.Frame(win, padding=(14, 12, 14, 6))
    head.pack(fill="x")
    dot = tk.Canvas(head, width=16, height=16, highlightthickness=0)
    dot.pack(side="left", padx=(0, 8))
    dot_id = dot.create_oval(2, 2, 14, 14, fill="#9aa0a6", outline="")
    status_var = tk.StringVar(value="Stopped")
    ttk.Label(head, textvariable=status_var, style="Status.TLabel").pack(side="left")
    detail_var = tk.StringVar(value="")
    ttk.Label(head, textvariable=detail_var, style="Muted.TLabel").pack(side="left", padx=14)
    btns = ttk.Frame(head)
    btns.pack(side="right")
    start_btn = ttk.Button(btns, text="Start")
    stop_btn = ttk.Button(btns, text="Stop")
    restart_btn = ttk.Button(btns, text="Restart")
    for b in (start_btn, stop_btn, restart_btn):
        b.pack(side="left", padx=3)

    nb = ttk.Notebook(win)
    nb.pack(fill="both", expand=True, padx=10, pady=(4, 10))

    def tab(title):
        f = ttk.Frame(nb, padding=12)
        nb.add(f, text=title)
        return f

    t_over, t_req, t_log, t_play, t_set = (tab(x) for x in ("Overview", "Requests", "Log", "Playground", "Settings"))

    def copy(text, what):
        win.clipboard_clear()
        win.clipboard_append(text)
        log.info("%s copied to the clipboard", what)

    def base_url():
        return settings.base_url

    def api(path, body=None, timeout=120):
        req = urllib.request.Request(base_url().removesuffix("/v1") + path,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Authorization": f"Bearer {settings.PROXY_API_KEY}",
                                              "Content-Type": "application/json"})
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, json.loads(r.read() or b"{}"), time.perf_counter() - t0
        except urllib.error.HTTPError as e:
            raw = e.read().decode(errors="replace")
            try:
                return e.code, json.loads(raw), time.perf_counter() - t0
            except ValueError:
                return e.code, raw, time.perf_counter() - t0

    def in_thread(fn, done=None):
        def work():
            try:
                res = fn()
            except Exception as exc:  # noqa: BLE001
                res = exc
            if done:
                events.put(("call", done, res))
        threading.Thread(target=work, daemon=True).start()

    # ---- Overview
    info = ttk.Frame(t_over)
    info.pack(fill="x")
    rows = {}
    for i, (key, label) in enumerate([("url", "Base URL"), ("project", "Project"), ("region", "Region"),
                                      ("creds", "Requests run as"), ("model", "Default chat model"),
                                      ("health", "Health check"), ("config", "Settings file"), ("logfile", "Log file")]):
        ttk.Label(info, text=label, style="Head.TLabel").grid(row=i, column=0, sticky="w", pady=3, padx=(0, 18))
        v = tk.StringVar()
        ttk.Label(info, textvariable=v, wraplength=760).grid(row=i, column=1, sticky="w", pady=3)
        rows[key] = v
    acts = ttk.Frame(t_over, padding=(0, 12, 0, 6))
    acts.pack(fill="x")
    ttk.Button(acts, text="Copy base URL", command=lambda: copy(base_url(), "Base URL")).pack(side="left", padx=(0, 6))
    ttk.Button(acts, text="Copy API key", command=lambda: copy(settings.PROXY_API_KEY, "API key")).pack(side="left", padx=6)
    ttk.Button(acts, text="Open API docs", command=lambda: webbrowser.open(base_url().removesuffix("/v1") + "/docs")).pack(side="left", padx=6)
    ttk.Button(acts, text="Open settings folder", command=lambda: os.startfile(APP_DIR)).pack(side="left", padx=6)
    ttk.Button(acts, text="Run self-test", command=lambda: self_test()).pack(side="left", padx=6)
    autostart_var = tk.BooleanVar(value=prefs.get("start_on_open", False))
    ttk.Checkbutton(acts, text="Start the router when this window opens", variable=autostart_var,
                    command=lambda: (prefs.__setitem__("start_on_open", autostart_var.get()), save_prefs(prefs))).pack(side="right")
    tray_var = tk.BooleanVar(value=prefs.get("close_to_tray", True))
    ttk.Checkbutton(acts, text="Close to tray", variable=tray_var,
                    command=lambda: (prefs.__setitem__("close_to_tray", tray_var.get()), save_prefs(prefs))).pack(side="right", padx=(0, 12))
    ttk.Label(t_over, text="Problems", style="Head.TLabel").pack(anchor="w", pady=(10, 2))
    problems = tk.Text(t_over, height=6, wrap="word", relief="flat", background=win.cget("background"), font=("Segoe UI", 10))
    problems.pack(fill="both", expand=True)

    def refresh_overview():
        rows["url"].set(base_url())
        rows["project"].set(settings.GCP_PROJECT_ID or "not set")
        rows["region"].set(settings.GCP_REGION)
        rows["model"].set(settings.DEFAULT_CHAT_MODEL)
        rows["config"].set(str(CONFIG) + ("" if CONFIG.is_file() else "  (not created yet, see Settings)"))
        rows["logfile"].set(str(LOG_FILE))
        rows["creds"].set("checking…")
        in_thread(lambda: credential_summary(settings), lambda r: rows["creds"].set(str(r)))
        found = vrc.validate(settings) if CONFIG.is_file() else ["No settings saved yet. Open Settings, fill them in (or Import .env…) and Save."]
        if settings.ROUTER_HOST not in ("127.0.0.1", "localhost", "::1"):
            found.append(f"Listening on {settings.ROUTER_HOST}: anyone who reaches it and knows the key spends your Google credits.")
        if not router.running() and settings.ROUTER_PORT.isdigit():
            owner = port_owner(settings.ROUTER_HOST, int(settings.ROUTER_PORT))
            if owner:
                found.append(f"Port {settings.ROUTER_PORT} is already in use by {owner}. Stop that program or change the port.")
        problems.configure(state="normal")
        problems.delete("1.0", "end")
        problems.insert("end", "\n".join(f"• {p}" for p in found) if found else "None found.")
        problems.configure(state="disabled")

    # ---- Requests
    req_top = ttk.Frame(t_req)
    req_top.pack(fill="x", pady=(0, 6))
    req_count = tk.StringVar(value="No requests yet")
    ttk.Label(req_top, textvariable=req_count).pack(side="left")
    only_err = tk.BooleanVar(value=False)
    ttk.Checkbutton(req_top, text="Only errors", variable=only_err, command=lambda: redraw_requests()).pack(side="right")
    ttk.Button(req_top, text="Clear", command=lambda: (req_by_id.clear(), req_order.clear(), stats.update(requests=0, errors=0), redraw_requests())).pack(side="right", padx=8)
    pane = ttk.PanedWindow(t_req, orient="vertical")
    pane.pack(fill="both", expand=True)
    cols = ("time", "method", "path", "model", "status", "ms", "stream")
    tree = ttk.Treeview(pane, columns=cols, show="headings", height=12)
    for c, w in zip(cols, (80, 70, 230, 220, 70, 80, 70)):
        tree.heading(c, text=c.capitalize() if c != "ms" else "Time (ms)")
        tree.column(c, width=w, anchor="w" if c in ("path", "model") else "center")
    tree.tag_configure("err", foreground="#b3261e")
    tree.tag_configure("warn", foreground="#8a5a00")
    pane.add(tree, weight=3)
    det_frame = ttk.Frame(pane)
    det_bar = ttk.Frame(det_frame)
    det_bar.pack(fill="x", pady=(6, 2))
    ttk.Label(det_bar, text="Selected request", style="Head.TLabel").pack(side="left")
    ttk.Button(det_bar, text="Copy as curl", command=lambda: copy_curl()).pack(side="right")
    det = tk.Text(det_frame, height=10, wrap="word", font=mono)
    det.pack(fill="both", expand=True)
    pane.add(det_frame, weight=2)

    def redraw_requests():
        tree.delete(*tree.get_children())
        for iid in req_order:
            ev = req_by_id[iid]
            if only_err.get() and ev["status"] < 400:
                continue
            tag = "err" if ev["status"] >= 500 or ev.get("error") else "warn" if ev["status"] >= 400 else ""
            tree.insert("", 0, iid=iid, tags=(tag,), values=(ev["ts"], ev["method"], ev["path"], ev.get("model", ""),
                                                            ev["status"], ev["ms"], "yes" if ev.get("stream") else ""))
        req_count.set(f"{stats['requests']} requests · {stats['errors']} errors" if stats["requests"] else "No requests yet")

    def on_select(_=None):
        sel = tree.selection()
        if not sel:
            return
        ev = req_by_id.get(sel[0])
        if ev is None:
            return
        det.delete("1.0", "end")
        det.insert("end", json.dumps(ev, indent=2, ensure_ascii=False))

    def copy_curl():
        sel = tree.selection()
        if not sel:
            return
        ev = req_by_id.get(sel[0])
        if ev is None:
            return
        url = base_url().removesuffix("/v1") + ev["path"] + (f"?{ev['query']}" if ev.get("query") else "")
        cmd = f'curl -s "{url}" -H "Authorization: Bearer %VERTEX_ROUTER_KEY%"'
        if ev["method"] == "POST":
            body = dict(ev.get("request") or {})
            if ev.get("prompt") is not None:
                body["messages"] = [{"role": "user", "content": ev["prompt"]}]
            cmd += ' -H "Content-Type: application/json" -d "' + json.dumps(body).replace('"', '\\"') + '"'
        copy(cmd, "curl command (key as %VERTEX_ROUTER_KEY%)")

    tree.bind("<<TreeviewSelect>>", on_select)

    # ---- Log
    log_top = ttk.Frame(t_log)
    log_top.pack(fill="x", pady=(0, 6))
    ttk.Label(log_top, text="Show").pack(side="left")
    level_var = tk.StringVar(value="INFO")
    ttk.Combobox(log_top, textvariable=level_var, values=list(LEVELS)[:4], width=9, state="readonly").pack(side="left", padx=6)
    ttk.Label(log_top, text="Filter").pack(side="left", padx=(12, 0))
    filt = tk.StringVar()
    ttk.Entry(log_top, textvariable=filt, width=30).pack(side="left", padx=6)
    follow = tk.BooleanVar(value=True)
    ttk.Checkbutton(log_top, text="Follow", variable=follow).pack(side="left", padx=12)
    ttk.Button(log_top, text="Open log file", command=lambda: os.startfile(LOG_FILE) if LOG_FILE.exists() else None).pack(side="right")
    ttk.Button(log_top, text="Clear", command=lambda: (log_lines.clear(), redraw_log())).pack(side="right", padx=6)
    logbox = tk.Text(t_log, wrap="none", font=mono)
    ysb = ttk.Scrollbar(t_log, orient="vertical", command=logbox.yview)
    logbox.configure(yscrollcommand=ysb.set)
    ysb.pack(side="right", fill="y")
    logbox.pack(fill="both", expand=True)
    for lvl, colour in (("WARNING", "#8a5a00"), ("ERROR", "#b3261e"), ("CRITICAL", "#b3261e"), ("DEBUG", "#80868b")):
        logbox.tag_configure(lvl, foreground=colour)
    log_lines: list[tuple[str, str]] = []

    def visible(lvl, text):
        return LEVELS.get(lvl, 20) >= LEVELS[level_var.get()] and filt.get().lower() in text.lower()

    def redraw_log():
        logbox.delete("1.0", "end")
        for lvl, text in log_lines:
            if visible(lvl, text):
                logbox.insert("end", text + "\n", lvl)
        if follow.get():
            logbox.see("end")

    level_var.trace_add("write", lambda *_: redraw_log())
    filt.trace_add("write", lambda *_: redraw_log())

    # ---- Playground
    pg_top = ttk.Frame(t_play)
    pg_top.pack(fill="x")
    ttk.Label(pg_top, text="Model").pack(side="left")
    model_var = tk.StringVar(value=settings.DEFAULT_CHAT_MODEL)
    model_box = ttk.Combobox(pg_top, textvariable=model_var, width=36)
    model_box.pack(side="left", padx=6)
    ttk.Button(pg_top, text="Load models", command=lambda: load_models()).pack(side="left")
    ttk.Label(pg_top, text="Max tokens").pack(side="left", padx=(16, 4))
    maxtok = tk.StringVar(value="512")
    ttk.Entry(pg_top, textvariable=maxtok, width=7).pack(side="left")
    ttk.Label(pg_top, text="Temperature").pack(side="left", padx=(16, 4))
    temp = tk.StringVar(value="0.7")
    ttk.Entry(pg_top, textvariable=temp, width=5).pack(side="left")
    ttk.Label(t_play, text="System prompt (optional)", style="Head.TLabel").pack(anchor="w", pady=(12, 2))
    sys_box = tk.Text(t_play, height=2, wrap="word", font=("Segoe UI", 10))
    sys_box.pack(fill="x")
    ttk.Label(t_play, text="Message", style="Head.TLabel").pack(anchor="w", pady=(10, 2))
    msg_box = tk.Text(t_play, height=4, wrap="word", font=("Segoe UI", 10))
    msg_box.pack(fill="x")
    msg_box.insert("end", "Reply with one short sentence: which model are you?")
    pg_act = ttk.Frame(t_play, padding=(0, 8))
    pg_act.pack(fill="x")
    send_btn = ttk.Button(pg_act, text="Send", command=lambda: send_chat())
    send_btn.pack(side="left")
    raw_var = tk.BooleanVar(value=False)
    ttk.Checkbutton(pg_act, text="Show raw JSON", variable=raw_var).pack(side="left", padx=12)
    pg_meta = tk.StringVar()
    ttk.Label(pg_act, textvariable=pg_meta, style="Muted.TLabel").pack(side="left", padx=12)
    out_box = tk.Text(t_play, wrap="word", font=("Segoe UI", 10))
    out_box.pack(fill="both", expand=True)

    def need_running() -> bool:
        if router.poll() != "running":
            messagebox.showinfo("Router not running", "Start the router first.")
            return False
        return True

    def load_models():
        if not need_running():
            return

        def done(res):
            if isinstance(res, Exception):
                log.error("Load models failed: %s", res)
                return
            code, body, _ = res
            if code == 200:
                ids = [m["id"] for m in body.get("data", [])]
                model_box["values"] = ids
                set_model_box["values"] = ids
                log.info("Loaded %d models", len(ids))
            else:
                log.error("Load models: HTTP %s %s", code, body)
        in_thread(lambda: api("/v1/models", timeout=60), done)

    def send_chat():
        if not need_running():
            return
        msgs = []
        if sys_box.get("1.0", "end").strip():
            msgs.append({"role": "system", "content": sys_box.get("1.0", "end").strip()})
        msgs.append({"role": "user", "content": msg_box.get("1.0", "end").strip()})
        try:
            body = {"model": model_var.get().strip(), "messages": msgs, "max_tokens": int(maxtok.get()),
                    "temperature": float(temp.get())}
        except ValueError:
            messagebox.showerror("Playground", "Max tokens must be a whole number and temperature a number.")
            return
        send_btn.configure(state="disabled")
        pg_meta.set("waiting for Vertex…")

        def done(res):
            send_btn.configure(state="normal")
            out_box.delete("1.0", "end")
            if isinstance(res, Exception):
                pg_meta.set("failed")
                out_box.insert("end", f"{type(res).__name__}: {res}")
                return
            code, data, secs = res
            if code == 200 and not raw_var.get():
                msg = data["choices"][0]["message"]
                out_box.insert("end", msg.get("content") or json.dumps(msg, indent=2))
                u = data.get("usage") or {}
                pg_meta.set(f"HTTP 200 · {secs:.1f} s · {u.get('prompt_tokens', '?')} in / {u.get('completion_tokens', '?')} out tokens")
            else:
                pg_meta.set(f"HTTP {code} · {secs:.1f} s")
                out_box.insert("end", json.dumps(data, indent=2, ensure_ascii=False) if not isinstance(data, str) else data)
        in_thread(lambda: api("/v1/chat/completions", body), done)

    def self_test():
        if not need_running():
            return
        log.info("Self-test: /health, /v1/models, one chat request")

        def run():
            out = []
            try:
                with urllib.request.urlopen(base_url().removesuffix("/v1") + "/health", timeout=10) as r:
                    out.append(f"/health → {r.status}")
            except Exception as e:  # noqa: BLE001
                out.append(f"/health → {e}")
            code, body, secs = api("/v1/models", timeout=60)
            out.append(f"/v1/models → {code}, {len(body.get('data', [])) if isinstance(body, dict) else '?'} models, {secs:.1f} s")
            code, body, secs = api("/v1/chat/completions", {"model": settings.DEFAULT_CHAT_MODEL, "max_tokens": 50,
                                                           "messages": [{"role": "user", "content": "Reply with exactly: pong"}]})
            ok = code == 200 and isinstance(body, dict)
            reply = body["choices"][0]["message"].get("content") if ok else body
            out.append(f"chat {settings.DEFAULT_CHAT_MODEL} → {code}, {secs:.1f} s, reply {str(reply)[:120]!r}")
            return out
        in_thread(run, lambda res: [log.info("Self-test: %s", line) for line in (res if isinstance(res, list) else [res])])

    # ---- Settings
    form = ttk.Frame(t_set)
    form.pack(fill="x")
    fvars: dict[str, tk.StringVar] = {}
    labels = [("GCP_PROJECT_ID", "Project ID"), ("GCP_REGION", "Region"), ("ROUTER_HOST", "Listen address"),
              ("ROUTER_PORT", "Port"), ("PROXY_API_KEY", "Router API key"), ("DEFAULT_CHAT_MODEL", "Default chat model"),
              ("DEFAULT_EMBEDDING_MODEL", "Default embedding model"),
              ("GOOGLE_APPLICATION_CREDENTIALS", "Service-account key file")]
    key_entry = None
    set_model_box = None
    for i, (k, label) in enumerate(labels):
        ttk.Label(form, text=label, style="Head.TLabel").grid(row=i, column=0, sticky="w", pady=4, padx=(0, 16))
        v = tk.StringVar(value=str(getattr(settings, k)))
        fvars[k] = v
        if k == "DEFAULT_CHAT_MODEL":
            w = ttk.Combobox(form, textvariable=v, width=52)
            set_model_box = w
        else:
            w = ttk.Entry(form, textvariable=v, width=55, show="•" if k == "PROXY_API_KEY" else "")
        w.grid(row=i, column=1, sticky="w", pady=4)
        if k == "PROXY_API_KEY":
            key_entry = w
            side = ttk.Frame(form)
            side.grid(row=i, column=2, sticky="w", padx=8)
            show = tk.BooleanVar(value=False)
            ttk.Checkbutton(side, text="Show", variable=show,
                            command=lambda: key_entry.configure(show="" if show.get() else "•")).pack(side="left")
            ttk.Button(side, text="Generate", command=lambda: fvars["PROXY_API_KEY"].set(vrc.generate_key())).pack(side="left", padx=6)
        if k == "GOOGLE_APPLICATION_CREDENTIALS":
            ttk.Button(form, text="Browse…", command=lambda: fvars["GOOGLE_APPLICATION_CREDENTIALS"].set(
                filedialog.askopenfilename(filetypes=[("JSON key", "*.json")]) or fvars["GOOGLE_APPLICATION_CREDENTIALS"].get())
            ).grid(row=i, column=2, sticky="w", padx=8)
    ttk.Label(t_set, style="Muted.TLabel", wraplength=900, justify="left", text=(
        "Leave the key file empty to use your gcloud login (Application Default Credentials). Keep the listen address "
        "at 127.0.0.1 unless other machines must reach the router. Only gemini-* models are accepted.")).pack(anchor="w", pady=10)
    set_act = ttk.Frame(t_set)
    set_act.pack(fill="x")
    set_msg = tk.StringVar()

    def form_settings() -> "vrc.RouterSettings":
        s = vrc.RouterSettings(extra=dict(settings.extra))
        for k, v in fvars.items():
            setattr(s, k, v.get().strip())
        return s

    def do_save():
        nonlocal settings
        s = form_settings()
        try:
            path = save_settings(s)
        except ValueError as e:
            set_msg.set("Not saved:\n" + str(e))
            return
        settings = s
        set_msg.set(f"Saved to {path}")
        log.info("Settings saved to %s", path)
        refresh_overview()
        if router.running() and messagebox.askyesno("Restart router", "Restart the router with the new settings now?"):
            restart()

    def do_import():
        f = filedialog.askopenfilename(title="Import settings from a .env file", filetypes=[("env files", "*.env *.txt .env"), ("All files", "*.*")])
        if not f:
            return
        s = vrc.parse(Path(f).read_text(encoding="utf-8", errors="replace"))
        for k in fvars:
            val = str(getattr(s, k))
            if val and val != str(getattr(vrc.RouterSettings(), k)):
                fvars[k].set(val)
        set_msg.set(f"Imported from {f}. Check the fields, then Save.")

    ttk.Button(set_act, text="Save", command=do_save).pack(side="left")
    ttk.Button(set_act, text="Import .env…", command=do_import).pack(side="left", padx=8)
    ttk.Button(set_act, text="Check", command=lambda: set_msg.set("\n".join(vrc.validate(form_settings())) or "Looks good.")).pack(side="left")
    ttk.Label(t_set, textvariable=set_msg, wraplength=900, justify="left").pack(anchor="w", pady=10)

    # ---- control
    def set_buttons():
        st = router.poll()
        start_btn.configure(state="disabled" if st in ("running", "starting", "stopping") else "normal")
        stop_btn.configure(state="normal" if st in ("running", "starting") else "disabled")
        restart_btn.configure(state="normal" if st == "running" else "disabled")

    def start():
        if not CONFIG.is_file():
            nb.select(t_set)
            messagebox.showinfo("Settings needed", "Save your settings first (Settings tab).")
            return
        errs = vrc.validate(settings)
        if errs:
            nb.select(t_over)
            refresh_overview()
            messagebox.showerror("Cannot start", "\n".join(errs))
            return
        owner = port_owner(settings.ROUTER_HOST, int(settings.ROUTER_PORT))
        if owner:
            messagebox.showerror("Port in use", f"Port {settings.ROUTER_PORT} is already in use by {owner}.")
            return
        log.info("Starting router on %s", base_url())
        try:
            router.start(settings)
        except Exception as exc:  # noqa: BLE001
            log.exception("Router failed to start")
            router.state, router.failure = "failed", f"{type(exc).__name__}: {exc}"
        set_buttons()

    def stop():
        log.info("Stopping router")
        stop_btn.configure(state="disabled")
        win.update_idletasks()
        router.stop()
        set_buttons()

    def restart():
        stop()
        start()

    start_btn.configure(command=start)
    stop_btn.configure(command=stop)
    restart_btn.configure(command=restart)

    last_health = {"t": 0.0}

    def tick():
        st = router.poll()
        colour = {"running": "#1e8e3e", "starting": "#f9ab00", "stopping": "#f9ab00", "failed": "#d93025"}.get(st, "#9aa0a6")
        dot.itemconfigure(dot_id, fill=colour)
        if st == "running":
            up = int(time.time() - (router.started_at or time.time()))
            status_var.set("Running")
            detail_var.set(f"{base_url()} · up {up // 3600}h {up % 3600 // 60}m {up % 60}s · "
                           f"{stats['requests']} requests · {stats['errors']} errors")
            if time.time() - last_health["t"] > 10:
                last_health["t"] = time.time()

                def h():
                    with urllib.request.urlopen(base_url().removesuffix("/v1") + "/health", timeout=5) as r:
                        return json.loads(r.read())
                in_thread(h, lambda r: rows["health"].set(
                    f"failed: {r}" if isinstance(r, Exception) else f"{r.get('status')} at {datetime.now():%H:%M:%S}"))
        elif st == "failed":
            status_var.set("Failed")
            detail_var.set(router.failure)
            rows["health"].set("router not running")
        else:
            status_var.set(st.capitalize())
            detail_var.set("" if st != "stopped" else "Press Start to run the router.")
            rows["health"].set("router not running")
        if tray is not None:
            tray.update(st, f"Vertex AI Router · {status_var.get()}" + (f" · {base_url()}" if st == "running" else ""))
        set_buttons()
        win.after(1000, tick)

    def pump():
        new_log = False
        for _ in range(500):
            try:
                kind, *rest = events.get_nowait()
            except queue.Empty:
                break
            if kind == "log":
                lvl, text = rest
                log_lines.append((lvl, text))
                if visible(lvl, text):
                    logbox.insert("end", text + "\n", lvl)
                    new_log = True
            elif kind == "req":
                ev = rest[0]
                req_seq[0] += 1
                iid = str(req_seq[0])
                req_by_id[iid] = ev
                req_order.append(iid)
                while len(req_order) > MAX_REQUESTS:
                    old_id = req_order.popleft()
                    req_by_id.pop(old_id, None)
                    if tree.exists(old_id):
                        tree.delete(old_id)
                stats["requests"] += 1
                if ev["status"] >= 400 or ev.get("error"):
                    stats["errors"] += 1
                if not (only_err.get() and ev["status"] < 400):
                    tag = "err" if ev["status"] >= 500 or ev.get("error") else "warn" if ev["status"] >= 400 else ""
                    tree.insert("", 0, iid=iid, tags=(tag,), values=(ev["ts"], ev["method"], ev["path"], ev.get("model", ""),
                                                                    ev["status"], ev["ms"], "yes" if ev.get("stream") else ""))
                req_count.set(f"{stats['requests']} requests · {stats['errors']} errors")
            elif kind == "call":
                cb, res = rest
                cb(res)
        if len(log_lines) > 6000:
            del log_lines[:1000]
            redraw_log()
        elif new_log and follow.get():
            logbox.see("end")
        win.after(150, pump)

    def show_window():
        win.deiconify()
        win.state("normal")
        win.lift()
        win.attributes("-topmost", True)
        win.after(250, lambda: win.attributes("-topmost", False))
        win.focus_force()

    def hide_to_tray():
        prefs["geometry"] = win.geometry()
        save_prefs(prefs)
        win.withdraw()
        if not prefs.get("tray_hint_shown"):
            tray.notify("Still running in the notification area. Right-click the icon to quit.")
            prefs["tray_hint_shown"] = True
            save_prefs(prefs)

    def quit_app():
        if win.state() != "withdrawn":
            prefs["geometry"] = win.geometry()
        save_prefs(prefs)
        router.stop(timeout=5)
        if tray is not None:
            tray.stop()
        win.destroy()

    def tray_start():
        # Start may need to show a dialog (missing settings, port in use): bring the window up first.
        if not CONFIG.is_file() or vrc.validate(settings) or port_owner(settings.ROUTER_HOST, int(settings.ROUTER_PORT)):
            show_window()
        start()

    tray_actions = {"show": show_window, "start": tray_start, "stop": stop,
                    "copy_url": lambda: copy(base_url(), "Base URL"), "quit": quit_app}

    tray = None
    try:
        tray = Tray(ico, lambda action: events.put(("call", lambda a: tray_actions[a](), action)))
    except Exception as exc:  # noqa: BLE001  (no pystray/Pillow, or no notification area)
        log.warning("Tray icon unavailable (%s); closing the window quits the app", exc)
    watch_show_requests(instance, lambda: events.put(("call", lambda _: show_window(), None)))

    def on_close():
        if tray is not None and tray_var.get():
            hide_to_tray()
            return
        if router.running() and not messagebox.askyesno("Quit", "Stop the router and close the window?"):
            return
        quit_app()

    win.protocol("WM_DELETE_WINDOW", on_close)
    log.info("Vertex AI Router app %s · settings %s", "exe" if FROZEN else "source", CONFIG)
    refresh_overview()
    tick()
    pump()
    if not CONFIG.is_file():
        nb.select(t_set)
    else:
        if prefs.get("start_on_open"):
            win.after(300, start)
        if start_hidden and tray is not None:
            win.withdraw()
    win.mainloop()


if __name__ == "__main__":
    _instance = claim_single_instance()
    if _instance is None:
        sys.exit(0)  # the running instance was asked to show its window
    # --tray: start hidden in the notification area (for a logon autostart entry).
    build_ui(_instance, start_hidden="--tray" in sys.argv[1:])
