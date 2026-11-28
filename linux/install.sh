#!/usr/bin/env bash
# Install / update / remove the Vertex AI Router as a Linux desktop app (per user, no sudo).
#
#   linux/install.sh             install or update
#   linux/install.sh --uninstall remove app, venv, unit and launcher (keeps ~/.config/vertex-ai-router)
#
# Layout:
#   ~/.local/share/vertex-ai-router/app    main.py + vertex_router_config.py + GUI
#   ~/.local/share/vertex-ai-router/venv   router dependencies (requirements.txt)
#   ~/.local/bin/vertex-ai-router-gui      settings + control app (system python3: needs PyGObject)
#   ~/.config/systemd/user/vertex-ai-router.service
#   ~/.config/vertex-ai-router/router.env  settings, mode 0600 (written by the GUI)
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARE="${XDG_DATA_HOME:-$HOME/.local/share}"
PREFIX="$SHARE/vertex-ai-router"
BIN="$HOME/.local/bin"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
APP_ID="io.github.mr_yeswise.VertexAIRouter"
UNIT="vertex-ai-router.service"
SYS_PY=/usr/bin/python3

if [[ "${1:-}" == "--uninstall" ]]; then
  systemctl --user disable --now "$UNIT" 2>/dev/null || true
  rm -f "$UNIT_DIR/$UNIT" "$BIN/vertex-ai-router-gui" \
        "$SHARE/applications/$APP_ID.desktop" \
        "$SHARE/icons/hicolor/scalable/apps/$APP_ID.svg"
  rm -rf "$PREFIX"
  systemctl --user daemon-reload
  echo "Removed. Settings kept in ${XDG_CONFIG_HOME:-$HOME/.config}/vertex-ai-router/ (delete by hand if unwanted)."
  exit 0
fi

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing: $1 ($2)" >&2; exit 1; }; }
need "$SYS_PY" "Fedora: python3"
need systemctl "systemd user session"
"$SYS_PY" - <<'EOF' || { echo "missing GTK4/libadwaita bindings — Fedora: sudo dnf install python3-gobject libadwaita" >&2; exit 1; }
import gi
gi.require_version("Gtk", "4.0"); gi.require_version("Adw", "1")
from gi.repository import Gtk, Adw  # noqa
EOF

echo "==> app files -> $PREFIX/app"
mkdir -p "$PREFIX/app" "$BIN" "$UNIT_DIR" "$SHARE/applications" "$SHARE/icons/hicolor/scalable/apps"
install -m 0644 "$SRC/main.py" "$SRC/requirements.txt" "$PREFIX/app/"
install -m 0644 "$SRC/linux/vertex_router_config.py" "$PREFIX/app/"
install -m 0644 "$SRC/linux/README.md" "$PREFIX/README-linux.md"
install -m 0755 "$SRC/linux/vertex_router_gui.py" "$BIN/vertex-ai-router-gui"

echo "==> python venv + dependencies"
if [[ ! -x "$PREFIX/venv/bin/python" ]]; then
  "$SYS_PY" -m venv "$PREFIX/venv"
fi
"$PREFIX/venv/bin/python" -m pip install --quiet --upgrade pip
"$PREFIX/venv/bin/python" -m pip install --quiet -r "$PREFIX/app/requirements.txt"

echo "==> systemd user unit, launcher, icon"
install -m 0644 "$SRC/linux/$UNIT" "$UNIT_DIR/$UNIT"
sed "s|@BIN@|$BIN|g" "$SRC/linux/vertex-ai-router.desktop.in" > "$SHARE/applications/$APP_ID.desktop"
install -m 0644 "$SRC/linux/$APP_ID.svg" "$SHARE/icons/hicolor/scalable/apps/$APP_ID.svg"
systemctl --user daemon-reload
command -v update-desktop-database >/dev/null && update-desktop-database "$SHARE/applications" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$SHARE/icons/hicolor" || true

# A running router keeps old code until restarted.
if systemctl --user is-active --quiet "$UNIT"; then
  systemctl --user restart "$UNIT"
  echo "==> router restarted on the new code"
fi

echo
echo "Installed. Open 'Vertex AI Router' from the app menu (or run vertex-ai-router-gui),"
echo "fill in the project, choose credentials, Generate a key, Save, then Start."
