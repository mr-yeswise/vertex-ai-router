#!/usr/bin/python3
"""Vertex AI Router — Linux settings and control app (GTK4 + libadwaita).

Edits ~/.config/vertex-ai-router/router.env and drives the systemd user service
`vertex-ai-router.service` (start/stop/restart/autostart, live test, journal log).
Runs with the system python3 because PyGObject comes from Fedora (python3-gobject).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk  # noqa: E402

# The installer puts this file next to vertex_router_config.py; a source checkout has both in linux/.
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path.home() / ".local/share/vertex-ai-router/app"))
import vertex_router_config as vrc  # noqa: E402

REGIONS = ["global", "us-central1", "us-east5", "europe-west1", "europe-west3", "europe-west4",
           "europe-west9", "asia-northeast1"]


def systemctl(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["systemctl", "--user", *args, vrc.SERVICE],
                          capture_output=True, text=True, timeout=30)


def service_state() -> tuple[str, bool, bool]:
    """(active-state, enabled, unit-installed)."""
    active = systemctl("is-active").stdout.strip() or "unknown"
    enabled = systemctl("is-enabled").stdout.strip() == "enabled"
    installed = systemctl("cat").returncode == 0
    return active, enabled, installed


def http_get(url: str, key: str | None = None, timeout: float = 15) -> tuple[int, str]:
    req = urllib.request.Request(url)
    if key:
        req.add_header("Authorization", f"Bearer {key}")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 (loopback URL from config)
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return 0, str(e)


class ModelPicker:
    """Searchable drop-down of model ids plus an 'Other…' entry for an id not in the list."""
    OTHER = "Other…"

    def __init__(self, title: str, models: list[str], current: str):
        self.models: list[str] = []
        self.combo = Adw.ComboRow(title=title, enable_search=True)
        self.combo.set_expression(Gtk.PropertyExpression.new(Gtk.StringObject, None, "string"))
        self.custom = Adw.EntryRow(title=f"{title} id (custom)")
        self.combo.connect("notify::selected", lambda *_: self._sync())
        self.set_models(models, current)

    def set_models(self, models: list[str], current: str | None = None) -> None:
        cur = current if current is not None else self.value()
        self.models = list(dict.fromkeys(models))
        if cur and cur not in self.models:
            self.models.insert(0, cur)
        self.combo.set_model(Gtk.StringList.new([*self.models, self.OTHER]))
        self.combo.set_selected(self.models.index(cur) if cur in self.models else 0)
        self.custom.set_text(cur or "")
        self._sync()

    def _sync(self) -> None:
        self.custom.set_visible(self.combo.get_selected() == len(self.models))

    def value(self) -> str:
        i = self.combo.get_selected()
        if i == len(self.models):
            return self.custom.get_text().strip()
        return self.models[i] if 0 <= i < len(self.models) else ""


class Window(Adw.ApplicationWindow):
    def __init__(self, app: Adw.Application):
        super().__init__(application=app, title="Vertex AI Router")
        self.set_default_size(720, 760)
        self.settings = vrc.load()

        self.toasts = Adw.ToastOverlay()
        view = Adw.ToolbarView()
        header = Adw.HeaderBar()
        self.stack = Adw.ViewStack()
        switcher = Adw.ViewSwitcher(stack=self.stack, policy=Adw.ViewSwitcherPolicy.WIDE)
        header.set_title_widget(switcher)
        save = Gtk.Button(label="Save", css_classes=["suggested-action"])
        save.connect("clicked", self.on_save)
        header.pack_end(save)
        view.add_top_bar(header)
        view.set_content(self.stack)
        self.toasts.set_child(view)
        self.set_content(self.toasts)

        self.stack.add_titled_with_icon(self.build_settings(), "settings", "Settings",
                                        "preferences-system-symbolic")
        self.stack.add_titled_with_icon(self.build_server(), "server", "Server",
                                        "network-server-symbolic")
        self.refresh_status()
        GLib.timeout_add_seconds(5, self._tick)

    # ------------------------------------------------------------ settings page
    def build_settings(self) -> Gtk.Widget:
        page = Adw.PreferencesPage()
        s = self.settings

        g = Adw.PreferencesGroup(title="Google Cloud",
                                 description="Gemini models on Vertex AI, billed to this project.")
        self.project = Adw.EntryRow(title="Project ID", text=s.GCP_PROJECT_ID)
        g.add(self.project)
        regions = REGIONS if s.GCP_REGION in REGIONS else [*REGIONS, s.GCP_REGION]
        self.region = Adw.ComboRow(title="Region", model=Gtk.StringList.new(regions))
        self.region.set_selected(regions.index(s.GCP_REGION))
        g.add(self.region)
        page.add(g)

        a = Adw.PreferencesGroup(title="Authentication",
                                 description="The router never uses a Google API key.")
        self.auth_mode = Adw.ComboRow(title="Credentials", model=Gtk.StringList.new(
            ["gcloud login (Application Default Credentials)", "Service-account key file"]))
        self.auth_mode.set_selected(1 if s.GOOGLE_APPLICATION_CREDENTIALS else 0)
        self.auth_mode.connect("notify::selected", lambda *_: self.update_auth_rows())
        a.add(self.auth_mode)

        self.adc_row = Adw.ActionRow(title="gcloud credentials")
        self.adc_btn = Gtk.Button(label="Log in…", valign=Gtk.Align.CENTER)
        self.adc_btn.connect("clicked", self.on_gcloud_login)
        self.adc_row.add_suffix(self.adc_btn)
        a.add(self.adc_row)

        self.sa_row = Adw.ActionRow(title="Key file", subtitle=s.GOOGLE_APPLICATION_CREDENTIALS or "none chosen")
        pick = Gtk.Button(label="Choose…", valign=Gtk.Align.CENTER)
        pick.connect("clicked", self.on_pick_keyfile)
        self.sa_row.add_suffix(pick)
        self.sa_path = s.GOOGLE_APPLICATION_CREDENTIALS
        a.add(self.sa_row)
        self.account_row = Adw.ActionRow(title="Requests run as", subtitle="checking…",
                                         subtitle_selectable=True)
        acc_btn = Gtk.Button(icon_name="view-refresh-symbolic", valign=Gtk.Align.CENTER,
                             css_classes=["flat"], tooltip_text="Check which Google account is used")
        acc_btn.connect("clicked", lambda *_: self.refresh_account())
        self.account_row.add_suffix(acc_btn)
        a.add(self.account_row)
        page.add(a)

        r = Adw.PreferencesGroup(title="Router",
                                 description="OpenAI-compatible endpoint for your agents.")
        self.host = Adw.EntryRow(title="Listen address", text=s.ROUTER_HOST)
        self.host.connect("changed", lambda *_: self.update_host_warning())
        r.add(self.host)
        self.port = Adw.SpinRow.new_with_range(1024, 65535, 1)
        self.port.set_title("Port")
        self.port.set_value(int(s.ROUTER_PORT) if s.ROUTER_PORT.isdigit() else 8000)
        r.add(self.port)
        self.key = Adw.PasswordEntryRow(title="Router API key (agents send it as Bearer)",
                                        text=s.PROXY_API_KEY)
        gen = Gtk.Button(icon_name="view-refresh-symbolic", tooltip_text="Generate a new key",
                         valign=Gtk.Align.CENTER, css_classes=["flat"])
        gen.connect("clicked", lambda *_: self.key.set_text(vrc.generate_key()))
        cp = Gtk.Button(icon_name="edit-copy-symbolic", tooltip_text="Copy key",
                        valign=Gtk.Align.CENTER, css_classes=["flat"])
        cp.connect("clicked", lambda *_: self.copy(self.key.get_text(), "API key copied"))
        self.key.add_suffix(gen)
        self.key.add_suffix(cp)
        r.add(self.key)
        self.host_warn = Adw.ActionRow(title="Exposed on the network",
                                       subtitle="Anyone who can reach this address and knows the key "
                                                "spends your Google credits. Use 127.0.0.1 unless you need LAN access.",
                                       css_classes=["error"])
        r.add(self.host_warn)
        page.add(r)

        m = Adw.PreferencesGroup(title="Default models",
                                 description="Used when an agent sends no model. Gemini only.")
        self.models_btn = Gtk.Button(icon_name="view-refresh-symbolic", css_classes=["flat"],
                                     tooltip_text="Load the live model list from the router")
        self.models_btn.connect("clicked", lambda *_: self.refresh_models())
        m.set_header_suffix(self.models_btn)
        self.chat = ModelPicker("Chat model", vrc.FALLBACK_CHAT_MODELS, s.DEFAULT_CHAT_MODEL)
        self.emb = ModelPicker("Embedding model", vrc.FALLBACK_EMBEDDING_MODELS, s.DEFAULT_EMBEDDING_MODEL)
        for picker in (self.chat, self.emb):
            m.add(picker.combo)
            m.add(picker.custom)
        self.models_src = Adw.ActionRow(title="Model list", subtitle="built-in Gemini list")
        m.add(self.models_src)
        page.add(m)

        self.update_auth_rows()
        self.update_host_warning()
        self.refresh_account()
        GLib.idle_add(lambda: self.refresh_models(quiet=True) and False)
        return page

    def refresh_models(self, quiet: bool = False) -> bool:
        s = self.settings

        def work():
            code, body = http_get(s.base_url + "/models", s.PROXY_API_KEY, timeout=20)
            ids = []
            if code == 200:
                try:
                    ids = [d.get("id", "") for d in json.loads(body).get("data", [])]
                except ValueError:
                    ids = []
            chat, emb = vrc.split_models(ids)
            GLib.idle_add(self._apply_models, chat, emb, code, quiet)
        threading.Thread(target=work, daemon=True).start()
        return False

    def _apply_models(self, chat, emb, code, quiet) -> bool:
        if chat or emb:
            self.chat.set_models(chat or vrc.FALLBACK_CHAT_MODELS)
            self.emb.set_models(emb or vrc.FALLBACK_EMBEDDING_MODELS)
            self.models_src.set_subtitle(f"from the router: {len(chat)} chat, {len(emb)} embedding")
        else:
            why = "router not running" if code == 0 else f"router answered HTTP {code}"
            self.models_src.set_subtitle(f"built-in Gemini list ({why})")
            if not quiet:
                self.toast(f"Could not load models: {why}", 5)
        return False

    def refresh_account(self) -> None:
        s = self.collect() if hasattr(self, "emb") else self.settings
        self.account_row.set_subtitle("checking…")

        def work():
            GLib.idle_add(self.account_row.set_subtitle, vrc.active_account(s))
        threading.Thread(target=work, daemon=True).start()

    def update_auth_rows(self) -> None:
        sa = self.auth_mode.get_selected() == 1
        self.sa_row.set_visible(sa)
        self.adc_row.set_visible(not sa)
        have = vrc.adc_path().is_file()
        gcloud = vrc.gcloud_binary()
        if have:
            self.adc_row.set_subtitle(f"Found: {vrc.adc_path()}")
        elif gcloud:
            self.adc_row.set_subtitle("Not logged in yet — click Log in (opens a browser)")
        else:
            self.adc_row.set_subtitle("gcloud is not installed (Fedora: install google-cloud-cli), "
                                      "or use a service-account key file instead")
        self.adc_btn.set_sensitive(bool(gcloud))

    def update_host_warning(self) -> None:
        h = self.host.get_text().strip()
        self.host_warn.set_visible(h not in ("127.0.0.1", "localhost", "::1"))

    def collect(self) -> vrc.RouterSettings:
        s = vrc.RouterSettings(extra=dict(self.settings.extra))
        s.GCP_PROJECT_ID = self.project.get_text().strip()
        s.GCP_REGION = self.region.get_selected_item().get_string()
        s.ROUTER_HOST = self.host.get_text().strip()
        s.ROUTER_PORT = str(int(self.port.get_value()))
        s.PROXY_API_KEY = self.key.get_text().strip()
        s.DEFAULT_CHAT_MODEL = self.chat.value()
        s.DEFAULT_EMBEDDING_MODEL = self.emb.value()
        s.GOOGLE_APPLICATION_CREDENTIALS = self.sa_path if self.auth_mode.get_selected() == 1 else ""
        return s

    def on_save(self, *_a) -> None:
        s = self.collect()
        errs = vrc.validate(s)
        if errs:
            self.toast(errs[0], 6)
            return
        path = vrc.save(s)
        self.settings = s
        self.base_row.set_subtitle(s.base_url)
        if service_state()[0] == "active":
            systemctl("restart")
            self.toast(f"Saved to {path} — router restarted")
        else:
            self.toast(f"Saved to {path}")
        self.refresh_status()

    def on_pick_keyfile(self, *_a) -> None:
        dlg = Gtk.FileDialog(title="Service-account key (JSON)")
        flt = Gtk.FileFilter(name="JSON key")
        flt.add_pattern("*.json")
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(flt)
        dlg.set_filters(store)

        def done(d, res):
            try:
                f = d.open_finish(res)
            except GLib.Error:
                return
            path = f.get_path()
            try:
                kind = json.loads(Path(path).read_text(encoding="utf-8")).get("type")
            except Exception:  # noqa: BLE001
                kind = None
            if kind != "service_account":
                self.toast("That file is not a service-account key (type must be service_account)", 6)
                return
            if Path(path).stat().st_mode & 0o077:
                os.chmod(path, 0o600)
            self.sa_path = path
            self.sa_row.set_subtitle(path)
        dlg.open(self, None, done)

    def on_gcloud_login(self, *_a) -> None:
        g = vrc.gcloud_binary()
        if not g:
            return
        self.toast("Opening the Google login in your browser…")

        def work():
            r = subprocess.run([g, "auth", "application-default", "login"], capture_output=True, text=True)
            if r.returncode == 0:
                proj = self.project.get_text().strip()
                if proj:  # bill API quota to the router's project, not gcloud's default
                    subprocess.run([g, "auth", "application-default", "set-quota-project", proj],
                                   capture_output=True, text=True, timeout=60)
                GLib.idle_add(self.toast, "gcloud login done", 4)
                if service_state()[0] == "active":
                    systemctl("restart")
            else:
                GLib.idle_add(self.toast, f"gcloud login failed: {(r.stderr or '').strip()[-160:]}", 6)
            GLib.idle_add(self.update_auth_rows)
            GLib.idle_add(self.refresh_account)
        threading.Thread(target=work, daemon=True).start()

    # ------------------------------------------------------------ server page
    def build_server(self) -> Gtk.Widget:
        page = Adw.PreferencesPage()
        g = Adw.PreferencesGroup(title="Service")
        self.status_row = Adw.ActionRow(title="Status")
        self.status_icon = Gtk.Image()
        self.status_row.add_prefix(self.status_icon)
        box = Gtk.Box(spacing=6, valign=Gtk.Align.CENTER)
        for label, verb in (("Start", "start"), ("Stop", "stop"), ("Restart", "restart")):
            b = Gtk.Button(label=label)
            b.connect("clicked", self.on_service, verb)
            box.append(b)
        self.status_row.add_suffix(box)
        g.add(self.status_row)
        self.autostart = Adw.SwitchRow(title="Start automatically at login")
        self.autostart.connect("notify::active", self.on_autostart)
        g.add(self.autostart)
        self.base_row = Adw.ActionRow(title="Base URL for agents", subtitle=self.settings.base_url,
                                      subtitle_selectable=True)
        cp = Gtk.Button(icon_name="edit-copy-symbolic", valign=Gtk.Align.CENTER, css_classes=["flat"])
        cp.connect("clicked", lambda *_: self.copy(self.settings.base_url, "Base URL copied"))
        self.base_row.add_suffix(cp)
        g.add(self.base_row)
        page.add(g)

        t = Adw.PreferencesGroup(title="Check")
        self.test_row = Adw.ActionRow(title="Connection test", subtitle="Health + model list through the router")
        tb = Gtk.Button(label="Run test", valign=Gtk.Align.CENTER)
        tb.connect("clicked", self.on_test)
        self.test_row.add_suffix(tb)
        t.add(self.test_row)
        page.add(t)

        lg = Adw.PreferencesGroup(title="Log")
        rb = Gtk.Button(icon_name="view-refresh-symbolic", css_classes=["flat"], tooltip_text="Reload log")
        rb.connect("clicked", lambda *_: self.load_log())
        lg.set_header_suffix(rb)
        self.log = Gtk.TextView(editable=False, monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
        sw = Gtk.ScrolledWindow(min_content_height=260, child=self.log, css_classes=["card"])
        lg.add(sw)
        page.add(lg)
        self.load_log()
        return page

    def _tick(self) -> bool:
        self.refresh_status()
        return True

    def refresh_status(self) -> None:
        active, enabled, installed = service_state()
        if not installed:
            self.status_row.set_subtitle("Service not installed — run linux/install.sh")
            self.status_icon.set_from_icon_name("dialog-warning-symbolic")
        else:
            self.status_row.set_subtitle(active)
            self.status_icon.set_from_icon_name(
                "emblem-ok-symbolic" if active == "active" else "media-playback-stop-symbolic")
        self._syncing = True
        self.autostart.set_active(enabled)
        self._syncing = False

    def on_service(self, _b, verb: str) -> None:
        if verb in ("start", "restart") and vrc.validate(self.settings):
            self.toast("Save valid settings first", 5)
            return
        r = systemctl(verb)
        self.toast(f"{verb}: ok" if r.returncode == 0 else f"{verb} failed: {r.stderr.strip()[-160:]}", 5)
        GLib.timeout_add(1500, lambda: (self.refresh_status(), self.load_log()) and False)

    def on_autostart(self, *_a) -> None:
        if getattr(self, "_syncing", False):
            return
        r = systemctl("enable" if self.autostart.get_active() else "disable")
        if r.returncode != 0:
            self.toast(r.stderr.strip()[-160:], 5)

    def on_test(self, *_a) -> None:
        s = self.settings
        root = s.base_url.removesuffix("/v1")
        self.test_row.set_subtitle("Testing…")

        def work():
            code, body = http_get(root + "/health")
            if code != 200:
                msg = f"Router not reachable ({code or body[:120]})"
            else:
                code, body = http_get(s.base_url + "/models", s.PROXY_API_KEY)
                if code == 200:
                    n = len(json.loads(body).get("data", []))
                    msg = f"OK — router up, {n} model(s) listed"
                elif code == 401:
                    msg = "Router up, but the API key was rejected (restart after saving?)"
                else:
                    msg = f"Router up, model list failed: HTTP {code} {body[:120]}"
            GLib.idle_add(self.test_row.set_subtitle, msg)
        threading.Thread(target=work, daemon=True).start()

    def load_log(self) -> None:
        r = subprocess.run(["journalctl", "--user", "-u", vrc.SERVICE, "-n", "200", "--no-pager",
                            "-o", "short-iso"], capture_output=True, text=True, timeout=20)
        text = r.stdout.strip() or "(no log yet)"
        buf = self.log.get_buffer()
        buf.set_text(text)
        GLib.idle_add(lambda: self.log.scroll_to_iter(buf.get_end_iter(), 0, False, 0, 0) and False)

    # ------------------------------------------------------------ helpers
    def toast(self, text: str, secs: int = 3) -> bool:
        self.toasts.add_toast(Adw.Toast(title=GLib.markup_escape_text(text), timeout=secs))
        return False

    def copy(self, text: str, msg: str) -> None:
        Gdk.Display.get_default().get_clipboard().set(text)
        self.toast(msg)


class App(Adw.Application):
    def __init__(self):
        super().__init__(application_id=vrc.APP_ID, flags=Gio.ApplicationFlags.DEFAULT_FLAGS)

    def do_activate(self):
        (self.get_active_window() or Window(self)).present()


def main() -> int:
    return App().run(sys.argv)


if __name__ == "__main__":
    sys.exit(main())
